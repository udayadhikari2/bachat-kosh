"use server";

import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/db";
import { withTransaction } from "@/lib/db/transactions";
import Loan from "@/lib/models/Loan";
import User from "@/lib/models/User";
import Organization from "@/lib/models/Organization";
import Deposit from "@/lib/models/Deposit";
import Aggregation from "@/lib/models/Aggregation";
import BankLedger from "@/lib/models/BankLedger";
import Notification from "@/lib/models/Notification";
import AdminAudit from "@/lib/models/AdminAudit";
import {
  requireLoanApprover,
  requireMemberAccess,
  requireOrgAdmin,
  requireSession,
  actionErrorResponse,
} from "@/lib/auth/guards";
import {
  adToBs,
  escapeRegex,
  getNepaliCalendarDays,
  getNepaliMonthEndAd,
  parseNepaliMonth,
} from "@/lib/domain/nepali-date";
import {
  calculateLoanStats,
  DEFAULT_LOAN_PERIOD_DAYS,
  isLoanSettledComplete,
  resolveEffectiveRates,
  type LoanPaymentType,
  type SettlementAllocations,
} from "@/lib/domain/loan-math";
import { getBankLedgerFast, reconcileFromMonth } from "@/lib/services/ledger-service";
import { uploadDataUriToCloudinary } from "@/lib/services/storage";
import {
  sendBatchOrgEmails,
  sendEmailToMember,
  sendEmailToOrgAdmins,
} from "@/lib/email/email-service";
import {
  buildLoanDisbursedEmail,
  buildLoanPaymentEmail,
  formatMoney,
  getPortalBaseUrl,
  renderDynamicEmail,
} from "@/lib/email/templates";

const USER_SHORT_FIELDS = "name email accountNumber profileImage advanceBalance phoneNumber";

export type LoanSortOption =
  | "renewal_soonest"
  | "outstanding_desc"
  | "disbursed_newest"
  | "borrower_asc";

export async function getLoans(params: {
  organizationId: string;
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  sortBy?: LoanSortOption;
}) {
  try {
    const actor = await requireSession();
    const orgId = actor.role === "DEVELOPER" ? params.organizationId : actor.organizationId || "";
    if (!orgId) return { success: false, error: "Organization ID is required." };
    if (actor.role !== "DEVELOPER" && orgId !== actor.organizationId) {
      return { success: false, error: "Forbidden: Cross-organization access denied." };
    }

    await connectDB();
    const orgObjId = new mongoose.Types.ObjectId(orgId);
    const page = Math.max(1, params.page || 1);
    const limit = Math.min(1000, Math.max(1, params.limit || 20));

    const org = await Organization.findById(orgObjId)
      .select("config.renewalPeriod rateHistory")
      .lean();
    const renewalPeriod = org?.config?.renewalPeriod || DEFAULT_LOAN_PERIOD_DAYS;
    const rateHistory = org?.rateHistory || [];

    const query: Record<string, unknown> = {
      organizationId: orgObjId,
      isArchived: { $ne: true },
    };

    if (actor.role === "USER" && !actor.isSecondaryAdmin && !actor.isLoanApprover) {
      query.userId = new mongoose.Types.ObjectId(actor.id);
    }

    if (params.status && params.status !== "all") {
      query.status = params.status;
    } else {
      query.status = { $in: ["PENDING", "APPROVED", "ACTIVE", "OVERDUE"] };
    }

    if (params.search && params.search.trim()) {
      const rx = new RegExp(escapeRegex(params.search.trim()), "i");
      const users = await User.find({
        organizationId: orgObjId,
        $or: [{ name: rx }, { accountNumber: rx }, { nickname: rx }],
      })
        .select("_id")
        .lean();
      query.userId = { $in: users.map((u) => u._id) };
    }

    const skip = (page - 1) * limit;
    const sortBy: LoanSortOption =
      params.sortBy === "outstanding_desc" ||
      params.sortBy === "disbursed_newest" ||
      params.sortBy === "borrower_asc"
        ? params.sortBy
        : "renewal_soonest";

    const allLoans = await Loan.find(query)
      .populate("userId", USER_SHORT_FIELDS)
      .populate("approvedByIds", "name accountNumber")
      .lean();

    const enrichedAll = allLoans.map((loan) => ({
      ...loan,
      stats: calculateLoanStats(loan, undefined, {
        defaultRenewalPeriod: renewalPeriod,
        rateHistory,
      }),
    }));

    const isRunning = (status?: string) => status === "ACTIVE" || status === "OVERDUE";

    enrichedAll.sort((a, b) => {
      if (sortBy === "renewal_soonest") {
        // Active & Overdue loans ALWAYS come first, sorted by LEAST days left to renewal (overdue at very top)
        const aRun = isRunning(a.status);
        const bRun = isRunning(b.status);
        if (aRun && !bRun) return -1;
        if (!aRun && bRun) return 1;
        if (aRun && bRun) {
          const diff = a.stats.daysRemaining - b.stats.daysRemaining;
          if (diff !== 0) return diff;
          return (b.stats.outstandingAmount || 0) - (a.stats.outstandingAmount || 0);
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }

      if (sortBy === "outstanding_desc") {
        const diff =
          (b.stats.outstandingAmount ?? b.balanceAmount ?? 0) -
          (a.stats.outstandingAmount ?? a.balanceAmount ?? 0);
        if (diff !== 0) return diff;
        return a.stats.daysRemaining - b.stats.daysRemaining;
      }

      if (sortBy === "disbursed_newest") {
        const aTime = new Date(a.activatedAt || a.createdAt).getTime();
        const bTime = new Date(b.activatedAt || b.createdAt).getTime();
        return bTime - aTime;
      }

      // borrower_asc
      const aName = ((a.userId as unknown as { name?: string } | null)?.name || "").toLowerCase();
      const bName = ((b.userId as unknown as { name?: string } | null)?.name || "").toLowerCase();
      return aName.localeCompare(bName);
    });

    const total = enrichedAll.length;
    const enriched = enrichedAll.slice(skip, skip + limit);

    return {
      success: true,
      data: JSON.parse(JSON.stringify(enriched)),
      pagination: { total, pages: Math.ceil(total / limit), currentPage: page },
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getLoanHistory(params: {
  organizationId: string;
  page?: number;
  limit?: number;
  search?: string;
  includeArchived?: boolean;
}) {
  try {
    const { organizationId } = await requireOrgAdmin(params.organizationId, {
      allowSecondary: true,
      allowDeveloper: true,
      verifyActive: false,
    });

    await connectDB();
    const orgObjId = new mongoose.Types.ObjectId(organizationId);
    const page = Math.max(1, params.page || 1);
    const limit = Math.min(500, Math.max(1, params.limit || 20));

    const org = await Organization.findById(orgObjId)
      .select("config.renewalPeriod rateHistory")
      .lean();
    const renewalPeriod = org?.config?.renewalPeriod || DEFAULT_LOAN_PERIOD_DAYS;
    const rateHistory = org?.rateHistory || [];

    const query: Record<string, unknown> = {
      organizationId: orgObjId,
      status: { $in: ["COMPLETED", "REJECTED", "DELETED"] },
    };

    if (!params.includeArchived) {
      query.isArchived = { $ne: true };
    }

    if (params.search && params.search.trim()) {
      const rx = new RegExp(escapeRegex(params.search.trim()), "i");
      const users = await User.find({
        organizationId: orgObjId,
        $or: [{ name: rx }, { accountNumber: rx }],
      })
        .select("_id")
        .lean();
      query.userId = { $in: users.map((u) => u._id) };
    }

    const skip = (page - 1) * limit;
    const [loans, total] = await Promise.all([
      Loan.find(query)
        .populate("userId", USER_SHORT_FIELDS)
        .sort({ completedAt: -1, updatedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Loan.countDocuments(query),
    ]);

    const enriched = loans.map((loan) => ({
      ...loan,
      stats: calculateLoanStats(loan, undefined, {
        defaultRenewalPeriod: renewalPeriod,
        rateHistory,
      }),
    }));

    return {
      success: true,
      data: JSON.parse(JSON.stringify(enriched)),
      pagination: { total, pages: Math.ceil(total / limit), currentPage: page },
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getUserLoanProfile(userId: string) {
  try {
    await requireMemberAccess(userId);
    await connectDB();

    const user = await User.findById(userId).lean();
    if (!user) return { success: false, error: "Member not found." };

    const [activeLoan, approvedDeposits] = await Promise.all([
      Loan.findOne({
        userId: user._id,
        status: { $in: ["ACTIVE", "OVERDUE", "PENDING", "APPROVED"] },
      }).lean(),
      Deposit.aggregate([
        { $match: { userId: user._id, status: "APPROVED", depositType: "MONTHLY" } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
    ]);

    return {
      success: true,
      data: JSON.parse(
        JSON.stringify({
          user,
          activeLoan,
          totalMonthlySavings: approvedDeposits[0]?.total || 0,
        })
      ),
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function createLoanRequest(data: {
  userId: string;
  organizationId: string;
  principalAmount: number;
  reason: string;
  interestRate?: number;
  penaltyRate?: number;
  serviceCharge?: number;
  activatedAt?: Date | string;
  adminRequesterId?: string;
  isOutflowRecorded?: boolean;
  isHistoricLoan?: boolean;
  serviceFeePaidUpfront?: boolean;
  bankCharge?: number;
}) {
  try {
    const { actor, isAdminActor } = await requireMemberAccess(data.userId, {
      allowFamilySwitch: true,
      verifyActive: true,
    });
    await connectDB();

    const member = await User.findById(data.userId).lean();
    if (!member || !member.organizationId) {
      return { success: false, error: "Member or organization not found." };
    }

    const organizationId = member.organizationId.toString();
    if (data.organizationId && data.organizationId !== organizationId) {
      return { success: false, error: "Forbidden: Organization mismatch." };
    }

    const principal = Number(data.principalAmount);
    if (!Number.isFinite(principal) || principal <= 0) {
      return { success: false, error: "Loan amount must be greater than zero." };
    }

    const reason = String(data.reason || "").trim();
    if (reason.length < 3) {
      return { success: false, error: "Please provide a reason for the loan request." };
    }

    const org = await Organization.findById(organizationId)
      .select("config rateHistory notificationSettings")
      .lean();
    if (!org) return { success: false, error: "Organization not found." };

    const isDirectAdminActivation = isAdminActor && Boolean(data.activatedAt);
    const isHistoricLoan = isDirectAdminActivation && (Boolean(data.isHistoricLoan) || data.isOutflowRecorded === false);
    const recordOutflow = isHistoricLoan ? false : data.isOutflowRecorded !== false;
    const activatedDate = isDirectAdminActivation ? new Date(data.activatedAt!) : undefined;
    const rateRefDate = activatedDate || new Date();
    const effectiveRates = resolveEffectiveRates(rateRefDate, org.rateHistory, org.config);

    const interestRate =
      data.interestRate !== undefined && Number.isFinite(Number(data.interestRate))
        ? Number(data.interestRate)
        : effectiveRates.interestRate;
    const penaltyRate =
      data.penaltyRate !== undefined && Number.isFinite(Number(data.penaltyRate))
        ? Number(data.penaltyRate)
        : effectiveRates.penaltyRate;
    const serviceCharge =
      data.serviceCharge !== undefined && Number.isFinite(Number(data.serviceCharge))
        ? Number(data.serviceCharge)
        : effectiveRates.serviceChargeRate;
    const renewalPeriod = org.config?.renewalPeriod || DEFAULT_LOAN_PERIOD_DAYS;
    const serviceChargeAmount = Math.ceil((principal * serviceCharge) / 100);
    // Preserve exact 2-decimal precision for bank transfer fee (org expense deducted in BankLedger)
    const rawBankCharge = Math.max(0, Number(data.bankCharge) || 0);
    const bankCharge = isHistoricLoan ? 0 : Math.round(rawBankCharge * 100) / 100;

    const dueDate = activatedDate
      ? new Date(activatedDate.getTime() + renewalPeriod * 24 * 60 * 60 * 1000)
      : undefined;

    // Accurately mark backdated loans past renewal dueDate as OVERDUE immediately
    const initialStatus = isDirectAdminActivation
      ? dueDate && getNepaliCalendarDays(dueDate, new Date()) > 0
        ? "OVERDUE"
        : "ACTIVE"
      : "PENDING";

    const serviceFeePaidUpfront =
      isDirectAdminActivation && Boolean(data.serviceFeePaidUpfront) && serviceChargeAmount > 0;

    const initialPayments = serviceFeePaidUpfront && activatedDate
      ? [
          {
            date: activatedDate,
            amount: serviceChargeAmount,
            type: "SERVICE_CHARGE" as const,
            remarks: isHistoricLoan
              ? "Historic Upfront Service Fee (Included in Initial Opening Fund)"
              : "Service Fee Paid Upfront on Disbursement",
            verified: true,
            excludeFromLedger: isHistoricLoan,
          },
        ]
      : [];

    const loan = await Loan.create({
      userId: member._id,
      organizationId: member.organizationId,
      principalAmount: principal,
      balanceAmount: principal,
      reason: reason.slice(0, 500),
      interestRate,
      penaltyRate,
      serviceCharge,
      serviceChargeAmount,
      serviceChargePaid: serviceFeePaidUpfront ? serviceChargeAmount : 0,
      status: initialStatus,
      approvedByIds: isDirectAdminActivation ? [new mongoose.Types.ObjectId(actor.id)] : [],
      verifiedById: isDirectAdminActivation ? new mongoose.Types.ObjectId(actor.id) : undefined,
      activatedAt: activatedDate,
      dueDate,
      isOutflowRecorded: recordOutflow,
      bankCharge,
      payments: initialPayments,
    });

    if (isDirectAdminActivation && activatedDate) {
      if (!isHistoricLoan) {
        await Notification.create({
          organizationId: member.organizationId,
          senderId: new mongoose.Types.ObjectId(actor.id),
          recipientId: member._id,
          relatedId: loan._id,
          category: "LOAN",
          actionUrl: "/dashboard?tab=loans",
          title: "Loan Disbursed & Active",
          message: `Your loan of Rs. ${principal.toLocaleString()} is now active at ${interestRate}% interest.${
            serviceFeePaidUpfront
              ? ` Service fee (Rs. ${serviceChargeAmount.toLocaleString()}) marked paid upfront.`
              : ""
          }`,
          type: "SUCCESS",
          isRead: false,
        });

        if (org.notificationSettings?.broadcastLoanDisbursedToAll === true) {
          await Notification.create({
            organizationId: member.organizationId,
            senderId: new mongoose.Types.ObjectId(actor.id),
            targetRole: "USER",
            relatedId: loan._id,
            category: "LOAN",
            actionUrl: "/dashboard?tab=reports",
            title: "New Cooperative Loan Disbursed",
            message: `A cooperative loan of Rs. ${principal.toLocaleString()} has been disbursed to ${member.name} (#${member.accountNumber}).`,
            type: "INFO",
            isRead: false,
            readBy: [member._id],
          });
        }

        // Non-blocking Google SMTP disbursement receipt for live loans
        sendEmailToMember({
          organizationId,
          userId: member._id.toString(),
          category: "LOAN",
          settingGate: "loanNotifications",
          allowFamilyCc: true,
          build: ({ ctx }) =>
            buildLoanDisbursedEmail({
              orgName: ctx.orgName,
              templateConfig: ctx.templateConfig,
              borrowerName: member.name,
              accountNumber: member.accountNumber || "",
              principalAmount: principal,
              interestRate,
              serviceChargeRate: serviceCharge,
              serviceChargeAmount,
              netCashDisbursed: serviceFeePaidUpfront
                ? Math.max(0, principal - serviceChargeAmount)
                : principal,
              disbursedDate: activatedDate,
              dueDate: dueDate || activatedDate,
              renewalPeriodDays: renewalPeriod,
            }),
        }).catch(() => {});
      }

      if (recordOutflow) {
        const bs = adToBs(activatedDate);
        if (bs.monthName && bs.year) {
          await reconcileFromMonth(organizationId, `${bs.monthName} ${bs.year}`).catch(console.error);
        }
      }
    } else {
      await Notification.create({
        organizationId: member.organizationId,
        senderId: new mongoose.Types.ObjectId(actor.id),
        targetRole: "ADMIN",
        relatedId: loan._id,
        category: "LOAN",
        actionUrl: "/dashboard?view=loans",
        title: "New Loan Application",
        message: `${member.name} requested a loan of Rs. ${principal.toLocaleString()}.`,
        type: "INFO",
        isRead: false,
      });
    }

    revalidatePath("/dashboard/loans");
    revalidatePath("/dashboard");
    return { success: true, data: JSON.parse(JSON.stringify(loan)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function approveLoan(loanId: string, _ignoredApproverId?: string) {
  try {
    await connectDB();
    const loan = await Loan.findById(loanId);
    if (!loan) return { success: false, error: "Loan not found." };

    const approver = await requireLoanApprover(loan.organizationId.toString());

    if (loan.status !== "PENDING") {
      return { success: false, error: `Cannot approve loan in ${loan.status} status.` };
    }
    if (loan.userId.toString() === approver.id) {
      return { success: false, error: "You cannot approve your own loan application." };
    }

    // FIXED: String comparison on ObjectIds prevents single-user double-approval!
    const alreadyApproved = loan.approvedByIds.some((id) => id.toString() === approver.id);
    if (alreadyApproved) {
      return { success: false, error: "You have already approved this loan." };
    }

    loan.approvedByIds.push(new mongoose.Types.ObjectId(approver.id));

    if (loan.approvedByIds.length >= 2) {
      loan.status = "APPROVED";
    }
    await loan.save();

    await Notification.create({
      organizationId: loan.organizationId,
      senderId: new mongoose.Types.ObjectId(approver.id),
      recipientId: loan.userId,
      relatedId: loan._id,
      title: loan.status === "APPROVED" ? "Loan Approved (Ready for Disbursement)" : "Loan Co-Approval Received",
      message:
        loan.status === "APPROVED"
          ? `Your loan of Rs. ${loan.principalAmount.toLocaleString()} has received full committee approval.`
          : `1 of 2 committee approvals received for your loan of Rs. ${loan.principalAmount.toLocaleString()}.`,
      type: "SUCCESS",
      isRead: false,
    });

    revalidatePath("/dashboard/loans");
    return { success: true, data: JSON.parse(JSON.stringify(loan)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function verifyLoan(
  loanId: string,
  _ignoredAdminId?: string,
  recordOutflow = true,
  bankCharge = 0,
  options?: {
    activatedAt?: Date | string;
    serviceFeePaidUpfront?: boolean;
  }
) {
  try {
    await connectDB();
    const existing = await Loan.findById(loanId).lean();
    if (!existing) return { success: false, error: "Loan not found." };

    const { user: admin, organizationId } = await requireOrgAdmin(
      existing.organizationId.toString(),
      { allowSecondary: true, allowDeveloper: false }
    );

    if (existing.status !== "APPROVED" && existing.status !== "PENDING") {
      return { success: false, error: `Loan in ${existing.status} status cannot be activated.` };
    }

    const org = await Organization.findById(organizationId)
      .select("config rateHistory notificationSettings")
      .lean();
    const renewalPeriod = org?.config?.renewalPeriod || DEFAULT_LOAN_PERIOD_DAYS;
    const rawDate = options?.activatedAt ? new Date(options.activatedAt) : new Date();
    const now = Number.isNaN(rawDate.getTime()) ? new Date() : rawDate;
    const dueDate = new Date(now.getTime() + renewalPeriod * 24 * 60 * 60 * 1000);
    const effectiveRates = resolveEffectiveRates(now, org?.rateHistory, org?.config);
    const scRate = existing.useCustomRates
      ? Number(existing.serviceCharge ?? effectiveRates.serviceChargeRate)
      : effectiveRates.serviceChargeRate;
    const scAmount = Math.ceil((Number(existing.principalAmount || 0) * scRate) / 100);
    const cleanBankCharge = recordOutflow
      ? Math.round(Math.max(0, Number(bankCharge) || 0) * 100) / 100
      : 0;
    const serviceFeePaidUpfront = Boolean(options?.serviceFeePaidUpfront) && scAmount > 0;
    const nextStatus = getNepaliCalendarDays(dueDate, new Date()) > 0 ? "OVERDUE" : "ACTIVE";

    const updateDoc: Record<string, unknown> = {
      $set: {
        status: nextStatus,
        verifiedById: new mongoose.Types.ObjectId(admin.id),
        activatedAt: now,
        dueDate,
        interestRate: existing.useCustomRates ? existing.interestRate : effectiveRates.interestRate,
        penaltyRate: existing.useCustomRates ? existing.penaltyRate : effectiveRates.penaltyRate,
        serviceCharge: scRate,
        serviceChargeAmount: scAmount,
        ...(serviceFeePaidUpfront ? { serviceChargePaid: scAmount } : {}),
        isOutflowRecorded: recordOutflow,
        bankCharge: cleanBankCharge,
      },
    };

    if (serviceFeePaidUpfront) {
      updateDoc.$push = {
        payments: {
          date: now,
          amount: scAmount,
          type: "SERVICE_CHARGE",
          remarks: recordOutflow
            ? "Service Fee Paid Upfront on Disbursement"
            : "Historic Upfront Service Fee (Included in Initial Opening Fund)",
          verified: true,
          excludeFromLedger: !recordOutflow,
        },
      };
    }

    const updated = await Loan.findOneAndUpdate(
      { _id: loanId, status: { $in: ["APPROVED", "PENDING"] } },
      updateDoc,
      { new: true }
    );

    if (!updated) return { success: false, error: "Loan was already processed." };

    await Notification.create({
      organizationId: updated.organizationId,
      senderId: new mongoose.Types.ObjectId(admin.id),
      recipientId: updated.userId,
      relatedId: updated._id,
      category: "LOAN",
      actionUrl: "/dashboard?tab=loans",
      title: "Loan Disbursed & Active",
      message: `Your loan of Rs. ${updated.principalAmount.toLocaleString()} is now active.`,
      type: "SUCCESS",
      isRead: false,
    });

    if (org?.notificationSettings?.broadcastLoanDisbursedToAll === true) {
      const borrower = await User.findById(updated.userId)
        .select("name accountNumber")
        .lean();
      await Notification.create({
        organizationId: updated.organizationId,
        senderId: new mongoose.Types.ObjectId(admin.id),
        targetRole: "USER",
        relatedId: updated._id,
        category: "LOAN",
        actionUrl: "/dashboard?tab=reports",
        title: "New Cooperative Loan Disbursed",
        message: `A cooperative loan of Rs. ${updated.principalAmount.toLocaleString()} has been disbursed to ${borrower?.name || "a member"}${borrower?.accountNumber ? ` (#${borrower.accountNumber})` : ""}.`,
        type: "INFO",
        isRead: false,
        readBy: [updated.userId],
      });
    }

    if (recordOutflow) {
      const bs = adToBs(now);
      if (bs.monthName && bs.year) {
        await reconcileFromMonth(organizationId, `${bs.monthName} ${bs.year}`).catch(console.error);
      }
    }

    // Non-blocking Loan Disbursed email to borrower (+ optional org broadcast)
    User.findById(updated.userId)
      .select("name accountNumber")
      .lean()
      .then((borrower) => {
        if (!borrower) return;
        const scAmt = Number(updated.serviceChargeAmount || 0);
        sendEmailToMember({
          organizationId,
          userId: updated.userId.toString(),
          category: "LOAN",
          settingGate: "loanNotifications",
          allowFamilyCc: true,
          build: ({ ctx }) =>
            buildLoanDisbursedEmail({
              orgName: ctx.orgName,
              templateConfig: ctx.templateConfig,
              borrowerName: borrower.name,
              accountNumber: borrower.accountNumber || "",
              principalAmount: Number(updated.principalAmount || 0),
              interestRate: Number(updated.interestRate || 12),
              serviceChargeRate: Number(updated.serviceCharge || 0.5),
              serviceChargeAmount: scAmt,
              netCashDisbursed: Math.max(0, Number(updated.principalAmount || 0) - scAmt),
              disbursedDate: now,
              dueDate,
              renewalPeriodDays: renewalPeriod,
            }),
        }).catch(() => {});

        if (org?.notificationSettings?.broadcastLoanDisbursedToAll === true) {
          sendBatchOrgEmails({
            organizationId,
            targetRole: "USER",
            category: "LOAN",
            settingGate: "loanNotifications",
            dedupeKeyPrefix: `loan-disb-bc:${updated._id.toString()}`,
            buildForUser: ({ ctx, user }) => {
              const rendered = renderDynamicEmail({
                orgName: ctx.orgName,
                templateConfig: ctx.templateConfig,
                recipientName: user.name,
                badgeText: "Cooperative Loan Update",
                badgeTone: "indigo",
                headline: "New Cooperative Loan Disbursed",
                introText: `A cooperative loan of ${formatMoney(updated.principalAmount)} has been disbursed to ${borrower.name}${borrower.accountNumber ? ` (#${borrower.accountNumber})` : ""}.`,
                ctaLabel: "Open Member Portal",
                ctaUrl: `${getPortalBaseUrl()}/dashboard`,
              });
              return {
                subject: `Cooperative Loan Disbursed — ${ctx.orgName}`,
                ...rendered,
              };
            },
          }).catch(() => {});
        }
      })
      .catch(() => {});

    revalidatePath("/dashboard/loans");
    return { success: true, data: JSON.parse(JSON.stringify(updated)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function rejectLoan(loanId: string, _ignoredAdminId: string, reason: string) {
  try {
    await connectDB();
    const existing = await Loan.findById(loanId).lean();
    if (!existing) return { success: false, error: "Loan not found." };

    const { user: admin } = await requireOrgAdmin(existing.organizationId.toString(), {
      allowSecondary: true,
      allowDeveloper: false,
    });

    const updated = await Loan.findOneAndUpdate(
      { _id: loanId, status: { $in: ["PENDING", "APPROVED"] } },
      {
        $set: {
          status: "REJECTED",
          rejectionReason: String(reason || "Rejected by administrator").slice(0, 500),
        },
      },
      { new: true }
    );

    if (!updated) {
      return { success: false, error: "Only pending or approved loans can be rejected." };
    }

    await Notification.create({
      organizationId: updated.organizationId,
      senderId: new mongoose.Types.ObjectId(admin.id),
      recipientId: updated.userId,
      relatedId: updated._id,
      title: "Loan Application Rejected",
      message: `Your loan request was rejected. Reason: ${updated.rejectionReason}`,
      type: "WARNING",
      isRead: false,
    });

    revalidatePath("/dashboard/loans");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function settleLoan(params: {
  loanId: string;
  adminId?: string;
  allocations: Array<{ type: LoanPaymentType; amount: number }>;
  useAdvance?: number;
  shouldRenew?: boolean;
  renewalFee?: number;
  isFullSettlement?: boolean;
  waivedAmount?: number;
  waiverReason?: string;
  paymentDate?: Date | string;
  proof?: string;
  remarks?: string;
}) {
  try {
    await connectDB();
    const checkLoan = await Loan.findById(params.loanId).select("organizationId").lean();
    if (!checkLoan) return { success: false, error: "Loan not found." };

    const { user: admin, organizationId } = await requireOrgAdmin(
      checkLoan.organizationId.toString(),
      { allowSecondary: true, allowDeveloper: false }
    );

    const useAdvance = Number(params.useAdvance) || 0;
    if (!Number.isFinite(useAdvance) || useAdvance < 0) {
      return { success: false, error: "Advance credit to apply cannot be negative." };
    }

    const waivedAmount = Math.max(0, Math.ceil(Number(params.waivedAmount) || 0));
    if (waivedAmount > 0 && admin.role !== "ADMIN") {
      return {
        success: false,
        error: "Only the Primary Administrator may apply a settlement interest/fee waiver.",
      };
    }

    const paymentDate = params.paymentDate ? new Date(params.paymentDate) : new Date();
    if (Number.isNaN(paymentDate.getTime())) {
      return { success: false, error: "Invalid payment date." };
    }

    const org = await Organization.findById(organizationId)
      .select("config rateHistory notificationSettings")
      .lean();
    const renewalPeriod = org?.config?.renewalPeriod || DEFAULT_LOAN_PERIOD_DAYS;
    const rateHistory = org?.rateHistory || [];

    const result = await withTransaction(async (session) => {
      const loan = await Loan.findById(params.loanId).session(session || null);
      if (!loan) throw new Error("Loan not found.");
      if (loan.status !== "ACTIVE" && loan.status !== "OVERDUE") {
        throw new Error(`Cannot settle loan in ${loan.status} status.`);
      }

      const stats = calculateLoanStats(loan, paymentDate, {
        defaultRenewalPeriod: renewalPeriod,
        rateHistory,
      });

      // Preserve member's uploaded proof screenshot before removing superseded unverified submissions!
      const unverifiedSubmissions = loan.payments.filter((p) => p.verified !== true);
      const inheritedProof =
        params.proof ||
        unverifiedSubmissions.find((p) => typeof p.proof === "string" && p.proof.length > 0)?.proof;

      loan.payments = loan.payments.filter((p) => p.verified === true);

      const applied: SettlementAllocations = {
        SERVICE_CHARGE: 0,
        RENEWAL: 0,
        PENALTY: 0,
        INTEREST: 0,
        PRINCIPAL: 0,
        ADVANCE: 0,
        ORGANIZATION: 0,
      };

      const validAllocations = (params.allocations || [])
        .map((a) => ({ type: a.type, amount: Math.ceil(Number(a.amount) || 0) }))
        .filter((a) => a.amount > 0);

      if (validAllocations.length === 0) {
        throw new Error("At least one positive settlement allocation is required.");
      }

      for (const a of validAllocations) {
        applied[a.type] = (applied[a.type] || 0) + a.amount;
      }

      // STRICT RENEWAL FEE ENFORCEMENT:
      // Paying interest alone NEVER extends the loan duration / dueDate.
      // Duration extends ONLY when `shouldRenew` is true AND all accrued interest,
      // penalties, service charges, AND the full renewal fee are paid!
      const effectiveRatesAtPay = resolveEffectiveRates(paymentDate, rateHistory, {
        renewalChargeRate: org?.config?.renewalChargeRate ?? 0.5,
      });
      const expectedMinRenewalFee =
        params.shouldRenew && effectiveRatesAtPay.renewalChargeRate > 0
          ? Math.ceil((stats.principalOutstanding * effectiveRatesAtPay.renewalChargeRate) / 100)
          : 0;
      const newRenewalFee = params.shouldRenew
        ? Math.max(Math.ceil(Number(params.renewalFee) || 0), expectedMinRenewalFee)
        : 0;

      if (params.shouldRenew) {
        if (applied.SERVICE_CHARGE < stats.unpaidSC) {
          throw new Error(
            `Renewal requires clearing unpaid Service Charge (Rs. ${stats.unpaidSC}).`
          );
        }
        if (applied.PENALTY < stats.unpaidPenaltyInterest) {
          throw new Error(
            `Renewal requires clearing unpaid Penalty Interest (Rs. ${stats.unpaidPenaltyInterest}).`
          );
        }
        if (applied.INTEREST < stats.unpaidBaseInterest) {
          throw new Error(
            `Renewal requires clearing all accrued Base Interest (Rs. ${stats.unpaidBaseInterest}).`
          );
        }
        const totalRenewalRequired = stats.unpaidRenewal + newRenewalFee;
        if (applied.RENEWAL < totalRenewalRequired) {
          throw new Error(
            `Renewal fee (Rs. ${totalRenewalRequired}) must be paid in full before extending the loan duration. Without the renewal fee, the loan duration stays unchanged.`
          );
        }
      }

      // Atomic advance balance debit/credit
      const netAdvanceDelta = applied.ADVANCE - useAdvance;
      if (useAdvance > 0) {
        const updatedUser = await User.findOneAndUpdate(
          { _id: loan.userId, advanceBalance: { $gte: useAdvance } },
          { $inc: { advanceBalance: netAdvanceDelta } },
          { session, new: true }
        );
        if (!updatedUser) {
          throw new Error("Insufficient member advance credit balance.");
        }
        loan.payments.push({
          date: paymentDate,
          amount: -useAdvance,
          type: "ADVANCE",
          verified: true,
        });
      } else if (applied.ADVANCE > 0) {
        await User.findByIdAndUpdate(
          loan.userId,
          { $inc: { advanceBalance: applied.ADVANCE } },
          { session }
        );
      }

      // Push all verified settlement payments with identical batch timestamp & preserved proof
      const paymentNote =
        params.remarks?.trim() ||
        (params.isFullSettlement
          ? "Full loan settlement"
          : params.shouldRenew
            ? `Renewed (+${renewalPeriod}d) with renewal fee paid`
            : applied.INTEREST > 0 && applied.PRINCIPAL === 0
              ? "Interest settled (Duration unchanged — renewal fee not paid)"
              : "Loan settlement verified");

      for (const a of validAllocations) {
        loan.payments.push({
          date: paymentDate,
          amount: a.amount,
          type: a.type,
          proof: inheritedProof,
          remarks: paymentNote.slice(0, 300),
          verified: true,
        });
      }

      // Update cached counters
      loan.principalPaid = (loan.principalPaid || 0) + applied.PRINCIPAL;
      loan.interestPaid = (loan.interestPaid || 0) + applied.INTEREST;
      loan.penaltyPaid = (loan.penaltyPaid || 0) + applied.PENALTY;
      loan.serviceChargePaid = (loan.serviceChargePaid || 0) + applied.SERVICE_CHARGE;
      loan.renewalPaid = (loan.renewalPaid || 0) + applied.RENEWAL;
      loan.advancePaid = (loan.advancePaid || 0) + netAdvanceDelta;
      loan.balanceAmount = Math.max(0, loan.principalAmount - loan.principalPaid);

      // Record ORGANIZATION surplus as MISCELLANEOUS aggregation
      if (applied.ORGANIZATION > 0) {
        const bs = adToBs(paymentDate);
        const monthStr = `${bs.monthName} ${bs.year}`;
        await Aggregation.create(
          [
            {
              organizationId: loan.organizationId,
              adminId: new mongoose.Types.ObjectId(admin.id),
              type: "MISCELLANEOUS",
              memberId: loan.userId,
              amount: applied.ORGANIZATION,
              month: monthStr,
              date: paymentDate,
              remarks: `Loan Settlement Surplus (${loan._id})`,
            },
          ],
          { session }
        );
      }

      // Apply renewal ONLY when requested AND full renewal fee was paid above!
      // Otherwise dueDate & loan duration remain strictly unchanged.
      if (params.shouldRenew) {
        const prevDueDate = loan.dueDate ? new Date(loan.dueDate) : paymentDate;
        const baseForNewDue =
          prevDueDate.getTime() > paymentDate.getTime() ? prevDueDate : paymentDate;
        const newDueDate = new Date(
          baseForNewDue.getTime() + renewalPeriod * 24 * 60 * 60 * 1000
        );
        loan.renewalAmount = (loan.renewalAmount || 0) + newRenewalFee;
        loan.renewalCount = (loan.renewalCount || 0) + 1;
        loan.dueDate = newDueDate;
        loan.status =
          loan.balanceAmount > 0 && getNepaliCalendarDays(newDueDate, new Date()) > 0
            ? "OVERDUE"
            : "ACTIVE";
        loan.renewalHistory.push({
          date: paymentDate,
          renewalAmount: newRenewalFee,
          extensionDays: renewalPeriod,
          prevDueDate,
          newDueDate,
          adminId: new mongoose.Types.ObjectId(admin.id),
        });
      } else {
        // Duration unchanged: keep existing dueDate and accurately sync ACTIVE vs OVERDUE status
        loan.status =
          loan.dueDate &&
          loan.balanceAmount > 0 &&
          getNepaliCalendarDays(loan.dueDate, new Date()) > 0
            ? "OVERDUE"
            : "ACTIVE";
      }

      // Strict completion check (with optional Primary-Admin waiver) & backdated completedAt = paymentDate!
      const fullyCleared = isLoanSettledComplete(stats, applied, newRenewalFee, waivedAmount);
      if (params.isFullSettlement && !fullyCleared) {
        throw new Error(
          "Full Settlement requires clearing the entire remaining principal and all unpaid interest/fees (or applying an approved waiver)."
        );
      }

      if (fullyCleared) {
        loan.status = "COMPLETED";
        loan.completedAt = paymentDate;
        loan.balanceAmount = 0;
        loan.waivedAmount = (loan.waivedAmount || 0) + waivedAmount;
        loan.settledSnapshot = {
          settledAt: paymentDate,
          lockedAt: new Date(),
          finalBaseInterest: stats.baseInterest,
          finalPenaltyInterest: stats.exceedInterest,
          finalServiceCharge: loan.serviceChargeAmount || 0,
          finalRenewal: loan.renewalAmount || 0,
          waivedAmount: loan.waivedAmount,
          waiverReason: params.waiverReason?.trim() || undefined,
          settledBy: new mongoose.Types.ObjectId(admin.id),
        };
      }

      await loan.save({ session });

      if (waivedAmount > 0) {
        await AdminAudit.create(
          [
            {
              adminId: admin.id,
              organizationId,
              action: "LOAN_SETTLEMENT_WAIVER",
              newValues: {
                loanId: loan._id,
                waivedAmount,
                waiverReason: params.waiverReason,
                paymentDate,
              },
              status: "SUCCESS",
            },
          ],
          { session }
        );
      }

      await Notification.create(
        [
          {
            organizationId: loan.organizationId,
            senderId: new mongoose.Types.ObjectId(admin.id),
            recipientId: loan.userId,
            relatedId: loan._id,
            title: loan.status === "COMPLETED" ? "Loan Fully Settled!" : "Loan Payment Recorded",
            message:
              loan.status === "COMPLETED"
                ? `Your loan of Rs. ${loan.principalAmount.toLocaleString()} has been completely paid off.`
                : `A loan payment of Rs. ${validAllocations
                    .reduce((s, a) => s + a.amount, 0)
                    .toLocaleString()} has been verified.`,
            type: "SUCCESS",
            isRead: false,
          },
        ],
        { session }
      );

      return {
        loan,
        emailMeta: {
          principalPaid: applied.PRINCIPAL,
          interestPaid: applied.INTEREST,
          penaltyPaid: applied.PENALTY,
          renewalFeePaid: applied.RENEWAL,
          totalPaid: validAllocations.reduce((s, a) => s + a.amount, 0),
          wasDurationRenewed: Boolean(params.shouldRenew),
          isFullySettled: loan.status === "COMPLETED",
        },
      };
    });

    const bs = adToBs(paymentDate);
    if (bs.monthName && bs.year) {
      await reconcileFromMonth(organizationId, `${bs.monthName} ${bs.year}`).catch(console.error);
    }

    // Non-blocking Loan Payment / Renewal / Full Settlement receipt email
    User.findById(result.loan.userId)
      .select("name accountNumber")
      .lean()
      .then((borrower) => {
        if (!borrower) return;
        sendEmailToMember({
          organizationId,
          userId: result.loan.userId.toString(),
          category: "LOAN",
          settingGate: "loanNotifications",
          allowFamilyCc: true,
          build: ({ ctx }) =>
            buildLoanPaymentEmail({
              orgName: ctx.orgName,
              templateConfig: ctx.templateConfig,
              borrowerName: borrower.name,
              accountNumber: borrower.accountNumber || "",
              totalPaid: result.emailMeta.totalPaid,
              principalPaid: result.emailMeta.principalPaid,
              interestPaid: result.emailMeta.interestPaid,
              penaltyPaid: result.emailMeta.penaltyPaid,
              renewalFeePaid: result.emailMeta.renewalFeePaid,
              remainingPrincipal: Number(result.loan.balanceAmount || 0),
              isFullySettled: result.emailMeta.isFullySettled,
              wasDurationRenewed: result.emailMeta.wasDurationRenewed,
              dueDate: result.loan.dueDate,
              paymentDate,
            }),
        }).catch(() => {});
      })
      .catch(() => {});

    revalidatePath("/dashboard/loans");
    return { success: true, data: JSON.parse(JSON.stringify(result.loan)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function undoLastSettlement(params: { loanId: string; adminId?: string }) {
  try {
    await connectDB();
    const checkLoan = await Loan.findById(params.loanId).select("organizationId").lean();
    if (!checkLoan) return { success: false, error: "Loan not found." };

    const { user: admin, organizationId } = await requireOrgAdmin(
      checkLoan.organizationId.toString(),
      { allowSecondary: false, allowDeveloper: false }
    );

    const affectedDate = await withTransaction(async (session) => {
      const loan = await Loan.findById(params.loanId).session(session || null);
      if (!loan) throw new Error("Loan not found.");

      const verified = loan.payments.filter((p) => p.verified === true);
      if (verified.length === 0) throw new Error("No verified settlements to undo.");

      const latestTimestamp = Math.max(...verified.map((p) => new Date(p.date).getTime()));
      const batch = verified.filter((p) => new Date(p.date).getTime() === latestTimestamp);
      const remaining = loan.payments.filter(
        (p) => !(p.verified === true && new Date(p.date).getTime() === latestTimestamp)
      );

      let advanceReverse = 0;
      for (const p of batch) {
        if (p.type === "PRINCIPAL") loan.principalPaid = Math.max(0, (loan.principalPaid || 0) - p.amount);
        if (p.type === "INTEREST") loan.interestPaid = Math.max(0, (loan.interestPaid || 0) - p.amount);
        if (p.type === "PENALTY") loan.penaltyPaid = Math.max(0, (loan.penaltyPaid || 0) - p.amount);
        if (p.type === "SERVICE_CHARGE")
          loan.serviceChargePaid = Math.max(0, (loan.serviceChargePaid || 0) - p.amount);
        if (p.type === "RENEWAL") loan.renewalPaid = Math.max(0, (loan.renewalPaid || 0) - p.amount);
        if (p.type === "ADVANCE") {
          loan.advancePaid = (loan.advancePaid || 0) - p.amount;
          advanceReverse -= p.amount;
        }
        if (p.type === "ORGANIZATION") {
          await Aggregation.findOneAndDelete(
            {
              organizationId: loan.organizationId,
              memberId: loan.userId,
              type: "MISCELLANEOUS",
              amount: p.amount,
              date: new Date(latestTimestamp),
            },
            { session }
          );
        }
      }

      if (advanceReverse !== 0) {
        await User.findByIdAndUpdate(
          loan.userId,
          { $inc: { advanceBalance: advanceReverse } },
          { session }
        );
      }

      // Roll back matching renewal if present
      const matchingRenewalIdx = loan.renewalHistory.findIndex(
        (r) => Math.abs(new Date(r.date).getTime() - latestTimestamp) < 1000
      );
      if (matchingRenewalIdx >= 0) {
        const [removed] = loan.renewalHistory.splice(matchingRenewalIdx, 1);
        loan.renewalAmount = Math.max(0, (loan.renewalAmount || 0) - (removed.renewalAmount || 0));
        loan.renewalCount = Math.max(0, (loan.renewalCount || 0) - 1);
        if (removed.prevDueDate) loan.dueDate = removed.prevDueDate;
      }

      loan.payments = remaining;
      loan.balanceAmount = Math.max(0, loan.principalAmount - (loan.principalPaid || 0));
      loan.status =
        loan.dueDate && loan.balanceAmount > 0 && Date.now() > new Date(loan.dueDate).getTime()
          ? "OVERDUE"
          : "ACTIVE";
      loan.completedAt = undefined;
      loan.settledSnapshot = undefined;
      loan.waivedAmount = 0;
      await loan.save({ session });

      await AdminAudit.create(
        [
          {
            adminId: admin.id,
            organizationId,
            action: "UNDO_LAST_SETTLEMENT",
            previousValues: { loanId: loan._id, batch },
            status: "SUCCESS",
          },
        ],
        { session }
      );

      return new Date(latestTimestamp);
    });

    const bs = adToBs(affectedDate);
    if (bs.monthName && bs.year) {
      await reconcileFromMonth(organizationId, `${bs.monthName} ${bs.year}`).catch(console.error);
    }

    revalidatePath("/dashboard/loans");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * CONFIRMED LIVE-DATA SAFETY:
 * - COMPLETED loans are ARCHIVED (`isArchived: true`), NEVER hard-deleted, preserving historical BankLedger balances!
 * - PENDING / APPROVED / REJECTED (never-disbursed) loans are cleanly deleted.
 * - ACTIVE / OVERDUE loans are soft-deleted (`status: "DELETED"`) with full reversal of advance balances & ledger.
 */
export async function deleteLoans(params: { loanIds: string[]; adminId?: string }) {
  try {
    if (!params.loanIds?.length) return { success: false, error: "No loans selected." };

    await connectDB();
    const first = await Loan.findById(params.loanIds[0]).select("organizationId").lean();
    if (!first) return { success: false, error: "Loan not found." };

    const { user: admin, organizationId } = await requireOrgAdmin(
      first.organizationId.toString(),
      { allowSecondary: false, allowDeveloper: false }
    );

    let earliestAffectedDate: Date | null = null;

    await withTransaction(async (session) => {
      const loans = await Loan.find({
        _id: { $in: params.loanIds },
        organizationId: new mongoose.Types.ObjectId(organizationId),
      }).session(session || null);

      for (const loan of loans) {
        if (loan.status === "COMPLETED") {
          // Archive completed loans instead of hard-deleting to keep historical BankLedger intact!
          loan.isArchived = true;
          loan.archivedAt = new Date();
          await loan.save({ session });
        } else if (loan.status === "PENDING" || loan.status === "APPROVED" || loan.status === "REJECTED") {
          await Loan.findByIdAndDelete(loan._id, { session });
        } else if (loan.status === "ACTIVE" || loan.status === "OVERDUE") {
          // Soft-delete active loan and reverse any advance credits earned on it
          if (loan.advancePaid && loan.advancePaid !== 0) {
            await User.findByIdAndUpdate(
              loan.userId,
              { $inc: { advanceBalance: -loan.advancePaid } },
              { session }
            );
          }
          loan.status = "DELETED";
          loan.deletedAt = new Date();
          loan.deletedById = new mongoose.Types.ObjectId(admin.id);
          await loan.save({ session });

          if (loan.activatedAt) {
            if (!earliestAffectedDate || loan.activatedAt < earliestAffectedDate) {
              earliestAffectedDate = loan.activatedAt;
            }
          }
        }
      }

      await AdminAudit.create(
        [
          {
            adminId: admin.id,
            organizationId,
            action: "ARCHIVE_OR_DELETE_LOANS",
            previousValues: { loanIds: params.loanIds },
            status: "SUCCESS",
          },
        ],
        { session }
      );
    });

    if (earliestAffectedDate) {
      const bs = adToBs(earliestAffectedDate);
      if (bs.monthName && bs.year) {
        await reconcileFromMonth(organizationId, `${bs.monthName} ${bs.year}`).catch(console.error);
      }
    }

    revalidatePath("/dashboard/loans");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * Safely ARCHIVES completed/rejected/deleted loans from the History tab without
 * erasing historical BankLedger records!
 */
export async function clearLoanHistory(organizationId: string, _ignoredAdminId?: string) {
  try {
    const { user: admin, organizationId: scopedOrgId } = await requireOrgAdmin(organizationId, {
      allowSecondary: false,
      allowDeveloper: false,
    });
    await connectDB();

    const res = await Loan.updateMany(
      {
        organizationId: new mongoose.Types.ObjectId(scopedOrgId),
        status: { $in: ["COMPLETED", "REJECTED", "DELETED"] },
        isArchived: { $ne: true },
      },
      { $set: { isArchived: true, archivedAt: new Date() } }
    );

    await AdminAudit.create({
      adminId: admin.id,
      organizationId: scopedOrgId,
      action: "ARCHIVE_LOAN_HISTORY",
      newValues: { archivedCount: res.modifiedCount },
      status: "SUCCESS",
    });

    revalidatePath("/dashboard/loans");
    return { success: true as const, archivedCount: res.modifiedCount };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getFinancialHealth(
  organizationId: string,
  month?: string,
  year?: number
) {
  try {
    const actor = await requireSession();
    if (actor.role !== "DEVELOPER" && actor.organizationId !== organizationId) {
      return { success: false, error: "Forbidden: Cross-organization access denied." };
    }

    await connectDB();
    const orgObjId = new mongoose.Types.ObjectId(organizationId);

    let calculationDate = new Date();
    let targetMonthStr = "";

    if (month && year) {
      const parsed = parseNepaliMonth(`${month} ${year}`);
      if (parsed.valid) {
        targetMonthStr = parsed.normalized;
        calculationDate = getNepaliMonthEndAd(parsed.year, parsed.month);
        if (calculationDate.getTime() > Date.now()) {
          calculationDate = new Date();
        }
      }
    }
    if (!targetMonthStr) {
      const bs = adToBs(calculationDate);
      targetMonthStr = `${bs.monthName} ${bs.year}`;
    }

    const [org, activeLoans, loanAgg, depositAgg, pendingApprovalsCount, ledgerData] =
      await Promise.all([
        Organization.findById(orgObjId).select("config financials rateHistory").lean(),
        Loan.find({
          organizationId: orgObjId,
          status: { $in: ["ACTIVE", "COMPLETED", "OVERDUE"] },
          activatedAt: { $lte: calculationDate },
        })
          .select(
            "principalAmount balanceAmount interestRate penaltyRate serviceChargeAmount renewalAmount renewalCount status activatedAt dueDate completedAt deletedAt payments renewalHistory"
          )
          .lean(),
        // FIXED: Exclude DELETED/REJECTED loans and unverified payments!
        Loan.aggregate([
          { $match: { organizationId: orgObjId, status: { $nin: ["DELETED", "REJECTED"] } } },
          { $unwind: "$payments" },
          {
            $match: {
              "payments.verified": true,
              "payments.date": { $lte: calculationDate },
            },
          },
          {
            $group: {
              _id: null,
              totalInterest: {
                $sum: {
                  $cond: [{ $in: ["$payments.type", ["INTEREST", "PENALTY"]] }, "$payments.amount", 0],
                },
              },
              totalFees: {
                $sum: {
                  $cond: [
                    { $in: ["$payments.type", ["SERVICE_CHARGE", "RENEWAL"]] },
                    "$payments.amount",
                    0,
                  ],
                },
              },
              totalAdvances: {
                $sum: { $cond: [{ $eq: ["$payments.type", "ADVANCE"] }, "$payments.amount", 0] },
              },
            },
          },
        ]),
        Deposit.aggregate([
          {
            $match: {
              organizationId: orgObjId,
              status: "APPROVED",
              depositDate: { $lte: calculationDate },
            },
          },
          {
            $group: {
              _id: null,
              totalAdvancedPayment: { $sum: { $ifNull: ["$advancedPayment", 0] } },
              totalCreditUsed: { $sum: { $ifNull: ["$creditUsed", 0] } },
            },
          },
        ]),
        // FIXED: Accurate org-wide pending approval count!
        Loan.countDocuments({
          organizationId: orgObjId,
          status: { $in: ["PENDING", "APPROVED"] },
        }),
        // FIXED: O(1) fast ledger read (zero write-on-read cascade!)
        getBankLedgerFast(organizationId, targetMonthStr),
      ]);

    if (!org) return { success: false, error: "Organization not found." };
    const renewalPeriod = org.config?.renewalPeriod || DEFAULT_LOAN_PERIOD_DAYS;
    const rateHistory = org.rateHistory || [];

    let totalActivePrincipalOutstanding = 0;
    let totalAccruedInterestActive = 0;
    let totalOutstandingFeesActive = 0;

    for (const loan of activeLoans) {
      const stats = calculateLoanStats(loan, calculationDate, {
        defaultRenewalPeriod: renewalPeriod,
        rateHistory,
      });
      if (stats.principalOutstanding > 0 || stats.outstandingAmount > 0) {
        totalActivePrincipalOutstanding += stats.principalOutstanding;
        totalAccruedInterestActive += stats.unpaidBaseInterest + stats.unpaidPenaltyInterest;
        totalOutstandingFeesActive += stats.unpaidSC + stats.unpaidRenewal;
      }
    }

    const totalInterestPaidGlobal = loanAgg[0]?.totalInterest || 0;
    const totalFeesPaidGlobal = loanAgg[0]?.totalFees || 0;
    const totalAdvancePool =
      (loanAgg[0]?.totalAdvances || 0) +
      (depositAgg[0]?.totalAdvancedPayment || 0) -
      (depositAgg[0]?.totalCreditUsed || 0);

    const availableBalance = ledgerData?.closingBalance || 0;
    const totalWorkingCapital = availableBalance + totalActivePrincipalOutstanding;
    const initialFunds = Math.max(
      totalWorkingCapital,
      org.financials?.initialOpeningBalance || 0,
      1
    );

    return {
      success: true,
      data: {
        totalActiveLoans: Math.ceil(totalActivePrincipalOutstanding),
        availableBalance: Math.ceil(availableBalance),
        initialFunds: Math.ceil(initialFunds),
        totalCollectedInterestSettled: Math.ceil(totalInterestPaidGlobal),
        totalFeesPaidGlobal: Math.ceil(totalFeesPaidGlobal),
        totalAccruedInterestActive: Math.ceil(totalAccruedInterestActive),
        totalOutstandingFeesActive: Math.ceil(totalOutstandingFeesActive),
        totalAdvancePaidActive: Math.ceil(totalAdvancePool),
        pendingApprovalsCount,
        config: {
          interestRate: org.config?.interestRate ?? 12,
          penaltyRate: org.config?.penaltyRate ?? 20,
          renewalPeriod,
          serviceChargeRate: org.config?.serviceChargeRate ?? 0.5,
          renewalChargeRate: org.config?.renewalChargeRate ?? 0.5,
          showLiquidityWarning: Boolean(org.config?.showLiquidityWarning),
          liquidityReservePercentage: org.config?.liquidityReservePercentage ?? 10,
        },
        rateHistory: JSON.parse(JSON.stringify(rateHistory)),
        asOf: calculationDate.toISOString(),
      },
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getFinancialAuditLogs(organizationId: string) {
  try {
    await requireOrgAdmin(organizationId, {
      allowSecondary: true,
      allowDeveloper: true,
      verifyActive: false,
    });
    await connectDB();

    const orgObjId = new mongoose.Types.ObjectId(organizationId);
    const [loans, deposits, ledgers] = await Promise.all([
      Loan.find({ organizationId: orgObjId, status: { $nin: ["DELETED", "REJECTED"] } })
        .select("userId principalAmount payments")
        .populate("userId", "name accountNumber")
        .sort({ updatedAt: -1 })
        .limit(300)
        .lean(),
      Deposit.find({ organizationId: orgObjId, status: "APPROVED" })
        .select("userId amount advancedPayment fineApplied creditUsed depositType month depositDate remarks")
        .populate("userId", "name accountNumber")
        .sort({ depositDate: -1 })
        .limit(500)
        .lean(),
      BankLedger.find({ organizationId: orgObjId })
        .select("month bankInterest bankCharges totalExpenditure updatedAt")
        .sort({ createdAt: -1 })
        .limit(60)
        .lean(),
    ]);

    const logs: Array<Record<string, unknown>> = [];

    for (const loan of loans) {
      const u = loan.userId as unknown as { name?: string; accountNumber?: string } | null;
      for (const p of loan.payments || []) {
        if (!p.verified) continue;
        logs.push({
          date: p.date,
          memberName: u?.name || "Unknown",
          accountNumber: u?.accountNumber || "N/A",
          type: p.type,
          amount: p.amount,
          source: "LOAN",
          remarks: `Loan payment (${p.type})`,
        });
      }
    }

    for (const dep of deposits) {
      const u = dep.userId as unknown as { name?: string; accountNumber?: string } | null;
      const netAmount =
        (dep.amount || 0) + (dep.advancedPayment || 0) + (dep.fineApplied || 0) - (dep.creditUsed || 0);
      logs.push({
        date: dep.depositDate,
        memberName: u?.name || "Unknown",
        accountNumber: u?.accountNumber || "N/A",
        type: dep.depositType,
        amount: netAmount,
        source: "DEPOSIT",
        remarks: dep.remarks || dep.month,
      });
    }

    for (const l of ledgers) {
      if (l.bankInterest > 0) {
        logs.push({
          date: l.updatedAt,
          memberName: "Bank Statement",
          accountNumber: "BANK",
          type: "BANK_INTEREST",
          amount: l.bankInterest,
          source: "LEDGER",
          remarks: l.month,
        });
      }
    }

    logs.sort((a, b) => new Date(String(b.date)).getTime() - new Date(String(a.date)).getTime());
    return { success: true, data: JSON.parse(JSON.stringify(logs)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function submitLoanRepaymentRequest(params: {
  loanId: string;
  amount: number;
  proof?: string;
  type?: LoanPaymentType;
  intendedAction?: "INTEREST_ONLY" | "RENEWAL" | "PARTIAL" | "FULL_SETTLEMENT";
  remarks?: string;
}) {
  try {
    await connectDB();
    const loan = await Loan.findById(params.loanId);
    if (!loan) return { success: false, error: "Loan not found." };

    const { actor } = await requireMemberAccess(loan.userId.toString(), {
      allowFamilySwitch: true,
      verifyActive: true,
    });

    if (loan.status !== "ACTIVE" && loan.status !== "OVERDUE") {
      return { success: false, error: "Repayments can only be submitted for active or overdue loans." };
    }

    const amount = Number(params.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { success: false, error: "Repayment amount must be greater than zero." };
    }

    let proofUrl = params.proof || "";
    if (proofUrl.startsWith("data:image/")) {
      proofUrl = await uploadDataUriToCloudinary(proofUrl, {
        organizationId: loan.organizationId.toString(),
        category: "proofs",
      });
    }

    const intent = params.intendedAction || "PARTIAL";
    const resolvedType: LoanPaymentType =
      params.type ||
      (intent === "RENEWAL"
        ? "RENEWAL"
        : intent === "INTEREST_ONLY"
          ? "INTEREST"
          : "PRINCIPAL");

    const intentLabel =
      intent === "INTEREST_ONLY"
        ? "Interest Only (Keep Duration)"
        : intent === "RENEWAL"
          ? "Interest + Renewal Fee"
          : intent === "FULL_SETTLEMENT"
            ? "Full Settlement"
            : "Loan Repayment";

    const cleanRemarks = [intentLabel, params.remarks ? String(params.remarks).trim() : ""]
      .filter(Boolean)
      .join(" — ")
      .slice(0, 300);

    loan.payments.push({
      date: new Date(),
      amount,
      type: resolvedType,
      proof: proofUrl,
      remarks: cleanRemarks,
      intendedAction: intent,
      verified: false,
    });
    await loan.save();

    await Notification.create({
      organizationId: loan.organizationId,
      senderId: new mongoose.Types.ObjectId(actor.id),
      targetRole: "ADMIN",
      relatedId: loan._id,
      title: "Loan Repayment Receipt Submitted",
      message: `${actor.name} submitted Rs. ${amount.toLocaleString()} (${intentLabel}) with receipt awaiting admin verification.`,
      type: "INFO",
      isRead: false,
    });

    // Non-blocking alert email to Org Admins
    sendEmailToOrgAdmins({
      organizationId: loan.organizationId.toString(),
      category: "LOAN",
      settingGate: "adminPendingAlerts",
      build: ({ ctx, adminName }) => {
        const rendered = renderDynamicEmail({
          orgName: ctx.orgName,
          templateConfig: ctx.templateConfig,
          recipientName: adminName,
          badgeText: "Loan Repayment Pending",
          badgeTone: "amber",
          headline: `Loan Repayment Receipt Submitted — ${actor.name}`,
          introText: `${actor.name} submitted a loan payment receipt (${intentLabel}) awaiting admin verification.`,
          rows: [
            { label: "Borrower", value: actor.name },
            { label: "Submitted Amount", value: formatMoney(amount), highlight: true },
            { label: "Payment Purpose", value: intentLabel },
          ],
          ctaLabel: "Verify in Loans Desk",
          ctaUrl: `${getPortalBaseUrl()}/dashboard/loans`,
        });
        return {
          subject: `Pending Loan Payment: ${actor.name} (${formatMoney(amount)})`,
          ...rendered,
        };
      },
    }).catch(() => {});

    revalidatePath("/dashboard/loans");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * Admin / Secondary Admin rejects an unverified member loan repayment proof
 * without affecting verified loan balances or BankLedger.
 */
export async function rejectPendingLoanRepayment(params: {
  loanId: string;
  paymentId?: string;
  reason?: string;
}) {
  try {
    await connectDB();
    const loan = await Loan.findById(params.loanId);
    if (!loan) return { success: false, error: "Loan not found." };

    const { user: admin, organizationId } = await requireOrgAdmin(
      loan.organizationId.toString(),
      { allowSecondary: true, allowDeveloper: false }
    );

    const beforeCount = loan.payments.length;
    const removed: Array<{ amount: number; date: Date }> = [];

    loan.payments = loan.payments.filter((p) => {
      if (p.verified === true) return true;
      if (params.paymentId && p._id?.toString() !== params.paymentId) return true;
      removed.push({ amount: p.amount, date: p.date });
      return false;
    });

    if (loan.payments.length === beforeCount) {
      return { success: false, error: "No pending repayment submission found to reject." };
    }

    await loan.save();

    const cleanReason =
      String(params.reason || "").trim() || "Receipt could not be verified. Please re-upload.";

    await Promise.all([
      AdminAudit.create({
        adminId: admin.id,
        organizationId,
        action: "REJECT_LOAN_REPAYMENT_PROOF",
        previousValues: { loanId: loan._id, removed },
        newValues: { reason: cleanReason },
        status: "SUCCESS",
      }),
      Notification.create({
        organizationId: loan.organizationId,
        senderId: new mongoose.Types.ObjectId(admin.id),
        recipientId: loan.userId,
        relatedId: loan._id,
        title: "Loan Repayment Receipt Rejected",
        message: `Your submitted loan repayment receipt was rejected. Reason: ${cleanReason}`,
        type: "WARNING",
        isRead: false,
      }),
    ]);

    revalidatePath("/dashboard/loans");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * Member / Guardian cancels their own unverified pending loan repayment submission.
 */
export async function cancelPendingLoanRepayment(params: {
  loanId: string;
  paymentId: string;
}) {
  try {
    await connectDB();
    const loan = await Loan.findById(params.loanId);
    if (!loan) return { success: false, error: "Loan not found." };

    await requireMemberAccess(loan.userId.toString(), {
      allowFamilySwitch: true,
      verifyActive: true,
    });

    const beforeCount = loan.payments.length;
    loan.payments = loan.payments.filter(
      (p) => !(p.verified !== true && p._id?.toString() === params.paymentId)
    );

    if (loan.payments.length === beforeCount) {
      return { success: false, error: "Pending repayment submission not found or already verified." };
    }

    await loan.save();
    revalidatePath("/dashboard/loans");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

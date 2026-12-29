"use server";

import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/db";
import { withTransaction } from "@/lib/db/transactions";
import Deposit from "@/lib/models/Deposit";
import Aggregation from "@/lib/models/Aggregation";
import User from "@/lib/models/User";
import Notification from "@/lib/models/Notification";
import Organization from "@/lib/models/Organization";
import AdminAudit from "@/lib/models/AdminAudit";
import BankLedger from "@/lib/models/BankLedger";
import Loan from "@/lib/models/Loan";
import {
  requireMemberAccess,
  requireOrgAdmin,
  requireSession,
  actionErrorResponse,
} from "@/lib/auth/guards";
import {
  adToBs,
  compareNepaliMonths,
  escapeRegex,
  getNepaliMonthEndAd,
  getNepaliMonthStartAd,
  getPreviousNepaliMonth,
  NEPALI_MONTHS,
  parseNepaliMonth,
} from "@/lib/domain/nepali-date";
import {
  calculateDepositBreakdown,
  getDepositAdvanceDelta,
  type DepositType,
} from "@/lib/domain/deposit-math";
import { reconcileFromMonth } from "@/lib/services/ledger-service";
import { sendEmailToMember, sendEmailToOrgAdmins } from "@/lib/email/email-service";
import {
  buildDepositReceiptEmail,
  formatMoney,
  getPortalBaseUrl,
  renderDynamicEmail,
} from "@/lib/email/templates";
import { uploadDataUriToCloudinary } from "@/lib/services/storage";

const USER_PUBLIC_FIELDS =
  "name email profileImage nickname accountNumber phoneNumber committeeRole isActive role advanceBalance joinedMonth entryNavPaid dateOfBirth gender address";

function sanitizeDepositForList(dep: Record<string, unknown>) {
  const proof = typeof dep.proof === "string" ? dep.proof : "";
  const isInlineBase64 = proof.startsWith("data:");
  return {
    ...dep,
    hasProof: Boolean(proof),
    // Never ship multi-MB Base64 strings inside table lists; UI fetches on-demand via /api/v1/deposits/[id]/proof
    proof: isInlineBase64 ? "" : proof,
  };
}

export async function getDeposits(params: {
  organizationId: string;
  page?: number;
  limit?: number;
  search?: string;
  fromDate?: string;
  toDate?: string;
  status?: string;
  month?: string;
  depositTypes?: string[];
  includeProof?: boolean;
}) {
  try {
    const actor = await requireSession();
    const orgId = actor.role === "DEVELOPER" ? params.organizationId : actor.organizationId || "";
    if (!orgId) return { success: false, error: "Organization ID is required." };
    if (actor.role !== "DEVELOPER" && orgId !== actor.organizationId) {
      return { success: false, error: "Forbidden: Cross-organization access denied." };
    }

    await connectDB();

    const page = Math.max(1, params.page || 1);
    const limit = Math.min(1000, Math.max(1, params.limit || 30));
    const { search, fromDate, toDate, status, month, depositTypes } = params;
    const orgObjId = new mongoose.Types.ObjectId(orgId);

    if (status === "NOT_DEPOSITED") {
      let targetMonth = month;
      if (!targetMonth || targetMonth === "all") {
        const currentNepali = adToBs(new Date());
        targetMonth = `${NEPALI_MONTHS[currentNepali.month - 1]} ${currentNepali.year}`;
      }
      const parsedTarget = parseNepaliMonth(targetMonth);
      const normalizedMonth = parsedTarget.valid ? parsedTarget.normalized : targetMonth;
      const monthRegex = new RegExp(`^${escapeRegex(normalizedMonth)}$`, "i");

      const userQuery: Record<string, unknown> = {
        organizationId: orgObjId,
        role: "USER",
        isActive: true,
      };
      if (search && search.trim()) {
        const rx = new RegExp(escapeRegex(search.trim()), "i");
        userQuery.$or = [{ name: rx }, { accountNumber: rx }, { nickname: rx }];
      }

      // Single parallel batch — eliminates N+1 loop!
      const [activeUsers, paidRecords, rejectedRecords, org] = await Promise.all([
        User.find(userQuery).select(USER_PUBLIC_FIELDS).sort({ name: 1 }).lean(),
        Deposit.find({
          organizationId: orgObjId,
          depositType: "MONTHLY",
          month: { $regex: monthRegex },
          status: { $in: ["APPROVED", "PENDING"] },
        })
          .select("userId")
          .lean(),
        Deposit.find({
          organizationId: orgObjId,
          depositType: "MONTHLY",
          month: { $regex: monthRegex },
          status: "REJECTED",
        })
          .populate("userId", USER_PUBLIC_FIELDS)
          .lean(),
        Organization.findById(orgObjId).select("config.monthlyDepositAmount").lean(),
      ]);

      const depositedUserIds = new Set(paidRecords.map((d) => d.userId.toString()));
      const rejectedByUserId = new Map<string, Record<string, unknown>>();
      for (const r of rejectedRecords) {
        const uid = (r.userId as unknown as { _id?: { toString(): string } })?._id?.toString();
        if (uid && !rejectedByUserId.has(uid)) {
          rejectedByUserId.set(uid, sanitizeDepositForList(r as unknown as Record<string, unknown>));
        }
      }

      const defaultAmount = org?.config?.monthlyDepositAmount || 1000;
      const now = new Date();

      const virtualDeposits = activeUsers
        .filter((u) => {
          if (depositedUserIds.has(u._id.toString())) return false;
          // Do not flag NAV-enrolled members as unpaid for months prior to their joinedMonth
          if (u.joinedMonth) {
            const parsedJoined = parseNepaliMonth(u.joinedMonth);
            if (
              parsedJoined.valid &&
              compareNepaliMonths(normalizedMonth, parsedJoined.normalized) < 0
            ) {
              return false;
            }
          }
          return true;
        })
        .map((user) => {
          const existingRejected = rejectedByUserId.get(user._id.toString());
          if (existingRejected) return existingRejected;
          return {
            _id: `virtual-${user._id}-${normalizedMonth.replace(/\s+/g, "-")}`,
            userId: user,
            organizationId: orgId,
            depositType: "MONTHLY",
            amount: defaultAmount,
            advancedPayment: 0,
            creditUsed: 0,
            month: normalizedMonth,
            depositDate: now,
            proof: "",
            hasProof: false,
            status: "REJECTED",
            fineApplied: 0,
            remarks: "Not Deposited (Unpaid)",
            isVirtual: true,
            createdAt: now,
            updatedAt: now,
          };
        });

      const total = virtualDeposits.length;
      const skip = (page - 1) * limit;
      const paginatedData = virtualDeposits.slice(skip, skip + limit);

      return {
        success: true,
        data: JSON.parse(JSON.stringify(paginatedData)),
        pagination: { total, pages: Math.ceil(total / limit), currentPage: page },
      };
    }

    const query: Record<string, unknown> = { organizationId: orgObjId };

    // Non-admin members can only list their own deposits
    if (actor.role === "USER" && !actor.isSecondaryAdmin) {
      query.userId = new mongoose.Types.ObjectId(actor.id);
    }

    if (status && status !== "all") {
      query.status = status;
    }

    if (month && month !== "all") {
      const parsed = parseNepaliMonth(month);
      query.month = parsed.valid
        ? new RegExp(`^${escapeRegex(parsed.normalized)}$`, "i")
        : new RegExp(escapeRegex(month), "i");
    }

    if (depositTypes && depositTypes.length > 0) {
      query.depositType = { $in: depositTypes };
    }

    if (search && search.trim()) {
      const rx = new RegExp(escapeRegex(search.trim()), "i");
      if (actor.role === "USER" && !actor.isSecondaryAdmin) {
        query.remarks = rx;
      } else {
        const matchingUsers = await User.find({
          organizationId: orgObjId,
          $or: [{ name: rx }, { accountNumber: rx }, { nickname: rx }],
        })
          .select("_id")
          .lean();
        query.$or = [
          { userId: { $in: matchingUsers.map((u) => u._id) } },
          { remarks: rx },
        ];
      }
    }

    if (fromDate || toDate) {
      const dateFilter: Record<string, Date> = {};
      if (fromDate) dateFilter.$gte = new Date(fromDate);
      if (toDate) dateFilter.$lte = new Date(toDate);
      query.depositDate = dateFilter;
    }

    const skip = (page - 1) * limit;
    const [deposits, total] = await Promise.all([
      Deposit.find(query)
        .populate("userId", USER_PUBLIC_FIELDS)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Deposit.countDocuments(query),
    ]);

    const mapped = params.includeProof
      ? deposits
      : deposits.map((d) => sanitizeDepositForList(d as unknown as Record<string, unknown>));

    return {
      success: true,
      data: JSON.parse(JSON.stringify(mapped)),
      pagination: { total, pages: Math.ceil(total / limit), currentPage: page },
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getDepositProof(depositId: string) {
  try {
    const actor = await requireSession();
    await connectDB();

    const dep = await Deposit.findById(depositId)
      .select("proof userId organizationId")
      .lean();
    if (!dep) return { success: false, error: "Deposit not found." };

    const sameOrg = actor.organizationId === dep.organizationId?.toString();
    const isAdminOrDev =
      actor.role === "DEVELOPER" ||
      ((actor.role === "ADMIN" || actor.isSecondaryAdmin) && sameOrg);

    if (!isAdminOrDev) {
      await requireMemberAccess(dep.userId.toString());
    }

    return { success: true, proof: dep.proof || "" };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function updateDeposit(
  id: string,
  data: {
    amount?: number;
    advancedPayment?: number;
    creditUsed?: number;
    fineApplied?: number;
    month?: string;
    depositDate?: Date | string;
    depositType?: DepositType;
    remarks?: string;
    status?: "PENDING" | "APPROVED" | "REJECTED";
  }
) {
  try {
    await connectDB();
    const existing = await Deposit.findById(id).lean();
    if (!existing) return { success: false, error: "Deposit not found." };

    const { user: admin, organizationId } = await requireOrgAdmin(
      existing.organizationId.toString(),
      { allowSecondary: true, allowDeveloper: false }
    );

    const parsedMonth = data.month ? parseNepaliMonth(data.month) : null;
    if (data.month && (!parsedMonth || !parsedMonth.valid)) {
      return { success: false, error: "Invalid Nepali month." };
    }

    const updated = await withTransaction(async (session) => {
      const oldDep = await Deposit.findById(id).session(session || null);
      if (!oldDep) throw new Error("Deposit not found.");
      const prevSnapshot = oldDep.toObject();

      const oldAdvanceDelta =
        oldDep.status === "APPROVED" ? getDepositAdvanceDelta(oldDep) : 0;

      if (data.amount !== undefined) oldDep.amount = Math.max(0, Number(data.amount) || 0);
      if (data.advancedPayment !== undefined)
        oldDep.advancedPayment = Number(data.advancedPayment) || 0;
      if (data.creditUsed !== undefined)
        oldDep.creditUsed = Math.max(0, Number(data.creditUsed) || 0);
      if (data.fineApplied !== undefined)
        oldDep.fineApplied = Math.max(0, Number(data.fineApplied) || 0);
      if (parsedMonth?.valid) oldDep.month = parsedMonth.normalized;
      if (data.depositDate !== undefined) oldDep.depositDate = new Date(data.depositDate);
      if (data.depositType !== undefined) oldDep.depositType = data.depositType;
      if (data.remarks !== undefined) oldDep.remarks = String(data.remarks).slice(0, 500);
      if (data.status !== undefined) oldDep.status = data.status;

      await oldDep.save({ session });

      const newAdvanceDelta =
        oldDep.status === "APPROVED" ? getDepositAdvanceDelta(oldDep) : 0;
      const diff = newAdvanceDelta - oldAdvanceDelta;

      if (diff !== 0) {
        await User.findByIdAndUpdate(
          oldDep.userId,
          { $inc: { advanceBalance: diff } },
          { session }
        );
      }

      await AdminAudit.create(
        [
          {
            adminId: admin.id,
            organizationId,
            action: "UPDATE_DEPOSIT",
            previousValues: prevSnapshot,
            newValues: oldDep.toObject(),
            status: "SUCCESS",
          },
        ],
        { session }
      );

      return { dep: oldDep, prevMonth: prevSnapshot.month };
    });

    await reconcileFromMonth(organizationId, updated.prevMonth).catch(console.error);
    if (updated.dep.month !== updated.prevMonth) {
      await reconcileFromMonth(organizationId, updated.dep.month).catch(console.error);
    }

    revalidatePath("/dashboard/deposits");
    return { success: true, data: JSON.parse(JSON.stringify(updated.dep)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function createDeposit(data: {
  userId: string;
  organizationId: string;
  amount: number;
  creditUsed?: number;
  /** Optional Admin override for explicit fine (e.g., from Batch Monthly Collection) */
  fineApplied?: number;
  /** Optional Admin override for explicit advance top-up (e.g., from Batch Monthly Collection) */
  advancedPayment?: number;
  month: string;
  depositDate?: Date | string;
  proof?: string;
  depositType?: DepositType;
  remarks?: string;
  status?: "PENDING" | "APPROVED";
}) {
  try {
    const { actor, isAdminActor } = await requireMemberAccess(data.userId, {
      allowFamilySwitch: true,
      verifyActive: true,
    });

    await connectDB();
    const targetUser = await User.findById(data.userId).lean();
    if (!targetUser || !targetUser.organizationId) {
      return { success: false, error: "Member or organization not found." };
    }

    const organizationId = targetUser.organizationId.toString();
    if (data.organizationId && data.organizationId !== organizationId) {
      return { success: false, error: "Forbidden: Organization mismatch." };
    }

    const org = await Organization.findById(organizationId).select("config").lean();
    if (!org) return { success: false, error: "Organization not found." };

    const parsedMonth = parseNepaliMonth(data.month);
    if (!parsedMonth.valid) {
      return { success: false, error: "Invalid Nepali month." };
    }

    const requestedType: DepositType = data.depositType || "MONTHLY";
    const payDate = data.depositDate ? new Date(data.depositDate) : new Date();
    const cashAmount = Math.max(0, Number(data.amount) || 0);
    const requestedCredit = Math.max(0, Number(data.creditUsed) || 0);

    if (cashAmount <= 0 && requestedCredit <= 0) {
      return { success: false, error: "Deposit amount or advance credit must be greater than zero." };
    }

    if (requestedCredit > (targetUser.advanceBalance || 0)) {
      return {
        success: false,
        error: `Insufficient advance balance. Available: Rs. ${targetUser.advanceBalance || 0}`,
      };
    }

    // Check duplicate active monthly deposit -> auto-convert to ADVANCE credit instead of duplicating!
    let hasExistingMonthly = false;
    if (requestedType === "MONTHLY") {
      const dup = await Deposit.findOne({
        organizationId,
        userId: data.userId,
        depositType: "MONTHLY",
        month: { $regex: new RegExp(`^${escapeRegex(parsedMonth.normalized)}$`, "i") },
        status: { $in: ["PENDING", "APPROVED"] },
      })
        .select("_id")
        .lean();
      if (dup) {
        hasExistingMonthly = true;
        if (cashAmount <= 0) {
          return {
            success: false,
            error: `Monthly deposit for ${parsedMonth.normalized} already exists. Enter a cash amount to top up Advance Credit.`,
          };
        }
      }
    }

    const computedBreakdown = calculateDepositBreakdown({
      depositType: requestedType,
      targetMonth: parsedMonth.normalized,
      depositDate: payDate,
      monthlyDepositAmount: org.config?.monthlyDepositAmount || 1000,
      lateFee: org.config?.lateFee || 30,
      cashAmount,
      creditUsed: hasExistingMonthly ? 0 : requestedCredit,
      availableCredit: targetUser.advanceBalance || 0,
      alreadyPaidForMonth: hasExistingMonthly,
    });

    // When Admin explicitly passes fineApplied or advancedPayment in Batch Collect for a MONTHLY deposit,
    // honor the explicit breakdown cleanly while maintaining strict bank-cash & advance-wallet invariants.
    const hasExplicitAdminSplit =
      isAdminActor &&
      requestedType === "MONTHLY" &&
      !hasExistingMonthly &&
      (data.fineApplied !== undefined || data.advancedPayment !== undefined);

    const breakdown = hasExplicitAdminSplit
      ? (() => {
          const monthlyBase = org.config?.monthlyDepositAmount || 1000;
          const explicitFine = Math.max(0, Number(data.fineApplied) || 0);
          const explicitAdv = Math.max(0, Number(data.advancedPayment) || 0);
          const validCredit = Math.min(
            requestedCredit,
            Math.max(0, targetUser.advanceBalance || 0),
            monthlyBase + explicitFine
          );
          return {
            ...computedBreakdown,
            effectiveType: "MONTHLY" as DepositType,
            principalAmount: monthlyBase,
            fineApplied: explicitFine,
            advancedPayment: explicitAdv,
            creditUsed: validCredit,
          };
        })()
      : computedBreakdown;

    const autoDupNote = hasExistingMonthly
      ? `[Auto-converted to Advance Credit: Monthly deposit for ${parsedMonth.normalized} already exists]`
      : "";
    const combinedRemarks = [data.remarks ? String(data.remarks).trim() : "", autoDupNote]
      .filter(Boolean)
      .join(" — ")
      .slice(0, 500);

    // Only Admins/Secondary Admins may directly register APPROVED deposits
    const finalStatus: "PENDING" | "APPROVED" =
      isAdminActor && data.status === "APPROVED" ? "APPROVED" : "PENDING";

    // Upload proof to Cloudinary if it's an inline Base64 image
    let proofUrl = data.proof || "";
    if (proofUrl.startsWith("data:image/")) {
      proofUrl = await uploadDataUriToCloudinary(proofUrl, {
        organizationId,
        category: "proofs",
      });
    }

    const created = await withTransaction(async (session) => {
      if (finalStatus === "APPROVED" && breakdown.creditUsed > 0) {
        const updatedUser = await User.findOneAndUpdate(
          {
            _id: targetUser._id,
            advanceBalance: { $gte: breakdown.creditUsed },
          },
          { $inc: { advanceBalance: breakdown.advancedPayment - breakdown.creditUsed } },
          { session, new: true }
        );
        if (!updatedUser) {
          throw new Error("Insufficient advance balance to complete this deposit.");
        }
      } else if (finalStatus === "APPROVED" && breakdown.advancedPayment !== 0) {
        await User.findByIdAndUpdate(
          targetUser._id,
          { $inc: { advanceBalance: breakdown.advancedPayment } },
          { session }
        );
      }

      const [doc] = await Deposit.create(
        [
          {
            userId: targetUser._id,
            organizationId: targetUser.organizationId,
            depositType: breakdown.effectiveType,
            amount: breakdown.principalAmount,
            advancedPayment: breakdown.advancedPayment,
            creditUsed: breakdown.creditUsed,
            fineApplied: breakdown.fineApplied,
            month: parsedMonth.normalized,
            depositDate: payDate,
            proof: proofUrl,
            status: finalStatus,
            verifiedBy: finalStatus === "APPROVED" ? new mongoose.Types.ObjectId(actor.id) : undefined,
            remarks: combinedRemarks || undefined,
          },
        ],
        { session }
      );

      if (finalStatus === "PENDING") {
        // Notify organization admins (properly scoped to organizationId!)
        await Notification.create(
          [
            {
              organizationId: targetUser.organizationId,
              senderId: new mongoose.Types.ObjectId(actor.id),
              targetRole: "ADMIN",
              relatedId: doc._id,
              title: "New Deposit Submitted",
              message: `${targetUser.name} submitted Rs. ${cashAmount}${
                breakdown.creditUsed > 0 ? ` (+ Rs. ${breakdown.creditUsed} credit)` : ""
              } for ${parsedMonth.normalized}.`,
              type: "INFO",
              isRead: false,
            },
          ],
          { session }
        );
      } else {
        await Notification.create(
          [
            {
              organizationId: targetUser.organizationId,
              senderId: new mongoose.Types.ObjectId(actor.id),
              recipientId: targetUser._id,
              relatedId: doc._id,
              title: "Deposit Recorded & Approved",
              message: `Your ${breakdown.effectiveType} deposit of Rs. ${
                breakdown.principalAmount + breakdown.fineApplied + breakdown.advancedPayment
              } for ${parsedMonth.normalized} has been approved.`,
              type: "SUCCESS",
              isRead: false,
            },
          ],
          { session }
        );
      }

      return doc;
    });

    if (finalStatus === "APPROVED") {
      await reconcileFromMonth(organizationId, parsedMonth.normalized).catch(console.error);
    }

    // Non-blocking Google SMTP emails (never blocks or rolls back ledger!)
    if (finalStatus === "PENDING") {
      sendEmailToOrgAdmins({
        organizationId,
        category: "DEPOSIT",
        settingGate: "adminPendingAlerts",
        build: ({ ctx, adminName }) => {
          const rendered = renderDynamicEmail({
            orgName: ctx.orgName,
            templateConfig: ctx.templateConfig,
            recipientName: adminName,
            badgeText: "Pending Verification",
            badgeTone: "amber",
            headline: `New Deposit Submitted — ${targetUser.name}`,
            introText: `${targetUser.name} (#${targetUser.accountNumber}) uploaded a deposit receipt for ${parsedMonth.normalized} awaiting your verification.`,
            rows: [
              { label: "Member", value: `${targetUser.name} (#${targetUser.accountNumber})` },
              { label: "Month (BS)", value: parsedMonth.normalized },
              { label: "Cash Submitted", value: formatMoney(cashAmount), highlight: true },
              ...(breakdown.creditUsed > 0
                ? [{ label: "Wallet Credit Used", value: formatMoney(breakdown.creditUsed) }]
                : []),
            ],
            ctaLabel: "Review Pending Deposits",
            ctaUrl: `${getPortalBaseUrl()}/dashboard/deposits`,
          });
          return {
            subject: `Pending Deposit Verification: ${targetUser.name} (${parsedMonth.normalized})`,
            ...rendered,
          };
        },
      }).catch(() => {});
    } else {
      User.findById(targetUser._id)
        .select("advanceBalance")
        .lean()
        .then((freshUser) =>
          sendEmailToMember({
            organizationId,
            userId: targetUser._id.toString(),
            category: "DEPOSIT",
            settingGate: "depositNotifications",
            allowFamilyCc: true,
            build: ({ ctx, minorBanner }) =>
              buildDepositReceiptEmail({
                orgName: ctx.orgName,
                templateConfig: ctx.templateConfig,
                memberName: targetUser.name,
                accountNumber: targetUser.accountNumber || "",
                month: parsedMonth.normalized,
                baseAmount: breakdown.principalAmount,
                fineApplied: breakdown.fineApplied,
                advanceAdded: breakdown.advancedPayment,
                advanceUsed: breakdown.creditUsed,
                totalCashPaid:
                  breakdown.principalAmount + breakdown.fineApplied + breakdown.advancedPayment,
                newAdvanceBalance: Number(freshUser?.advanceBalance || 0),
                minorBanner,
              }),
          })
        )
        .catch(() => {});
    }

    revalidatePath("/dashboard/deposits");
    revalidatePath("/dashboard");
    return {
      success: true,
      convertedToAdvance: Boolean(breakdown.convertedFromDuplicate),
      data: JSON.parse(JSON.stringify(created)),
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function createMultipleDeposits(
  items: Array<{
    userId: string;
    organizationId: string;
    amount: number;
    creditUsed?: number;
    fineApplied?: number;
    advancedPayment?: number;
    month: string;
    depositDate?: Date | string;
    proof?: string;
    depositType?: DepositType;
    remarks?: string;
    status?: "PENDING" | "APPROVED";
  }>
) {
  try {
    if (!Array.isArray(items) || items.length === 0) {
      return { success: false, error: "No deposits provided." };
    }

    // Upload shared proof ONCE before looping (avoids duplicating multi-MB uploads!)
    let uploadedSharedProof: string | null = null;
    const firstProof = items[0]?.proof || "";
    if (firstProof.startsWith("data:image/")) {
      uploadedSharedProof = await uploadDataUriToCloudinary(firstProof, {
        organizationId: items[0]?.organizationId,
        category: "proofs",
      });
    }

    const createdDocs = [];
    const errors: string[] = [];

    for (const item of items) {
      const proofToUse =
        uploadedSharedProof && item.proof === firstProof ? uploadedSharedProof : item.proof;
      const res = await createDeposit({ ...item, proof: proofToUse });
      if (res.success && "data" in res) {
        createdDocs.push(res.data);
      } else if (!res.success && "error" in res && res.error) {
        errors.push(res.error);
      }
    }

    if (createdDocs.length === 0) {
      return { success: false, error: errors[0] || "Failed to create deposits." };
    }

    return {
      success: true,
      count: createdDocs.length,
      data: createdDocs,
      warning: errors.length > 0 ? errors.join("; ") : undefined,
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function processDeposits(
  ids: string[],
  action: "APPROVED" | "REJECTED",
  _ignoredAdminId: string,
  rejectionReason?: string
) {
  try {
    if (!Array.isArray(ids) || ids.length === 0) {
      return { success: false, error: "No deposits selected." };
    }

    await connectDB();
    const firstDep = await Deposit.findById(ids[0]).select("organizationId").lean();
    if (!firstDep) return { success: false, error: "Deposit not found." };

    const { user: admin, organizationId } = await requireOrgAdmin(
      firstDep.organizationId.toString(),
      { allowSecondary: true, allowDeveloper: false }
    );

    const affectedMonths = new Set<string>();
    const emailQueue: Array<{
      userId: string;
      month: string;
      baseAmount: number;
      fineApplied: number;
      advanceAdded: number;
      advanceUsed: number;
      autoConverted: boolean;
    }> = [];

    await withTransaction(async (session) => {
      // Process atomically per document to guarantee zero double-credit under concurrent clicks!
      for (const id of ids) {
        const dep = await Deposit.findOneAndUpdate(
          {
            _id: new mongoose.Types.ObjectId(id),
            organizationId: new mongoose.Types.ObjectId(organizationId),
            status: { $ne: action },
          },
          {
            $set: {
              status: action,
              verifiedBy: new mongoose.Types.ObjectId(admin.id),
              ...(action === "REJECTED" && rejectionReason
                ? { rejectionReason: rejectionReason.slice(0, 500) }
                : {}),
            },
          },
          { session, new: false } // returns BEFORE-update state!
        );

        if (!dep) continue; // Already in target status or out of org scope

        // Race-condition safeguard: never approve a 2nd MONTHLY deposit for the same member & month.
        // Automatically convert any duplicate MONTHLY deposit into ADVANCE credit on approval!
        let effectiveDep = dep;
        let autoConvertedOnApprove = false;
        if (action === "APPROVED" && dep.depositType === "MONTHLY") {
          const existingApproved = await Deposit.findOne({
            _id: { $ne: dep._id },
            organizationId: dep.organizationId,
            userId: dep.userId,
            depositType: "MONTHLY",
            month: { $regex: new RegExp(`^${escapeRegex(dep.month)}$`, "i") },
            status: "APPROVED",
          })
            .select("_id")
            .session(session || null)
            .lean();

          if (existingApproved) {
            const totalCashProvided = Math.max(
              0,
              (Number(dep.amount) || 0) +
                (Number(dep.fineApplied) || 0) +
                (Number(dep.advancedPayment) || 0) -
                (Number(dep.creditUsed) || 0)
            );
            const note = `[Auto-converted to Advance Credit on approval: Duplicate monthly deposit for ${dep.month}]`;
            const nextRemarks = [dep.remarks || "", note].filter(Boolean).join(" — ").slice(0, 500);
            const convertedDoc = await Deposit.findByIdAndUpdate(
              dep._id,
              {
                $set: {
                  depositType: "ADVANCE",
                  amount: 0,
                  fineApplied: 0,
                  creditUsed: 0,
                  advancedPayment: totalCashProvided,
                  remarks: nextRemarks,
                },
              },
              { session, new: true }
            );
            if (convertedDoc) {
              effectiveDep = convertedDoc;
              autoConvertedOnApprove = true;
            }
          }
        }

        const delta = getDepositAdvanceDelta(effectiveDep);
        if (action === "APPROVED") {
          if (effectiveDep.creditUsed > 0) {
            const updatedUser = await User.findOneAndUpdate(
              { _id: effectiveDep.userId, advanceBalance: { $gte: effectiveDep.creditUsed } },
              { $inc: { advanceBalance: delta } },
              { session, new: true }
            );
            if (!updatedUser) {
              throw new Error(
                "Member has insufficient advance balance to approve this credit-assisted deposit."
              );
            }
          } else if (delta !== 0) {
            await User.findByIdAndUpdate(
              effectiveDep.userId,
              { $inc: { advanceBalance: delta } },
              { session }
            );
          }
        } else if (action === "REJECTED" && dep.status === "APPROVED") {
          if (delta !== 0) {
            await User.findByIdAndUpdate(
              dep.userId,
              { $inc: { advanceBalance: -delta } },
              { session }
            );
          }
        }

        affectedMonths.add(effectiveDep.month);
        emailQueue.push({
          userId: effectiveDep.userId.toString(),
          month: effectiveDep.month,
          baseAmount: Number(effectiveDep.amount || 0),
          fineApplied: Number(effectiveDep.fineApplied || 0),
          advanceAdded: Number(effectiveDep.advancedPayment || 0),
          advanceUsed: Number(effectiveDep.creditUsed || 0),
          autoConverted: autoConvertedOnApprove,
        });

        await Notification.create(
          [
            {
              organizationId: effectiveDep.organizationId,
              senderId: new mongoose.Types.ObjectId(admin.id),
              recipientId: effectiveDep.userId,
              relatedId: effectiveDep._id,
              title:
                action === "APPROVED"
                  ? autoConvertedOnApprove
                    ? "Duplicate Deposit Credited to Advance"
                    : "Deposit Approved"
                  : "Deposit Rejected",
              message:
                action === "APPROVED"
                  ? autoConvertedOnApprove
                    ? `Your duplicate deposit for ${effectiveDep.month} was automatically credited to your Advance Wallet (Rs. ${effectiveDep.advancedPayment}).`
                    : `Your ${effectiveDep.depositType} deposit for ${effectiveDep.month} has been verified and approved.`
                  : `Your deposit for ${effectiveDep.month} was rejected.${
                      rejectionReason ? ` Reason: ${rejectionReason}` : ""
                    }`,
              type: action === "APPROVED" ? "SUCCESS" : "WARNING",
              isRead: false,
            },
          ],
          { session }
        );
      }
    });

    for (const m of affectedMonths) {
      await reconcileFromMonth(organizationId, m).catch(console.error);
    }

    // Non-blocking SMTP receipts / rejection notices for all processed deposits
    if (emailQueue.length > 0) {
      Promise.all(
        emailQueue.map(async (item) => {
          const u = (await User.findById(item.userId)
            .select("name accountNumber advanceBalance")
            .lean()) as { name: string; accountNumber?: string; advanceBalance?: number } | null;
          if (!u) return;

          if (action === "APPROVED") {
            await sendEmailToMember({
              organizationId,
              userId: item.userId,
              category: "DEPOSIT",
              settingGate: "depositNotifications",
              allowFamilyCc: true,
              build: ({ ctx, minorBanner }) =>
                buildDepositReceiptEmail({
                  orgName: ctx.orgName,
                  templateConfig: ctx.templateConfig,
                  memberName: u.name,
                  accountNumber: u.accountNumber || "",
                  month: item.month,
                  baseAmount: item.baseAmount,
                  fineApplied: item.fineApplied,
                  advanceAdded: item.advanceAdded,
                  advanceUsed: item.advanceUsed,
                  totalCashPaid: item.baseAmount + item.fineApplied + item.advanceAdded,
                  newAdvanceBalance: Number(u.advanceBalance || 0),
                  minorBanner,
                }),
            });
          } else {
            await sendEmailToMember({
              organizationId,
              userId: item.userId,
              category: "DEPOSIT",
              settingGate: "depositNotifications",
              allowFamilyCc: true,
              build: ({ ctx, recipientName, minorBanner }) => {
                const rendered = renderDynamicEmail({
                  orgName: ctx.orgName,
                  templateConfig: ctx.templateConfig,
                  recipientName,
                  minorBanner,
                  badgeText: "Deposit Rejected",
                  badgeTone: "rose",
                  headline: `Deposit Rejected — ${item.month}`,
                  introText: `Your deposit submission for ${item.month} could not be approved.${
                    rejectionReason ? ` Reason: ${rejectionReason}` : ""
                  } Please review and re-upload your payment receipt if needed.`,
                  ctaLabel: "Open Deposits Portal",
                  ctaUrl: `${getPortalBaseUrl()}/dashboard?tab=deposit`,
                });
                return {
                  subject: `Deposit Rejected — ${item.month} (${ctx.orgName})`,
                  ...rendered,
                };
              },
            });
          }
        })
      ).catch(() => {});
    }

    revalidatePath("/dashboard/deposits");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getAdminDepositStats(organizationId: string, targetMonth?: string) {
  try {
    const actor = await requireSession();
    if (actor.role !== "DEVELOPER" && actor.organizationId !== organizationId) {
      return { success: false, error: "Forbidden: Cross-organization access denied." };
    }

    await connectDB();
    const targetIdObj = new mongoose.Types.ObjectId(organizationId);
    const org = await Organization.findById(targetIdObj).select("financials config").lean();
    if (!org) return { success: false, error: "Organization not found." };

    const financials = org.financials || {
      initialMonthlyCollection: 0,
      initialDelayedFine: 0,
      initialServiceCharge: 0,
      initialBankInterest: 0,
      initialLoanInterest: 0,
      initialNav: 0,
      initialMiscellaneous: 0,
      initialAdvancedPayment: 0,
      initialBankCharges: 0,
      initialExpenditure: 0,
      initialOpeningBalance: 0,
      initialOpeningMonth: "",
      initialOpeningYear: 0,
    };

    const isAllTime = !targetMonth || targetMonth === "all";
    const parsedTarget = !isAllTime ? parseNepaliMonth(targetMonth) : null;
    const normalizedMonth = parsedTarget?.valid ? parsedTarget.normalized : targetMonth || "";

    const baselineMonthStr =
      financials.initialOpeningMonth && financials.initialOpeningYear
        ? `${financials.initialOpeningMonth} ${financials.initialOpeningYear}`
        : "";

    let startAd: Date | null = null;
    let endAd: Date | null = null;
    let prevEndAd: Date | null = null;

    if (!isAllTime && parsedTarget?.valid) {
      startAd = getNepaliMonthStartAd(parsedTarget.year, parsedTarget.month);
      endAd = getNepaliMonthEndAd(parsedTarget.year, parsedTarget.month);
      const prevStr = getPreviousNepaliMonth(normalizedMonth);
      const prevParsed = parseNepaliMonth(prevStr);
      if (prevParsed.valid) {
        prevEndAd = getNepaliMonthEndAd(prevParsed.year, prevParsed.month);
      }
    }

    // Build month sets for `upto` and `prev`
    const allLedgers = await BankLedger.find({ organizationId: targetIdObj })
      .select("month bankInterest bankCharges totalExpenditure totalLoanDisbursed")
      .lean();

    const compareMonth = (m: string, ref: string) => {
      const p1 = parseNepaliMonth(m);
      const p2 = parseNepaliMonth(ref);
      if (!p1.valid || !p2.valid) return 0;
      return p1.year !== p2.year ? p1.year - p2.year : p1.month - p2.month;
    };

    const depositGroupStage = {
      _id: null,
      totalApprovedAmount: {
        $sum: {
          $cond: [
            { $in: ["$depositType", ["MONTHLY", null]] },
            { $ifNull: ["$amount", 0] },
            0,
          ],
        },
      },
      totalDelayedFinePaid: { $sum: { $ifNull: ["$fineApplied", 0] } },
      totalServiceChargePaid: {
        $sum: {
          $cond: [{ $eq: ["$depositType", "SERVICE_CHARGE"] }, { $ifNull: ["$amount", 0] }, 0],
        },
      },
      totalLoanInterestPaid: {
        $sum: {
          $cond: [{ $eq: ["$depositType", "LOAN_INTEREST"] }, { $ifNull: ["$amount", 0] }, 0],
        },
      },
      // FIXED: Project totalAdvancedPayment and totalCreditUsed separately (never double-net!)
      totalAdvancedPayment: { $sum: { $ifNull: ["$advancedPayment", 0] } },
      totalCreditUsed: { $sum: { $ifNull: ["$creditUsed", 0] } },
      totalLegacyNav: {
        $sum: { $cond: [{ $eq: ["$depositType", "NAV"] }, { $ifNull: ["$amount", 0] }, 0] },
      },
      totalLegacyMisc: {
        $sum: {
          $cond: [{ $eq: ["$depositType", "MISCELLANEOUS"] }, { $ifNull: ["$amount", 0] }, 0],
        },
      },
    };

    const currentDepositMatch: Record<string, unknown> = {
      organizationId: targetIdObj,
      status: "APPROVED",
    };
    const currentInstMatch: Record<string, unknown> = { organizationId: targetIdObj };
    const currentLoanPaymentMatch: Record<string, unknown> = {
      "payments.verified": true,
    };

    if (!isAllTime && startAd && endAd) {
      currentDepositMatch.month = { $regex: new RegExp(`^${escapeRegex(normalizedMonth)}$`, "i") };
      currentInstMatch.month = { $regex: new RegExp(`^${escapeRegex(normalizedMonth)}$`, "i") };
      currentLoanPaymentMatch["payments.date"] = { $gte: startAd, $lte: endAd };
    }

    const loanGroupStage = {
      _id: null,
      interest: {
        $sum: { $cond: [{ $eq: ["$payments.type", "INTEREST"] }, "$payments.amount", 0] },
      },
      penalty: {
        $sum: { $cond: [{ $eq: ["$payments.type", "PENALTY"] }, "$payments.amount", 0] },
      },
      service: {
        $sum: { $cond: [{ $eq: ["$payments.type", "SERVICE_CHARGE"] }, "$payments.amount", 0] },
      },
      renewal: {
        $sum: { $cond: [{ $eq: ["$payments.type", "RENEWAL"] }, "$payments.amount", 0] },
      },
      principal: {
        $sum: { $cond: [{ $eq: ["$payments.type", "PRINCIPAL"] }, "$payments.amount", 0] },
      },
      advance: {
        $sum: { $cond: [{ $eq: ["$payments.type", "ADVANCE"] }, "$payments.amount", 0] },
      },
    };

    // Fetch distinct deposit/aggregation months for accurate BS <= filtering
    const [
      currentDepAgg,
      currentInstAgg,
      currentLoanAgg,
      allApprovedDepsByMonth,
      allInstByMonth,
      uptoLoanAggRows,
      prevLoanAggRows,
      depAdvanceLogs,
      usageLogs,
      loanAdvanceLogs,
      hasBaselineLedgerDoc,
    ] = await Promise.all([
      Deposit.aggregate([{ $match: currentDepositMatch }, { $group: depositGroupStage }]),
      Aggregation.aggregate([
        { $match: currentInstMatch },
        {
          $group: {
            _id: null,
            totalNav: { $sum: { $cond: [{ $eq: ["$type", "NAV"] }, "$amount", 0] } },
            totalMisc: { $sum: { $cond: [{ $eq: ["$type", "MISCELLANEOUS"] }, "$amount", 0] } },
          },
        },
      ]),
      // FIXED: Filter out DELETED/REJECTED loans AND unverified payments!
      Loan.aggregate([
        { $match: { organizationId: targetIdObj, status: { $nin: ["DELETED", "REJECTED"] } } },
        { $unwind: "$payments" },
        { $match: currentLoanPaymentMatch },
        { $group: loanGroupStage },
      ]),
      Deposit.aggregate([
        { $match: { organizationId: targetIdObj, status: "APPROVED" } },
        {
          $group: {
            _id: "$month",
            totalApprovedAmount: depositGroupStage.totalApprovedAmount,
            totalDelayedFinePaid: depositGroupStage.totalDelayedFinePaid,
            totalServiceChargePaid: depositGroupStage.totalServiceChargePaid,
            totalLoanInterestPaid: depositGroupStage.totalLoanInterestPaid,
            totalAdvancedPayment: depositGroupStage.totalAdvancedPayment,
            totalCreditUsed: depositGroupStage.totalCreditUsed,
            totalLegacyNav: depositGroupStage.totalLegacyNav,
            totalLegacyMisc: depositGroupStage.totalLegacyMisc,
          },
        },
      ]),
      Aggregation.aggregate([
        { $match: { organizationId: targetIdObj } },
        {
          $group: {
            _id: "$month",
            totalNav: { $sum: { $cond: [{ $eq: ["$type", "NAV"] }, "$amount", 0] } },
            totalMisc: { $sum: { $cond: [{ $eq: ["$type", "MISCELLANEOUS"] }, "$amount", 0] } },
          },
        },
      ]),
      Loan.aggregate([
        { $match: { organizationId: targetIdObj, status: { $nin: ["DELETED", "REJECTED"] } } },
        { $unwind: "$payments" },
        {
          $match: {
            "payments.verified": true,
            ...(endAd ? { "payments.date": { $lte: endAd } } : {}),
          },
        },
        { $group: loanGroupStage },
      ]),
      prevEndAd
        ? Loan.aggregate([
            { $match: { organizationId: targetIdObj, status: { $nin: ["DELETED", "REJECTED"] } } },
            { $unwind: "$payments" },
            { $match: { "payments.verified": true, "payments.date": { $lte: prevEndAd } } },
            { $group: loanGroupStage },
          ])
        : Promise.resolve([]),
      // FIXED: status: "APPROVED" filter on advance inflow and usage logs!
      Deposit.find({
        ...currentDepositMatch,
        advancedPayment: { $ne: 0 },
      })
        .select("userId depositDate advancedPayment depositType remarks")
        .populate("userId", "name accountNumber profileImage")
        .sort({ depositDate: -1 })
        .limit(100)
        .lean(),
      Deposit.find({
        ...currentDepositMatch,
        creditUsed: { $gt: 0 },
      })
        .select("userId depositDate creditUsed month remarks")
        .populate("userId", "name accountNumber profileImage")
        .sort({ depositDate: -1 })
        .limit(100)
        .lean(),
      Loan.find({
        organizationId: targetIdObj,
        status: { $nin: ["DELETED", "REJECTED"] },
        "payments.type": "ADVANCE",
        "payments.verified": true,
      })
        .select("userId payments")
        .populate("userId", "name accountNumber profileImage")
        .lean(),
      baselineMonthStr
        ? BankLedger.exists({ organizationId: targetIdObj, month: baselineMonthStr })
        : Promise.resolve(null),
    ]);

    const sumBuckets = (rows: Array<Record<string, unknown>>, predicate: (m: string) => boolean) => {
      const acc = {
        totalApprovedAmount: 0,
        totalDelayedFinePaid: 0,
        totalServiceChargePaid: 0,
        totalLoanInterestPaid: 0,
        totalAdvancedPayment: 0,
        totalCreditUsed: 0,
        totalLegacyNav: 0,
        totalLegacyMisc: 0,
      };
      for (const r of rows) {
        const m = String(r._id || "");
        if (!predicate(m)) continue;
        acc.totalApprovedAmount += Number(r.totalApprovedAmount) || 0;
        acc.totalDelayedFinePaid += Number(r.totalDelayedFinePaid) || 0;
        acc.totalServiceChargePaid += Number(r.totalServiceChargePaid) || 0;
        acc.totalLoanInterestPaid += Number(r.totalLoanInterestPaid) || 0;
        acc.totalAdvancedPayment += Number(r.totalAdvancedPayment) || 0;
        acc.totalCreditUsed += Number(r.totalCreditUsed) || 0;
        acc.totalLegacyNav += Number(r.totalLegacyNav) || 0;
        acc.totalLegacyMisc += Number(r.totalLegacyMisc) || 0;
      }
      return acc;
    };

    const sumInst = (rows: Array<Record<string, unknown>>, predicate: (m: string) => boolean) => {
      let totalNav = 0;
      let totalMisc = 0;
      for (const r of rows) {
        if (!predicate(String(r._id || ""))) continue;
        totalNav += Number(r.totalNav) || 0;
        totalMisc += Number(r.totalMisc) || 0;
      }
      return { totalNav, totalMisc };
    };

    const sumBank = (predicate: (m: string) => boolean) => {
      let totalBankInterest = 0;
      let totalBankCharges = 0;
      let totalExpenditure = 0;
      let totalLoanDisbursed = 0;
      for (const l of allLedgers) {
        if (!predicate(l.month)) continue;
        totalBankInterest += l.bankInterest || 0;
        totalBankCharges += l.bankCharges || 0;
        totalExpenditure += l.totalExpenditure || 0;
        totalLoanDisbursed += l.totalLoanDisbursed || 0;
      }
      return { totalBankInterest, totalBankCharges, totalExpenditure, totalLoanDisbursed };
    };

    const isUpto = (m: string) => (isAllTime ? true : compareMonth(m, normalizedMonth) <= 0);
    const isPrev = (m: string) => (isAllTime ? false : compareMonth(m, normalizedMonth) < 0);
    const isCurrent = (m: string) => (isAllTime ? true : compareMonth(m, normalizedMonth) === 0);

    const baseAgg = currentDepAgg[0] || {};
    const instAgg = currentInstAgg[0] || { totalNav: 0, totalMisc: 0 };
    const loanAgg = currentLoanAgg[0] || {};
    const bankAgg = sumBank(isCurrent);

    const uptoBaseAgg = sumBuckets(allApprovedDepsByMonth, isUpto);
    const uptoInstAgg = sumInst(allInstByMonth, isUpto);
    const uptoLoanAgg = uptoLoanAggRows[0] || {};
    const uptoBankAgg = sumBank(isUpto);

    const prevBaseAgg = sumBuckets(allApprovedDepsByMonth, isPrev);
    const prevInstAgg = sumInst(allInstByMonth, isPrev);
    const prevLoanAgg = prevLoanAggRows[0] || {};
    const prevBankAgg = sumBank(isPrev); // FIXED: now includes totalExpenditure & totalBankCharges!

    const hasBaselineLedger = Boolean(hasBaselineLedgerDoc);
    const mergeVault = isAllTime;
    const initialBankCharges = Number(financials.initialBankCharges) || 0;
    const initialExpenditure = Number(financials.initialExpenditure) || 0;
    const shouldAddInitialsToCurrent =
      !hasBaselineLedger && (isAllTime || normalizedMonth === baselineMonthStr);

    const buildCumulative = (
      b: typeof uptoBaseAgg,
      inst: { totalNav: number; totalMisc: number },
      ln: Record<string, number>,
      bk: ReturnType<typeof sumBank>,
      includeInitialExpenses: boolean
    ) => {
      const totalApprovedAmount = b.totalApprovedAmount + (financials.initialMonthlyCollection || 0);
      const depositFinePaid = b.totalDelayedFinePaid;
      const loanPenaltyPaid = ln.penalty || 0;
      const totalDelayedFinePaid =
        depositFinePaid + loanPenaltyPaid + (financials.initialDelayedFine || 0);
      const totalServiceChargePaid =
        b.totalServiceChargePaid +
        (ln.service || 0) +
        (ln.renewal || 0) +
        (financials.initialServiceCharge || 0);
      const totalLoanInterestPaid =
        b.totalLoanInterestPaid + (ln.interest || 0) + (financials.initialLoanInterest || 0);
      const totalAdvancedPayment =
        b.totalAdvancedPayment + (ln.advance || 0) + (financials.initialAdvancedPayment || 0);
      const totalCreditUsed = b.totalCreditUsed;
      const bankInterest = bk.totalBankInterest + (financials.initialBankInterest || 0);
      const navCollection = b.totalLegacyNav + inst.totalNav + (financials.initialNav || 0);
      const miscellaneous = b.totalLegacyMisc + inst.totalMisc + (financials.initialMiscellaneous || 0);
      const grandTotalCollection =
        totalApprovedAmount +
        totalDelayedFinePaid +
        totalServiceChargePaid +
        totalLoanInterestPaid +
        bankInterest +
        navCollection +
        miscellaneous +
        totalAdvancedPayment -
        totalCreditUsed;

      return {
        totalApprovedAmount,
        depositFinePaid,
        loanPenaltyPaid,
        totalDelayedFinePaid,
        totalServiceChargePaid,
        totalLoanInterestPaid,
        totalAdvancedPayment,
        totalCreditUsed,
        bankInterest,
        navCollection,
        miscellaneous,
        totalLoanRepaid: ln.principal || 0,
        grandTotalCollection,
        totalExpenditure: bk.totalExpenditure + (includeInitialExpenses ? initialExpenditure : 0),
        bankCharges: bk.totalBankCharges + (includeInitialExpenses ? initialBankCharges : 0),
      };
    };

    const currentTotals = {
      totalApprovedAmount:
        (baseAgg.totalApprovedAmount || 0) +
        (mergeVault ? financials.initialMonthlyCollection || 0 : 0),
      depositFinePaid: baseAgg.totalDelayedFinePaid || 0,
      loanPenaltyPaid: loanAgg.penalty || 0,
      totalDelayedFinePaid:
        (baseAgg.totalDelayedFinePaid || 0) +
        (loanAgg.penalty || 0) +
        (mergeVault ? financials.initialDelayedFine || 0 : 0),
      totalServiceChargePaid:
        (baseAgg.totalServiceChargePaid || 0) +
        (loanAgg.service || 0) +
        (loanAgg.renewal || 0) +
        (mergeVault ? financials.initialServiceCharge || 0 : 0),
      totalLoanInterestPaid:
        (baseAgg.totalLoanInterestPaid || 0) +
        (loanAgg.interest || 0) +
        (mergeVault ? financials.initialLoanInterest || 0 : 0),
      totalAdvancedPayment:
        (baseAgg.totalAdvancedPayment || 0) +
        (loanAgg.advance || 0) +
        (mergeVault ? financials.initialAdvancedPayment || 0 : 0),
      totalCreditUsed: baseAgg.totalCreditUsed || 0,
      bankInterest:
        bankAgg.totalBankInterest + (mergeVault ? financials.initialBankInterest || 0 : 0),
      navCollection:
        (baseAgg.totalLegacyNav || 0) +
        (instAgg.totalNav || 0) +
        (mergeVault ? financials.initialNav || 0 : 0),
      miscellaneous:
        (baseAgg.totalLegacyMisc || 0) +
        (instAgg.totalMisc || 0) +
        (mergeVault ? financials.initialMiscellaneous || 0 : 0),
      totalExpenditure:
        bankAgg.totalExpenditure + (shouldAddInitialsToCurrent ? initialExpenditure : 0),
      bankCharges: bankAgg.totalBankCharges + (shouldAddInitialsToCurrent ? initialBankCharges : 0),
      totalLoanDisbursed: bankAgg.totalLoanDisbursed,
      totalLoanRepaid: loanAgg.principal || 0,
    };

    const grandTotalCollection =
      currentTotals.totalApprovedAmount +
      currentTotals.totalDelayedFinePaid +
      currentTotals.totalServiceChargePaid +
      currentTotals.totalLoanInterestPaid +
      currentTotals.bankInterest +
      currentTotals.navCollection +
      currentTotals.miscellaneous +
      currentTotals.totalAdvancedPayment -
      currentTotals.totalCreditUsed;

    const advanceInflowLogs: Array<Record<string, unknown>> = [];
    for (const d of depAdvanceLogs) {
      const u = d.userId as unknown as { name?: string; accountNumber?: string; profileImage?: string } | null;
      const isManualAgg = d.remarks?.startsWith("[AGGREGATION CREDIT]");
      advanceInflowLogs.push({
        memberName: u?.name || "Unknown",
        accountNo: u?.accountNumber || "N/A",
        profileImage: u?.profileImage,
        date: d.depositDate,
        amount: d.advancedPayment,
        source: isManualAgg
          ? "Manual Aggregation"
          : d.depositType === "ADVANCE"
            ? "Direct Advance"
            : "Deposit Overpayment",
        remarks: isManualAgg ? d.remarks?.replace("[AGGREGATION CREDIT] ", "") : d.remarks,
      });
    }

    for (const l of loanAdvanceLogs) {
      const u = l.userId as unknown as { name?: string; accountNumber?: string; profileImage?: string } | null;
      for (const p of l.payments || []) {
        if (!p.verified || p.type !== "ADVANCE") continue;
        const pTime = new Date(p.date).getTime();
        if (!isAllTime && startAd && endAd && (pTime < startAd.getTime() || pTime > endAd.getTime())) {
          continue;
        }
        advanceInflowLogs.push({
          memberName: u?.name || "Unknown",
          accountNo: u?.accountNumber || "N/A",
          profileImage: u?.profileImage,
          date: p.date,
          amount: p.amount,
          source: "Loan Settlement",
          remarks: "Advance during loan payment",
        });
      }
    }

    const formattedUsageLogs = usageLogs.map((u) => {
      const member = u.userId as unknown as { name?: string; accountNumber?: string; profileImage?: string } | null;
      return {
        memberName: member?.name || "Unknown",
        accountNo: member?.accountNumber || "N/A",
        profileImage: member?.profileImage,
        date: u.depositDate,
        amount: u.creditUsed,
        month: u.month,
        remarks: u.remarks,
      };
    });

    // Historical outstanding advance balances up to target month
    const historicalEndRef = endAd || new Date();
    const [histDepBalances, histLoanBalances] = await Promise.all([
      Deposit.aggregate([
        {
          $match: {
            organizationId: targetIdObj,
            depositDate: { $lte: historicalEndRef },
            status: "APPROVED",
          },
        },
        {
          $group: {
            _id: "$userId",
            inflow: { $sum: "$advancedPayment" },
            usage: { $sum: "$creditUsed" },
          },
        },
      ]),
      Loan.aggregate([
        { $match: { organizationId: targetIdObj, status: { $nin: ["DELETED", "REJECTED"] } } },
        { $unwind: "$payments" },
        {
          $match: {
            "payments.verified": true,
            "payments.date": { $lte: historicalEndRef },
            "payments.type": "ADVANCE",
          },
        },
        { $group: { _id: "$userId", inflow: { $sum: "$payments.amount" } } },
      ]),
    ]);

    const balanceMap = new Map<string, { inflow: number; usage: number }>();
    for (const r of histDepBalances) {
      if (!r._id) continue;
      balanceMap.set(r._id.toString(), { inflow: r.inflow || 0, usage: r.usage || 0 });
    }
    for (const r of histLoanBalances) {
      if (!r._id) continue;
      const cur = balanceMap.get(r._id.toString()) || { inflow: 0, usage: 0 };
      cur.inflow += r.inflow || 0;
      balanceMap.set(r._id.toString(), cur);
    }

    const positiveIds = Array.from(balanceMap.entries())
      .filter(([, v]) => v.inflow - v.usage > 0)
      .map(([id]) => new mongoose.Types.ObjectId(id));

    const positiveUsers =
      positiveIds.length > 0
        ? await User.find({ _id: { $in: positiveIds } })
            .select("name accountNumber profileImage")
            .lean()
        : [];
    const userLookup = new Map(positiveUsers.map((u) => [u._id.toString(), u]));

    const outstandingBalances = positiveIds
      .map((oid) => {
        const id = oid.toString();
        const u = userLookup.get(id);
        const bal = balanceMap.get(id)!;
        return {
          userId: id,
          name: u?.name || "Unknown",
          accountNumber: u?.accountNumber || "N/A",
          profileImage: u?.profileImage,
          balance: bal.inflow - bal.usage,
        };
      })
      .sort((a, b) => b.balance - a.balance);

    return {
      success: true,
      data: JSON.parse(
        JSON.stringify({
          ...currentTotals,
          grandTotalCollection,
          upto: buildCumulative(uptoBaseAgg, uptoInstAgg, uptoLoanAgg, uptoBankAgg, !hasBaselineLedger),
          prev: buildCumulative(
            prevBaseAgg,
            prevInstAgg,
            prevLoanAgg,
            prevBankAgg,
            !hasBaselineLedger && normalizedMonth !== baselineMonthStr
          ),
          advanceInflowLogs,
          usageLogs: formattedUsageLogs,
          outstandingBalances,
          financials,
        })
      ),
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function updateOrganizationFinancials(
  organizationId: string,
  financials: Record<string, unknown>
) {
  try {
    const { user: admin, organizationId: scopedOrgId } = await requireOrgAdmin(organizationId, {
      allowSecondary: false,
      allowDeveloper: false,
    });
    await connectDB();

    const org = await Organization.findById(scopedOrgId);
    if (!org) return { success: false, error: "Organization not found." };
    if (org.financials?.isFrameworkLocked) {
      return { success: false, error: "Financial baseline framework is locked." };
    }

    const previousValues = org.financials ? { ...org.financials } : {};
    const toNonNeg = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    };

    org.financials = {
      initialMonthlyCollection: toNonNeg(financials.initialMonthlyCollection),
      initialDelayedFine: toNonNeg(financials.initialDelayedFine),
      initialServiceCharge: toNonNeg(financials.initialServiceCharge),
      initialBankInterest: toNonNeg(financials.initialBankInterest),
      initialLoanInterest: toNonNeg(financials.initialLoanInterest),
      initialNav: toNonNeg(financials.initialNav),
      initialMiscellaneous: toNonNeg(financials.initialMiscellaneous),
      initialAdvancedPayment: toNonNeg(financials.initialAdvancedPayment),
      initialBankCharges: toNonNeg(financials.initialBankCharges),
      initialExpenditure: toNonNeg(financials.initialExpenditure),
      initialOpeningBalance: Number.isFinite(Number(financials.initialOpeningBalance))
        ? Number(financials.initialOpeningBalance)
        : 0,
      initialOpeningMonth: String(financials.initialOpeningMonth || "").trim(),
      initialOpeningYear: toNonNeg(financials.initialOpeningYear),
      isFrameworkLocked: Boolean(financials.isFrameworkLocked),
    };
    org.markModified("financials");
    await org.save();

    await AdminAudit.create({
      adminId: admin.id,
      organizationId: scopedOrgId,
      action: "UPDATE_ORGANIZATION_FINANCIALS",
      previousValues,
      newValues: org.financials,
      status: "SUCCESS",
    });

    if (org.financials.initialOpeningMonth && org.financials.initialOpeningYear) {
      await reconcileFromMonth(
        scopedOrgId,
        `${org.financials.initialOpeningMonth} ${org.financials.initialOpeningYear}`,
        { fullFromBaseline: true }
      ).catch(console.error);
    }

    revalidatePath("/dashboard/external-funds");
    revalidatePath("/dashboard/bank-ledger");
    return { success: true, data: JSON.parse(JSON.stringify(org.financials)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function deleteDeposits(ids: string[]) {
  try {
    if (!Array.isArray(ids) || ids.length === 0) {
      return { success: false, error: "No deposits specified." };
    }
    await connectDB();
    const first = await Deposit.findById(ids[0]).select("organizationId").lean();
    if (!first) return { success: false, error: "Deposit not found." };

    const { user: admin, organizationId } = await requireOrgAdmin(
      first.organizationId.toString(),
      { allowSecondary: false, allowDeveloper: false }
    );

    const affectedMonths = new Set<string>();

    await withTransaction(async (session) => {
      const deps = await Deposit.find({
        _id: { $in: ids },
        organizationId: new mongoose.Types.ObjectId(organizationId),
      }).session(session || null);

      for (const dep of deps) {
        if (dep.status === "APPROVED") {
          const delta = getDepositAdvanceDelta(dep);
          if (delta !== 0) {
            await User.findByIdAndUpdate(
              dep.userId,
              { $inc: { advanceBalance: -delta } },
              { session }
            );
          }
          affectedMonths.add(dep.month);
        }
        await Deposit.findByIdAndDelete(dep._id, { session });
        await Notification.deleteMany({ relatedId: dep._id }, { session });
      }

      await AdminAudit.create(
        [
          {
            adminId: admin.id,
            organizationId,
            action: "DELETE_DEPOSITS",
            previousValues: deps.map((d) => ({
              _id: d._id,
              userId: d.userId,
              amount: d.amount,
              month: d.month,
              status: d.status,
            })),
            status: "SUCCESS",
          },
        ],
        { session }
      );
    });

    for (const m of affectedMonths) {
      await reconcileFromMonth(organizationId, m).catch(console.error);
    }

    revalidatePath("/dashboard/deposits");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function deleteDeposit(depositId: string, orgId: string) {
  try {
    await requireOrgAdmin(orgId, { allowSecondary: false, allowDeveloper: false });
    return await deleteDeposits([depositId]);
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getPendingDepositCount(organizationId: string) {
  try {
    const actor = await requireSession();
    if (actor.role !== "DEVELOPER" && actor.organizationId !== organizationId) {
      return { success: false, count: 0 };
    }
    await connectDB();
    const count = await Deposit.countDocuments({
      organizationId: new mongoose.Types.ObjectId(organizationId),
      status: "PENDING",
    });
    return { success: true, count };
  } catch {
    return { success: false, count: 0 };
  }
}

export async function cancelPendingDeposit(depositId: string) {
  try {
    await connectDB();
    const existing = await Deposit.findById(depositId)
      .select("userId status")
      .lean();
    if (!existing) return { success: false, error: "Deposit not found." };

    await requireMemberAccess(existing.userId.toString(), {
      allowFamilySwitch: true,
      verifyActive: true,
    });

    // Atomic status check eliminates TOCTOU race with Admin approval!
    const deleted = await Deposit.findOneAndDelete({
      _id: new mongoose.Types.ObjectId(depositId),
      status: "PENDING",
    });

    if (!deleted) {
      return {
        success: false,
        error: "Only pending deposits can be cancelled (this deposit may already be processed).",
      };
    }

    await Notification.deleteMany({ relatedId: deleted._id });
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/deposits");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

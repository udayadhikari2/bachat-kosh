"use server";

import mongoose from "mongoose";
import connectDB from "@/lib/db";
import { withTransaction } from "@/lib/db/transactions";
import User from "@/lib/models/User";
import Deposit from "@/lib/models/Deposit";
import Loan from "@/lib/models/Loan";
import Notification from "@/lib/models/Notification";
import AdminAudit from "@/lib/models/AdminAudit";
import {
  requireMemberAccess,
  requireOrgAdmin,
  requireSession,
  actionErrorResponse,
} from "@/lib/auth/guards";
import { getAdminDepositStats } from "@/lib/actions/deposit";
import { getFinancialHealth } from "@/lib/actions/loan";
import { getBankLedgerFast, reconcileFromMonth } from "@/lib/services/ledger-service";
import { getCurrentNepaliDate, parseNepaliMonth } from "@/lib/domain/nepali-date";
import { getDepositAdvanceDelta } from "@/lib/domain/deposit-math";
import { calculateOrgValuationAndNav } from "@/lib/domain/ledger-math";

const SAFE_FAMILY_PROJECTION =
  "name nickname accountNumber profileImage isMinor advanceBalance email phoneNumber allowFamilySwitch";

export async function getMemberActivity(userId: string) {
  try {
    await requireMemberAccess(userId);
    await connectDB();

    const userObjId = new mongoose.Types.ObjectId(userId);

    // Fetch in parallel; NEVER select Deposit.proof Base64 strings in bulk timeline lists!
    const [user, deposits, loans, notifications, guardedMinors] = await Promise.all([
      User.findById(userObjId)
        .populate("familyMembers.memberId", SAFE_FAMILY_PROJECTION)
        .lean(),
      Deposit.find({ userId: userObjId })
        .select(
          "_id depositType amount advancedPayment creditUsed fineApplied month depositDate status remarks rejectionReason createdAt proof"
        )
        .sort({ createdAt: -1 })
        .limit(200)
        .lean(),
      Loan.find({ userId: userObjId, status: { $ne: "DELETED" } })
        .populate("approvedByIds", "name committeeRole")
        .populate("verifiedById", "name")
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      Notification.find({ recipientId: userObjId })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean(),
      User.find({ guardianId: userObjId, isActive: true })
        .select(SAFE_FAMILY_PROJECTION)
        .lean(),
    ]);

    if (!user) return { success: false, error: "Member not found" };

    // Merge guarded minors into familyMembers if not already linked
    const existingFamIds = new Set(
      (user.familyMembers || [])
        .map((f) => {
          const m = f.memberId as unknown as { _id?: { toString(): string } } | null;
          return m?._id?.toString();
        })
        .filter(Boolean)
    );
    const enrichedUser = {
      ...user,
      familyMembers: [
        ...(user.familyMembers || []).filter((f) => Boolean(f.memberId)),
        ...guardedMinors
          .filter((m) => !existingFamIds.has(m._id.toString()))
          .map((m) => ({ memberId: m, relationship: "Minor (Guardian)" })),
      ],
    };

    const timeline: Array<Record<string, unknown>> = [];

    for (const dep of deposits) {
      // Only send short URLs directly; lazy-load large inline Base64 via /api/v1/deposits/[id]/proof
      const isInlineBase64 = typeof dep.proof === "string" && dep.proof.startsWith("data:");
      timeline.push({
        id: dep._id.toString(),
        date: dep.depositDate || dep.createdAt,
        type: "DEPOSIT",
        title: `${dep.depositType.replace("_", " ")} Deposit`,
        amount: dep.amount,
        status: dep.status,
        month: dep.month,
        details: dep.remarks,
        rejectionReason: dep.rejectionReason,
        advancedPayment: dep.advancedPayment,
        creditUsed: dep.creditUsed,
        fineApplied: dep.fineApplied,
        hasProof: Boolean(dep.proof),
        proof: isInlineBase64 ? "" : dep.proof || "",
        depositType: dep.depositType,
      });
    }

    for (const loan of loans) {
      timeline.push({
        id: loan._id.toString(),
        date: loan.createdAt,
        type: "LOAN_REQUEST",
        title: "Loan Requested",
        amount: loan.principalAmount,
        status: loan.status,
        details: loan.reason,
      });

      if (loan.payments) {
        loan.payments.forEach((pmt, idx) => {
          const isBase64 = typeof pmt.proof === "string" && pmt.proof.startsWith("data:");
          timeline.push({
            id: pmt._id ? pmt._id.toString() : `${loan._id}-pmt-${idx}`,
            date: pmt.date,
            type: "LOAN_PAYMENT",
            title: `Loan Repayment (${pmt.type})`,
            amount: pmt.amount,
            status: pmt.verified ? "APPROVED" : "PENDING",
            details: isBase64 ? "" : pmt.proof,
            loanId: loan._id.toString(),
          });
        });
      }

      if (loan.renewalHistory) {
        loan.renewalHistory.forEach((ren, idx) => {
          timeline.push({
            id: ren._id ? ren._id.toString() : `${loan._id}-ren-${idx}`,
            date: ren.date,
            type: "LOAN_RENEWAL",
            title: "Loan Renewed",
            amount: ren.renewalAmount,
            status: "APPROVED",
            details: `Extended by ${ren.extensionDays} days`,
            loanId: loan._id.toString(),
          });
        });
      }
    }

    for (const notif of notifications) {
      timeline.push({
        id: notif._id.toString(),
        date: notif.createdAt,
        type: "NOTIFICATION",
        title: notif.title,
        amount: 0,
        status: "INFO",
        details: notif.message,
      });
    }

    timeline.sort(
      (a, b) => new Date(String(b.date)).getTime() - new Date(String(a.date)).getTime()
    );

    let orgStats = null;
    if (user.organizationId) {
      try {
        const orgIdStr = user.organizationId.toString();
        const currentNepali = getCurrentNepaliDate();
        const currentMonthStr = `${currentNepali.monthName} ${currentNepali.year}`;
        const statsRes = await getOrganizationFinancialStats(orgIdStr, currentMonthStr);
        if (statsRes.success && statsRes.data) {
          orgStats = {
            totalCollection: statsRes.data.totalCollection,
            closingBalance: statsRes.data.closingBalance,
            perMemberNetAssets: statsRes.data.perMemberNetAssets,
          };
        }
      } catch (err) {
        console.error("[MEMBER_ORG_STATS_WARN]:", err);
      }
    }

    const totalMonthlySavings = deposits
      .filter((d) => d.status === "APPROVED" && d.depositType === "MONTHLY")
      .reduce((sum, d) => sum + (d.amount || 0), 0);

    const totalDepositsAll = deposits
      .filter((d) => d.status === "APPROVED")
      .reduce((sum, d) => sum + (d.amount || 0), 0);

    return {
      success: true,
      data: JSON.parse(
        JSON.stringify({
          user: enrichedUser,
          stats: {
            totalDeposits: totalMonthlySavings || totalDepositsAll,
            totalDepositsAll,
            activeLoans: loans.filter((l) => l.status === "ACTIVE" || l.status === "OVERDUE")
              .length,
            totalLoanPaid: loans.reduce((sum, l) => sum + (l.principalPaid || 0), 0),
            currentAdvanceBalance: user.advanceBalance || 0,
          },
          timeline,
          loans,
          orgStats,
        })
      ),
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * Primary ADMIN only. Safely reverses ONLY APPROVED deposit advance deltas and
 * deletes notification events inside a transaction; refuses unsafe raw loan payment
 * stripping so Loan counters & BankLedger are never silently corrupted.
 */
export async function deleteTimelineEvents(
  userId: string,
  events: { id: string; type: string; loanId?: string }[]
) {
  try {
    await connectDB();
    const targetUser = await User.findById(userId).select("organizationId").lean();
    if (!targetUser || !targetUser.organizationId) {
      return { success: false, error: "Member not found." };
    }

    const { user: admin, organizationId } = await requireOrgAdmin(
      targetUser.organizationId.toString(),
      { allowSecondary: false, allowDeveloper: true }
    );

    const affectedMonths = new Set<string>();

    await withTransaction(async (session) => {
      for (const event of events) {
        if (event.type === "DEPOSIT") {
          const deposit = await Deposit.findOne({
            _id: event.id,
            userId,
            organizationId,
          }).session(session || null);
          if (deposit) {
            if (deposit.status === "APPROVED") {
              const delta = getDepositAdvanceDelta(deposit);
              if (delta !== 0) {
                await User.findByIdAndUpdate(
                  userId,
                  { $inc: { advanceBalance: -delta } },
                  { session }
                );
              }
              affectedMonths.add(deposit.month);
            }
            await Deposit.findByIdAndDelete(deposit._id, { session });
            await Notification.deleteMany({ relatedId: deposit._id }, { session });
          }
        } else if (event.type === "NOTIFICATION") {
          await Notification.findOneAndDelete(
            { _id: event.id, recipientId: userId },
            { session }
          );
        } else if (
          event.type === "LOAN_REQUEST" ||
          event.type === "LOAN_PAYMENT" ||
          event.type === "LOAN_RENEWAL"
        ) {
          throw new Error(
            "Loan records and settlements must be managed from the Loans console (Undo Settlement / Archive) to protect Bank Ledger integrity."
          );
        }
      }

      await AdminAudit.create(
        [
          {
            adminId: admin.id,
            organizationId,
            action: "DELETE_TIMELINE_EVENTS",
            previousValues: { userId, events },
            status: "SUCCESS",
          },
        ],
        { session }
      );
    });

    for (const month of affectedMonths) {
      await reconcileFromMonth(organizationId, month).catch(console.error);
    }

    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getOrganizationFinancialStats(organizationId: string, monthStr: string) {
  try {
    const session = await requireSession();
    if (session.role !== "DEVELOPER" && session.organizationId !== organizationId) {
      return { success: false, error: "Forbidden: Cross-organization access denied." };
    }

    await connectDB();
    const target = parseNepaliMonth(monthStr);
    const normalizedMonth = target.valid ? target.normalized : monthStr;

    // Parallel O(1) reads (NO cascading ledger writes!)
    const [depositStatsRes, healthRes, ledgerData, activeMemberCount] = await Promise.all([
      getAdminDepositStats(organizationId, normalizedMonth),
      getFinancialHealth(organizationId, target.monthName, target.year),
      getBankLedgerFast(organizationId, normalizedMonth),
      User.countDocuments({
        organizationId: new mongoose.Types.ObjectId(organizationId),
        role: "USER",
        isActive: true,
      }),
    ]);

    const statsUpto =
      depositStatsRes.success && "data" in depositStatsRes && depositStatsRes.data
        ? depositStatsRes.data.upto
        : null;
    const healthData =
      healthRes.success && "data" in healthRes && healthRes.data ? healthRes.data : null;

    const nav = calculateOrgValuationAndNav({
      grandTotalCollection: statsUpto?.grandTotalCollection || 0,
      accruedInterestActive: healthData?.totalAccruedInterestActive || 0,
      outstandingFeesActive: healthData?.totalOutstandingFeesActive || 0,
      advancePaidActive: healthData?.totalAdvancePaidActive || 0,
      bankChargesUpto: statsUpto?.bankCharges || 0,
      expenditureUpto: statsUpto?.totalExpenditure || 0,
      activeMemberCount,
    });

    return {
      success: true,
      data: {
        totalCollection: nav.totalValuation,
        closingBalance: ledgerData?.closingBalance || 0,
        perMemberNetAssets: nav.perMemberNetAssets,
        netAssets: nav.netAssets,
        totalUsersCount: activeMemberCount,
        totalExpenditure: statsUpto?.totalExpenditure || 0,
        bankCharges: statsUpto?.bankCharges || 0,
      },
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

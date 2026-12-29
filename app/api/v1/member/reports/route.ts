import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";
import User from "@/lib/models/User";
import Deposit from "@/lib/models/Deposit";
import Loan from "@/lib/models/Loan";
import { requireMemberAccess, apiErrorResponse } from "@/lib/auth/guards";
import { getAdminDepositStats } from "@/lib/actions/deposit";
import { getFinancialHealth } from "@/lib/actions/loan";
import { getBankLedgerFast } from "@/lib/services/ledger-service";
import {
  compareNepaliMonths,
  escapeRegex,
  getNepaliMonthRange,
  parseNepaliMonth,
} from "@/lib/domain/nepali-date";
import { calculateBankLedgerClosing, calculateOrgValuationAndNav } from "@/lib/domain/ledger-math";
import { calculateLoanStats } from "@/lib/domain/loan-math";

/**
 * Member-Scoped Publish-Gated Monthly Audited Report API:
 * STRICT GATE: Members can ONLY view & download cooperative audited statements
 * up to `Organization.publishedAudit.latestPublishedMonth / Year`!
 * Unpublished / late-audit months are NEVER leaked to members.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const requestedUserId = searchParams.get("userId") || undefined;

    const { actor, targetUserId } = await (async () => {
      if (requestedUserId) {
        const res = await requireMemberAccess(requestedUserId, { verifyActive: false });
        return { actor: res.actor, targetUserId: requestedUserId };
      }
      const { requireSession } = await import("@/lib/auth/guards");
      const sessionActor = await requireSession({ verifyActive: false });
      return { actor: sessionActor, targetUserId: sessionActor.id };
    })();

    await connectDB();
    const memberObjId = new mongoose.Types.ObjectId(targetUserId);
    const member = await User.findById(memberObjId)
      .select("name nickname accountNumber email phoneNumber committeeRole advanceBalance organizationId entryNavPaid")
      .lean();

    if (!member || !member.organizationId) {
      return NextResponse.json(
        { success: false, error: "Member or organization not found." },
        { status: 404 }
      );
    }

    const organizationId = member.organizationId.toString();
    if (actor.role !== "DEVELOPER" && actor.organizationId !== organizationId) {
      return NextResponse.json({ success: false, error: "Forbidden." }, { status: 403 });
    }

    const orgObjId = new mongoose.Types.ObjectId(organizationId);
    const org = await Organization.findById(orgObjId)
      .select("name bankDetails config financials rateHistory publishedAudit")
      .lean();

    if (!org) {
      return NextResponse.json({ success: false, error: "Organization not found." }, { status: 404 });
    }

    // STRICT PUBLISH CUTOFF GATE
    const pubMonth = org.publishedAudit?.latestPublishedMonth;
    const pubYear = org.publishedAudit?.latestPublishedYear;
    const pubParsed =
      pubMonth && pubYear ? parseNepaliMonth(`${pubMonth} ${pubYear}`) : null;

    if (!pubParsed || !pubParsed.valid) {
      return NextResponse.json({
        success: true,
        data: {
          isPublished: false,
          latestPublishedMonthStr: null,
          publishedAt: null,
          availableMonths: [],
          organization: {
            name: org.name,
            bankDetails: org.bankDetails,
          },
          member: {
            name: member.name,
            accountNumber: member.accountNumber,
          },
        },
      });
    }

    const latestPublishedMonthStr = pubParsed.normalized;
    const baselineMonthStr =
      org.financials?.initialOpeningMonth && org.financials?.initialOpeningYear
        ? `${org.financials.initialOpeningMonth} ${org.financials.initialOpeningYear}`
        : latestPublishedMonthStr;

    const availableMonths =
      compareNepaliMonths(baselineMonthStr, latestPublishedMonthStr) <= 0
        ? getNepaliMonthRange(baselineMonthStr, latestPublishedMonthStr)
        : [latestPublishedMonthStr];

    // Clamp requested month strictly to <= latestPublishedMonthStr
    const monthParam = searchParams.get("month") || "";
    const reqParsed = monthParam ? parseNepaliMonth(monthParam) : null;
    let monthStr = latestPublishedMonthStr;
    let wasClampedToPublished = false;

    if (reqParsed && reqParsed.valid) {
      if (compareNepaliMonths(reqParsed.normalized, latestPublishedMonthStr) > 0) {
        monthStr = latestPublishedMonthStr;
        wasClampedToPublished = true;
      } else if (compareNepaliMonths(reqParsed.normalized, baselineMonthStr) < 0) {
        monthStr = baselineMonthStr;
      } else {
        monthStr = reqParsed.normalized;
      }
    }

    const effParsed = parseNepaliMonth(monthStr);
    const monthExactRegex = new RegExp(`^${escapeRegex(monthStr)}$`, "i");

    const [
      statsRes,
      healthRes,
      ledger,
      activeMemberCount,
      memberMonthDeposits,
      memberAllApprovedAgg,
      memberActiveLoans,
    ] = await Promise.all([
      getAdminDepositStats(organizationId, monthStr),
      getFinancialHealth(organizationId, effParsed.monthName, effParsed.year),
      getBankLedgerFast(organizationId, monthStr),
      User.countDocuments({ organizationId: orgObjId, role: "USER", isActive: true }),
      Deposit.find({
        organizationId: orgObjId,
        userId: memberObjId,
        month: { $regex: monthExactRegex },
      })
        .select("depositType amount fineApplied advancedPayment creditUsed month depositDate status remarks")
        .sort({ depositDate: -1 })
        .lean(),
      Deposit.aggregate([
        { $match: { organizationId: orgObjId, userId: memberObjId, status: "APPROVED" } },
        {
          $group: {
            _id: null,
            totalDeposited: { $sum: { $ifNull: ["$amount", 0] } },
            totalFines: { $sum: { $ifNull: ["$fineApplied", 0] } },
            count: { $sum: 1 },
          },
        },
      ]),
      Loan.find({
        organizationId: orgObjId,
        userId: memberObjId,
        status: { $in: ["ACTIVE", "OVERDUE"] },
      }).lean(),
    ]);

    const stats = statsRes.success && "data" in statsRes ? statsRes.data : null;
    const health = healthRes.success && "data" in healthRes ? healthRes.data : null;
    const isBaseline = baselineMonthStr === monthStr;

    const ledgerSummary = ledger
      ? calculateBankLedgerClosing({
          openingBalance: ledger.openingBalance || 0,
          totalDeposits: ledger.totalDeposits || 0,
          totalLoanRepaid: ledger.totalLoanRepaid || 0,
          bankInterest: ledger.bankInterest || 0,
          totalLoanDisbursed: ledger.totalLoanDisbursed || 0,
          bankCharges: ledger.bankCharges || 0,
          totalExpenditure: ledger.totalExpenditure || 0,
          isBaselineMonth: isBaseline,
          initialBankCharges: org.financials?.initialBankCharges || 0,
          initialExpenditure: org.financials?.initialExpenditure || 0,
        })
      : null;

    const nav = calculateOrgValuationAndNav({
      grandTotalCollection: stats?.upto?.grandTotalCollection || 0,
      accruedInterestActive: health?.totalAccruedInterestActive || 0,
      outstandingFeesActive: health?.totalOutstandingFeesActive || 0,
      advancePaidActive: health?.totalAdvancePaidActive || 0,
      bankChargesUpto: stats?.upto?.bankCharges || 0,
      expenditureUpto: stats?.upto?.totalExpenditure || 0,
      activeMemberCount,
    });

    const activeLoanSummaries = memberActiveLoans.map((l) => {
      const ls = calculateLoanStats(l as any, undefined, {
        defaultRenewalPeriod: org.config?.renewalPeriod || 180,
        rateHistory: (org.rateHistory || []) as any,
      });
      return {
        _id: l._id.toString(),
        principalAmount: l.principalAmount,
        principalOutstanding: ls.principalOutstanding,
        unpaidInterest: ls.unpaidBaseInterest + ls.unpaidPenaltyInterest,
        unpaidFees: ls.unpaidSC + ls.unpaidRenewal,
        outstandingAmount: ls.outstandingAmount,
        activatedAt: l.activatedAt,
        dueDate: l.dueDate,
        status: ls.isOverdue ? "OVERDUE" : l.status,
      };
    });

    return NextResponse.json({
      success: true,
      data: JSON.parse(
        JSON.stringify({
          isPublished: true,
          month: monthStr,
          latestPublishedMonthStr,
          publishedAt: org.publishedAudit?.publishedAt || null,
          wasClampedToPublished,
          availableMonths,
          organization: {
            name: org.name,
            bankDetails: org.bankDetails,
            baseline: {
              month: org.financials?.initialOpeningMonth || "",
              year: org.financials?.initialOpeningYear || 0,
            },
          },
          cooperative: {
            activeMemberCount,
            ledgerSummary,
            stats,
            health: {
              totalActiveLoans: health?.totalActiveLoans || 0,
              totalAccruedInterestActive: health?.totalAccruedInterestActive || 0,
              totalOutstandingFeesActive: health?.totalOutstandingFeesActive || 0,
              totalAdvancePaidActive: health?.totalAdvancePaidActive || 0,
            },
            nav,
          },
          member: {
            name: member.name,
            accountNumber: member.accountNumber,
            committeeRole: member.committeeRole || "Sadasya",
            advanceBalance: member.advanceBalance || 0,
            entryNavPaid: member.entryNavPaid || 0,
            cumulativeSavings: memberAllApprovedAgg[0]?.totalDeposited || 0,
            cumulativeFines: memberAllApprovedAgg[0]?.totalFines || 0,
            approvedDepositsCount: memberAllApprovedAgg[0]?.count || 0,
            monthDeposits: memberMonthDeposits,
            activeLoans: activeLoanSummaries,
          },
        })
      ),
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

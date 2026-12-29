import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";
import User from "@/lib/models/User";
import Deposit from "@/lib/models/Deposit";
import Loan from "@/lib/models/Loan";
import { requireOrgAdmin, apiErrorResponse } from "@/lib/auth/guards";
import { getAdminDepositStats, getDeposits } from "@/lib/actions/deposit";
import { getFinancialHealth, getLoanHistory, getLoans } from "@/lib/actions/loan";
import { getBankLedgerFast } from "@/lib/services/ledger-service";
import { getCurrentNepaliDate, parseNepaliMonth } from "@/lib/domain/nepali-date";
import { calculateBankLedgerClosing, calculateOrgValuationAndNav } from "@/lib/domain/ledger-math";

/**
 * Single Unified Reports Endpoint:
 * Guarantees 100% identical figures across UI Preview, Print, PDF, and Excel!
 * Also computes REAL Member Equity (fixing the hardcoded `totalDeposited: 0` bug!).
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const { organizationId } = await requireOrgAdmin(searchParams.get("orgId"), {
      allowSecondary: true,
      allowDeveloper: true,
      verifyActive: false,
    });

    const currentBs = getCurrentNepaliDate();
    const monthParam = searchParams.get("month") || `${currentBs.monthName} ${currentBs.year}`;
    const parsed = parseNepaliMonth(monthParam);
    const monthStr = parsed.valid ? parsed.normalized : `${currentBs.monthName} ${currentBs.year}`;
    const effParsed = parseNepaliMonth(monthStr);

    await connectDB();
    const orgObjId = new mongoose.Types.ObjectId(organizationId);

    const [
      org,
      statsRes,
      healthRes,
      ledger,
      approvedDepositsRes,
      pendingDepositsRes,
      rejectedDepositsRes,
      unpaidDepositsRes,
      loansRes,
      completedLoansRes,
      activeUsers,
      memberDepositTotals,
      memberActiveLoans,
    ] = await Promise.all([
      Organization.findById(orgObjId)
        .select("name bankDetails config financials publishedAudit")
        .lean(),
      getAdminDepositStats(organizationId, monthStr),
      getFinancialHealth(organizationId, effParsed.monthName, effParsed.year),
      getBankLedgerFast(organizationId, monthStr),
      getDeposits({ organizationId, month: monthStr, status: "APPROVED", limit: 500 }),
      getDeposits({ organizationId, month: monthStr, status: "PENDING", limit: 500 }),
      getDeposits({ organizationId, month: monthStr, status: "REJECTED", limit: 500 }),
      getDeposits({ organizationId, month: monthStr, status: "NOT_DEPOSITED", limit: 500 }),
      getLoans({ organizationId, limit: 500 }),
      getLoanHistory({ organizationId, limit: 500 }),
      User.find({ organizationId: orgObjId, role: "USER", isActive: true })
        .select("name accountNumber profileImage phoneNumber advanceBalance committeeRole entryNavPaid joinedMonth")
        .sort({ name: 1 })
        .lean(),
      // REAL Member Equity Aggregation (fixes hardcoded Rs. 0 bug!)
      Deposit.aggregate([
        { $match: { organizationId: orgObjId, status: "APPROVED" } },
        {
          $group: {
            _id: "$userId",
            totalDeposited: { $sum: { $ifNull: ["$amount", 0] } },
            totalFines: { $sum: { $ifNull: ["$fineApplied", 0] } },
            depositCount: { $sum: 1 },
          },
        },
      ]),
      Loan.aggregate([
        { $match: { organizationId: orgObjId, status: { $in: ["ACTIVE", "OVERDUE"] } } },
        {
          $group: {
            _id: "$userId",
            activeLoanPrincipal: { $sum: "$balanceAmount" },
          },
        },
      ]),
    ]);

    const stats = statsRes.success && "data" in statsRes ? statsRes.data : null;
    const health = healthRes.success && "data" in healthRes ? healthRes.data : null;

    const baselineMonthStr =
      org?.financials?.initialOpeningMonth && org?.financials?.initialOpeningYear
        ? `${org.financials.initialOpeningMonth} ${org.financials.initialOpeningYear}`
        : "";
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
          initialBankCharges: org?.financials?.initialBankCharges || 0,
          initialExpenditure: org?.financials?.initialExpenditure || 0,
        })
      : null;

    const nav = calculateOrgValuationAndNav({
      grandTotalCollection: stats?.upto?.grandTotalCollection || 0,
      accruedInterestActive: health?.totalAccruedInterestActive || 0,
      outstandingFeesActive: health?.totalOutstandingFeesActive || 0,
      advancePaidActive: health?.totalAdvancePaidActive || 0,
      bankChargesUpto: stats?.upto?.bankCharges || 0,
      expenditureUpto: stats?.upto?.totalExpenditure || 0,
      activeMemberCount: activeUsers.length,
    });

    const depByUser = new Map<string, { totalDeposited: number; totalFines: number; depositCount: number }>();
    for (const row of memberDepositTotals) {
      if (row._id) depByUser.set(row._id.toString(), row);
    }
    const loanByUser = new Map<string, number>();
    for (const row of memberActiveLoans) {
      if (row._id) loanByUser.set(row._id.toString(), row.activeLoanPrincipal || 0);
    }

    const memberEquity = activeUsers.map((u) => {
      const uid = u._id.toString();
      const dep = depByUser.get(uid);
      return {
        userId: uid,
        name: u.name,
        accountNumber: u.accountNumber,
        profileImage: u.profileImage,
        phoneNumber: u.phoneNumber,
        committeeRole: u.committeeRole || "Sadasya",
        totalDeposited: (dep?.totalDeposited || 0) + (u.entryNavPaid || 0),
        monthlyDeposited: dep?.totalDeposited || 0,
        entryNavPaid: u.entryNavPaid || 0,
        joinedMonth: u.joinedMonth || "",
        totalFines: dep?.totalFines || 0,
        depositCount: dep?.depositCount || 0,
        advanceBalance: u.advanceBalance || 0,
        activeLoanBalance: loanByUser.get(uid) || 0,
        estimatedShareValue: nav.perMemberNetAssets,
      };
    });

    const sortByMemberName = (list: any[]) =>
      [...list].sort((a, b) =>
        String(a?.userId?.name || "").localeCompare(String(b?.userId?.name || ""))
      );

    return NextResponse.json({
      success: true,
      data: {
        month: monthStr,
        organization: org,
        stats,
        health,
        ledger,
        ledgerSummary,
        nav,
        activeMemberCount: activeUsers.length,
        deposits: {
          approved: sortByMemberName(
            approvedDepositsRes.success && "data" in approvedDepositsRes ? approvedDepositsRes.data : []
          ),
          pending: sortByMemberName(
            pendingDepositsRes.success && "data" in pendingDepositsRes ? pendingDepositsRes.data : []
          ),
          rejected: sortByMemberName(
            rejectedDepositsRes.success && "data" in rejectedDepositsRes ? rejectedDepositsRes.data : []
          ),
          unpaid: sortByMemberName(
            unpaidDepositsRes.success && "data" in unpaidDepositsRes ? unpaidDepositsRes.data : []
          ),
        },
        loans: loansRes.success && "data" in loansRes ? loansRes.data : [],
        completedLoans:
          completedLoansRes.success && "data" in completedLoansRes ? completedLoansRes.data : [],
        memberEquity,
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

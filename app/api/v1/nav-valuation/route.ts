import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";
import User from "@/lib/models/User";
import Aggregation from "@/lib/models/Aggregation";
import Loan from "@/lib/models/Loan";
import { requireOrgAdmin, apiErrorResponse } from "@/lib/auth/guards";
import { getAdminDepositStats } from "@/lib/actions/deposit";
import { getFinancialHealth } from "@/lib/actions/loan";
import { getBankLedgerFast } from "@/lib/services/ledger-service";
import { calculateLoanStats, DEFAULT_LOAN_PERIOD_DAYS } from "@/lib/domain/loan-math";
import {
  getCurrentNepaliDate,
  getNextNepaliMonth,
  parseNepaliMonth,
} from "@/lib/domain/nepali-date";
import {
  calculateBankLedgerClosing,
  calculateNewMemberEntryNav,
} from "@/lib/domain/ledger-math";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const requestedOrgId = searchParams.get("orgId");
    const monthParam = searchParams.get("month") || "";

    const { organizationId } = await requireOrgAdmin(requestedOrgId, {
      allowSecondary: true,
      allowDeveloper: true,
      verifyActive: false,
    });

    await connectDB();
    const orgObjId = new mongoose.Types.ObjectId(organizationId);
    const currentBs = getCurrentNepaliDate();
    const parsed = parseNepaliMonth(monthParam);
    const effectiveMonth = parsed.valid
      ? parsed.normalized
      : `${currentBs.monthName} ${currentBs.year}`;
    const effParsed = parseNepaliMonth(effectiveMonth);

    const [org, statsRes, healthRes, ledger, activeMembers, recentNavEntries, activeLoans] =
      await Promise.all([
        Organization.findById(orgObjId)
          .select("name bankDetails config financials rateHistory publishedAudit")
          .lean(),
        getAdminDepositStats(organizationId, effectiveMonth),
        getFinancialHealth(organizationId, effParsed.monthName, effParsed.year),
        getBankLedgerFast(organizationId, effectiveMonth),
        User.find({ organizationId: orgObjId, role: "USER", isActive: true })
          .select(
            "_id name accountNumber email phoneNumber advanceBalance joinedMonth entryNavPaid profileImage"
          )
          .sort({ name: 1 })
          .lean(),
        Aggregation.find({ organizationId: orgObjId, type: "NAV" })
          .populate("memberId", "name accountNumber joinedMonth")
          .sort({ date: -1 })
          .limit(20)
          .lean(),
        Loan.find({ organizationId: orgObjId, status: { $in: ["ACTIVE", "OVERDUE"] } }).lean(),
      ]);

    const renewalPeriod = org?.config?.renewalPeriod || DEFAULT_LOAN_PERIOD_DAYS;
    const rateHistory = org?.rateHistory || [];
    const loanPayoffByUser = new Map<string, number>();
    for (const loan of activeLoans) {
      const uid = loan.userId?.toString();
      if (!uid) continue;
      const st = calculateLoanStats(loan as any, undefined, {
        defaultRenewalPeriod: renewalPeriod,
        rateHistory: rateHistory as any,
      });
      loanPayoffByUser.set(uid, (loanPayoffByUser.get(uid) || 0) + (st.outstandingAmount || 0));
    }

    const enrichedActiveMembers = activeMembers.map((m) => ({
      ...m,
      activeLoanPayoff: loanPayoffByUser.get(m._id.toString()) || 0,
    }));

    const stats = statsRes.success && "data" in statsRes ? statsRes.data : null;
    const health = healthRes.success && "data" in healthRes ? healthRes.data : null;

    const baselineMonthStr =
      org?.financials?.initialOpeningMonth && org?.financials?.initialOpeningYear
        ? `${org.financials.initialOpeningMonth} ${org.financials.initialOpeningYear}`
        : "";
    const isBaseline = baselineMonthStr === effectiveMonth;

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

    const activeMemberCount = activeMembers.length;
    const monthlyDepositAmount = org?.config?.monthlyDepositAmount || 1000;

    const fairMarket = calculateNewMemberEntryNav({
      grandTotalCollection: stats?.upto?.grandTotalCollection || 0,
      accruedInterestActive: health?.totalAccruedInterestActive || 0,
      outstandingFeesActive: health?.totalOutstandingFeesActive || 0,
      advancePaidActive: health?.totalAdvancePaidActive || 0,
      bankChargesUpto: stats?.upto?.bankCharges || 0,
      expenditureUpto: stats?.upto?.totalExpenditure || 0,
      activeMemberCount,
      baseSavingsUpto: stats?.upto?.totalApprovedAmount || 0,
      mode: "FAIR_MARKET",
      monthlyDepositAmount,
    });

    const realizedCash = calculateNewMemberEntryNav({
      grandTotalCollection: stats?.upto?.grandTotalCollection || 0,
      accruedInterestActive: health?.totalAccruedInterestActive || 0,
      outstandingFeesActive: health?.totalOutstandingFeesActive || 0,
      advancePaidActive: health?.totalAdvancePaidActive || 0,
      bankChargesUpto: stats?.upto?.bankCharges || 0,
      expenditureUpto: stats?.upto?.totalExpenditure || 0,
      activeMemberCount,
      baseSavingsUpto: stats?.upto?.totalApprovedAmount || 0,
      mode: "REALIZED_CASH",
      monthlyDepositAmount,
    });

    return NextResponse.json({
      success: true,
      data: {
        month: effectiveMonth,
        nextMonth: getNextNepaliMonth(effectiveMonth),
        organization: org,
        activeMemberCount,
        activeMembers: JSON.parse(JSON.stringify(enrichedActiveMembers)),
        recentNavEntries: JSON.parse(JSON.stringify(recentNavEntries)),
        upto: stats?.upto || null,
        health,
        ledgerSummary,
        fairMarket,
        realizedCash,
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

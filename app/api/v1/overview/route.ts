import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";
import User from "@/lib/models/User";
import Deposit from "@/lib/models/Deposit";
import Loan from "@/lib/models/Loan";
import { requireOrgAdmin, apiErrorResponse } from "@/lib/auth/guards";
import { getAdminDepositStats } from "@/lib/actions/deposit";
import { getFinancialHealth } from "@/lib/actions/loan";
import { getBankLedgerFast } from "@/lib/services/ledger-service";
import { getCurrentNepaliDate, parseNepaliMonth } from "@/lib/domain/nepali-date";
import { calculateBankLedgerClosing, calculateOrgValuationAndNav } from "@/lib/domain/ledger-math";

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
    const isAll = !monthParam || monthParam === "all";
    const parsed = !isAll ? parseNepaliMonth(monthParam) : null;
    const effectiveMonth =
      parsed && parsed.valid ? parsed.normalized : `${currentBs.monthName} ${currentBs.year}`;
    const effParsed = parseNepaliMonth(effectiveMonth);

    const [org, statsRes, healthRes, ledger, activeMemberCount, pendingDepositsCount, pendingLoansCount] =
      await Promise.all([
        Organization.findById(orgObjId)
          .select("name bankDetails config financials publishedAudit")
          .lean(),
        getAdminDepositStats(organizationId, isAll ? "all" : effectiveMonth),
        getFinancialHealth(organizationId, effParsed.monthName, effParsed.year),
        getBankLedgerFast(organizationId, effectiveMonth),
        User.countDocuments({ organizationId: orgObjId, role: "USER", isActive: true }),
        Deposit.countDocuments({ organizationId: orgObjId, status: "PENDING" }),
        Loan.countDocuments({ organizationId: orgObjId, status: { $in: ["PENDING", "APPROVED"] } }),
      ]);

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

    const nav = calculateOrgValuationAndNav({
      grandTotalCollection: stats?.upto?.grandTotalCollection || 0,
      accruedInterestActive: health?.totalAccruedInterestActive || 0,
      outstandingFeesActive: health?.totalOutstandingFeesActive || 0,
      advancePaidActive: health?.totalAdvancePaidActive || 0,
      bankChargesUpto: stats?.upto?.bankCharges || 0,
      expenditureUpto: stats?.upto?.totalExpenditure || 0,
      activeMemberCount,
    });

    return NextResponse.json({
      success: true,
      data: {
        organization: org,
        month: isAll ? "all" : effectiveMonth,
        baseline: {
          month: org?.financials?.initialOpeningMonth || "",
          year: org?.financials?.initialOpeningYear || 0,
          balance: org?.financials?.initialOpeningBalance || 0,
          initialBankCharges: org?.financials?.initialBankCharges || 0,
          initialExpenditure: org?.financials?.initialExpenditure || 0,
        },
        stats,
        health,
        ledger,
        ledgerSummary,
        nav,
        activeMemberCount,
        pendingDepositsCount,
        pendingLoansCount,
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

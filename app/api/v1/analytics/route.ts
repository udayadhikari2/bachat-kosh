import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import BankLedger from "@/lib/models/BankLedger";
import Deposit from "@/lib/models/Deposit";
import Loan from "@/lib/models/Loan";
import User from "@/lib/models/User";
import Organization from "@/lib/models/Organization";
import { requireOrgAdmin, apiErrorResponse } from "@/lib/auth/guards";
import {
  compareNepaliMonths,
  escapeRegex,
  getCurrentNepaliMonthStr,
} from "@/lib/domain/nepali-date";
import { calculateBankLedgerClosing } from "@/lib/domain/ledger-math";
import { getAdminDepositStats } from "@/lib/actions/deposit";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const { organizationId } = await requireOrgAdmin(searchParams.get("orgId"), {
      allowSecondary: true,
      allowDeveloper: true,
      verifyActive: false,
    });

    await connectDB();
    const orgObjId = new mongoose.Types.ObjectId(organizationId);
    const currentMonth = searchParams.get("month") || getCurrentNepaliMonthStr();
    const monthExactRegex = new RegExp(`^${escapeRegex(currentMonth)}$`, "i");

    const [org, ledgers, activeMemberCount, currentMonthDeps, loans, statsRes] = await Promise.all([
      Organization.findById(orgObjId).select("config financials").lean(),
      BankLedger.find({ organizationId: orgObjId }).lean(),
      User.countDocuments({ organizationId: orgObjId, role: "USER", isActive: true }),
      Deposit.find({
        organizationId: orgObjId,
        depositType: "MONTHLY",
        month: { $regex: monthExactRegex },
        status: { $in: ["APPROVED", "PENDING"] },
      })
        .select("userId status")
        .lean(),
      Loan.find({
        organizationId: orgObjId,
        status: { $in: ["ACTIVE", "OVERDUE", "COMPLETED"] },
      })
        .select("status balanceAmount dueDate")
        .lean(),
      getAdminDepositStats(organizationId, "all"),
    ]);

    const baselineMonthStr =
      org?.financials?.initialOpeningMonth && org?.financials?.initialOpeningYear
        ? `${org.financials.initialOpeningMonth} ${org.financials.initialOpeningYear}`
        : "";

    // 1. Chronological 12-month cashflow trend
    const sortedLedgers = [...ledgers].sort((a, b) => compareNepaliMonths(a.month, b.month));
    const recentLedgers = sortedLedgers.slice(-12);

    const monthlyTrend = recentLedgers.map((l) => {
      const calc = calculateBankLedgerClosing({
        openingBalance: l.openingBalance || 0,
        totalDeposits: l.totalDeposits || 0,
        totalLoanRepaid: l.totalLoanRepaid || 0,
        bankInterest: l.bankInterest || 0,
        totalLoanDisbursed: l.totalLoanDisbursed || 0,
        bankCharges: l.bankCharges || 0,
        totalExpenditure: l.totalExpenditure || 0,
        isBaselineMonth: l.month === baselineMonthStr,
        initialBankCharges: org?.financials?.initialBankCharges || 0,
        initialExpenditure: org?.financials?.initialExpenditure || 0,
      });
      const [mName, yStr] = String(l.month || "").split(" ");
      return {
        month: l.month,
        shortLabel: mName ? `${mName.slice(0, 3)} ${String(yStr || "").slice(-2)}` : l.month,
        inflow: Math.round(calc.totalCashInflow),
        outflow: Math.round(calc.totalCashOutflow),
        closingBalance: Math.round(calc.closingBalance),
        deposits: Math.round(l.totalDeposits || 0),
        loansDisbursed: Math.round(l.totalLoanDisbursed || 0),
        loansRepaid: Math.round(l.totalLoanRepaid || 0),
      };
    });

    // 2. Current Month Collection Progress
    const paidUsers = new Set<string>();
    const pendingUsers = new Set<string>();
    for (const d of currentMonthDeps) {
      const uid = d.userId.toString();
      if (d.status === "APPROVED") paidUsers.add(uid);
      else if (d.status === "PENDING") pendingUsers.add(uid);
    }
    const paidCount = paidUsers.size;
    const pendingCount = Array.from(pendingUsers).filter((id) => !paidUsers.has(id)).length;
    const unpaidCount = Math.max(0, activeMemberCount - paidCount - pendingCount);
    const completionPercent =
      activeMemberCount > 0 ? Math.round((paidCount / activeMemberCount) * 100) : 0;

    // 3. Loan Portfolio Aging & Liquidity Gauge
    const nowMs = Date.now();
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    let currentCount = 0;
    let dueSoonCount = 0;
    let overdueCount = 0;
    let completedCount = 0;
    let totalPrincipalActive = 0;

    for (const l of loans) {
      if (l.status === "COMPLETED") {
        completedCount++;
        continue;
      }
      totalPrincipalActive += l.balanceAmount || 0;
      const dueMs = l.dueDate ? new Date(l.dueDate).getTime() : Infinity;
      if (l.status === "OVERDUE" || dueMs < nowMs) {
        overdueCount++;
      } else if (dueMs - nowMs <= thirtyDaysMs) {
        dueSoonCount++;
      } else {
        currentCount++;
      }
    }

    const latestClosing =
      monthlyTrend.length > 0 ? monthlyTrend[monthlyTrend.length - 1].closingBalance : 0;
    const totalCapital = Math.max(1, latestClosing + totalPrincipalActive);
    const liquidityRatioPercent = Math.max(
      0,
      Math.min(100, Math.round((latestClosing / totalCapital) * 100))
    );

    // 4. Revenue Mix
    const s = statsRes.success && "data" in statsRes ? statsRes.data : null;
    const revenueMix = [
      { name: "Monthly Savings", value: Math.round(s?.totalApprovedAmount || 0), color: "#059669" },
      { name: "Loan Interest", value: Math.round(s?.totalLoanInterestPaid || 0), color: "#2563eb" },
      { name: "Service & Renewal", value: Math.round(s?.totalServiceChargePaid || 0), color: "#6366f1" },
      { name: "Fines & Penalties", value: Math.round(s?.totalDelayedFinePaid || 0), color: "#e11d48" },
      { name: "Bank Interest", value: Math.round(s?.bankInterest || 0), color: "#0891b2" },
      {
        name: "NAV & Misc",
        value: Math.round((s?.navCollection || 0) + (s?.miscellaneous || 0)),
        color: "#d97706",
      },
    ].filter((r) => r.value > 0);

    return NextResponse.json({
      success: true,
      data: {
        currentMonth,
        monthlyTrend,
        revenueMix,
        collectionProgress: {
          totalActiveMembers: activeMemberCount,
          paidCount,
          pendingCount,
          unpaidCount,
          completionPercent,
        },
        loanAging: {
          currentCount,
          dueSoonCount,
          overdueCount,
          completedCount,
          totalPrincipalActive: Math.round(totalPrincipalActive),
          availableBankCash: latestClosing,
          liquidityRatioPercent,
          reserveTargetPercent: org?.config?.liquidityReservePercentage ?? 10,
        },
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

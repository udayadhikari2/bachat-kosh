import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";
import Deposit from "@/lib/models/Deposit";
import Aggregation from "@/lib/models/Aggregation";
import Loan from "@/lib/models/Loan";
import BankLedger from "@/lib/models/BankLedger";
import User from "@/lib/models/User";
import { requireOrgAdmin, apiErrorResponse } from "@/lib/auth/guards";
import {
  adToBs,
  getCurrentNepaliDate,
  getNepaliMonthAdSpan,
  getNepaliMonthEndAd,
  getNepaliMonthRange,
  getNepaliMonthStartAd,
  parseNepaliMonth,
} from "@/lib/domain/nepali-date";

/**
 * Nepali Fiscal Year (Shrawan <Y> – Ashadh <Y+1>) Annual AGM Summary API.
 * Computes exact 12-month operating income, expenses, net cooperative profit,
 * savings growth, loan turnover, and per-member profit earned for any BS fiscal year.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const { organizationId } = await requireOrgAdmin(searchParams.get("orgId"), {
      allowSecondary: true,
      allowDeveloper: true,
      verifyActive: false,
    });

    const todayBs = getCurrentNepaliDate();
    // Default Nepali FY: if current month >= Shrawan (4), FY is year/(year+1), else (year-1)/year
    const defaultFyStart = todayBs.month >= 4 ? todayBs.year : todayBs.year - 1;
    const requestedStart = Number(searchParams.get("fyStartYear")) || defaultFyStart;
    const fyStartYear = Math.max(2075, Math.min(2089, Math.floor(requestedStart)));
    const fyEndYear = fyStartYear + 1;
    const fyLabel = `${fyStartYear}/${String(fyEndYear).slice(-2)} BS`;

    const fyStartMonthStr = `Shrawan ${fyStartYear}`;
    const fyEndMonthStr = `Ashadh ${fyEndYear}`;
    const fyMonths = getNepaliMonthRange(fyStartMonthStr, fyEndMonthStr, 12);
    const fyMonthSet = new Set(fyMonths.map((m) => m.toLowerCase()));

    const startAd = getNepaliMonthStartAd(fyStartYear, 4); // Shrawan 1
    const endAd = getNepaliMonthEndAd(fyEndYear, 3); // Ashadh end

    await connectDB();
    const orgObjId = new mongoose.Types.ObjectId(organizationId);

    const [org, activeMemberCount, deposits, aggregations, loans, ledgers] = await Promise.all([
      Organization.findById(orgObjId)
        .select("name bankDetails financials.initialOpeningYear")
        .lean(),
      User.countDocuments({ organizationId: orgObjId, role: "USER", isActive: true }),
      Deposit.find({ organizationId: orgObjId, status: "APPROVED" })
        .select("month amount fineApplied advancedPayment creditUsed depositType")
        .lean(),
      Aggregation.find({ organizationId: orgObjId, type: { $ne: "ADVANCE" } })
        .select("month type amount")
        .lean(),
      Loan.find({ organizationId: orgObjId, status: { $nin: ["DELETED", "REJECTED"] } })
        .select("principalAmount bankCharge activatedAt status isOutflowRecorded payments")
        .lean(),
      BankLedger.find({ organizationId: orgObjId })
        .select("month openingBalance closingBalance bankInterest bankCharges totalExpenditure")
        .lean(),
    ]);

    type MonthRow = {
      month: string;
      adSpan: string;
      savings: number;
      loanInterest: number;
      bankInterest: number;
      finesAndPenalties: number;
      serviceAndRenewal: number;
      navAndMisc: number;
      bankCharges: number;
      expenditure: number;
      loansDisbursed: number;
      loansPrincipalRepaid: number;
      netProfit: number;
      closingBalance: number;
    };

    const rowMap = new Map<string, MonthRow>();
    for (const m of fyMonths) {
      const p = parseNepaliMonth(m);
      rowMap.set(m.toLowerCase(), {
        month: m,
        adSpan: p.valid ? getNepaliMonthAdSpan(p.year, p.month, true) : "",
        savings: 0,
        loanInterest: 0,
        bankInterest: 0,
        finesAndPenalties: 0,
        serviceAndRenewal: 0,
        navAndMisc: 0,
        bankCharges: 0,
        expenditure: 0,
        loansDisbursed: 0,
        loansPrincipalRepaid: 0,
        netProfit: 0,
        closingBalance: 0,
      });
    }

    for (const d of deposits) {
      const p = parseNepaliMonth(d.month);
      if (!p.valid) continue;
      const row = rowMap.get(p.normalized.toLowerCase());
      if (!row) continue;
      const t = d.depositType || "MONTHLY";
      if (t === "MONTHLY") row.savings += d.amount || 0;
      else if (t === "LOAN_INTEREST") row.loanInterest += d.amount || 0;
      else if (t === "SERVICE_CHARGE") row.serviceAndRenewal += d.amount || 0;
      else if (t === "NAV" || t === "MISCELLANEOUS") row.navAndMisc += d.amount || 0;
      row.finesAndPenalties += d.fineApplied || 0;
    }

    for (const a of aggregations) {
      const p = parseNepaliMonth(a.month);
      if (!p.valid) continue;
      const row = rowMap.get(p.normalized.toLowerCase());
      if (!row) continue;
      row.navAndMisc += a.amount || 0;
    }

    for (const l of loans) {
      if (
        l.activatedAt &&
        l.isOutflowRecorded !== false &&
        (l.status === "ACTIVE" || l.status === "COMPLETED" || l.status === "OVERDUE")
      ) {
        const actTime = new Date(l.activatedAt).getTime();
        if (actTime >= startAd.getTime() && actTime <= endAd.getTime()) {
          const bs = adToBs(l.activatedAt);
          const key = `${bs.monthName} ${bs.year}`.toLowerCase();
          const row = rowMap.get(key);
          if (row) row.loansDisbursed += l.principalAmount || 0;
        }
      }

      for (const pmt of l.payments || []) {
        if (!pmt.verified || !pmt.date) continue;
        const tMs = new Date(pmt.date).getTime();
        if (tMs < startAd.getTime() || tMs > endAd.getTime()) continue;
        const bs = adToBs(pmt.date);
        const key = `${bs.monthName} ${bs.year}`.toLowerCase();
        const row = rowMap.get(key);
        if (!row) continue;
        const amt = Number(pmt.amount) || 0;
        if (pmt.type === "INTEREST") row.loanInterest += amt;
        else if (pmt.type === "PENALTY") row.finesAndPenalties += amt;
        else if (pmt.type === "SERVICE_CHARGE" || pmt.type === "RENEWAL")
          row.serviceAndRenewal += amt;
        else if (pmt.type === "PRINCIPAL") row.loansPrincipalRepaid += amt;
      }
    }

    for (const lg of ledgers) {
      const p = parseNepaliMonth(lg.month);
      if (!p.valid || !fyMonthSet.has(p.normalized.toLowerCase())) continue;
      const row = rowMap.get(p.normalized.toLowerCase());
      if (!row) continue;
      row.bankInterest += lg.bankInterest || 0;
      row.bankCharges += lg.bankCharges || 0;
      row.expenditure += lg.totalExpenditure || 0;
      row.closingBalance = lg.closingBalance || 0;
    }

    const monthlyBreakdown: MonthRow[] = [];
    const totals = {
      savings: 0,
      loanInterest: 0,
      bankInterest: 0,
      finesAndPenalties: 0,
      serviceAndRenewal: 0,
      navAndMisc: 0,
      operatingIncome: 0,
      bankCharges: 0,
      expenditure: 0,
      totalExpenses: 0,
      netProfit: 0,
      perMemberProfit: 0,
      loansDisbursed: 0,
      loansPrincipalRepaid: 0,
    };

    for (const m of fyMonths) {
      const row = rowMap.get(m.toLowerCase())!;
      const income =
        row.loanInterest + row.bankInterest + row.finesAndPenalties + row.serviceAndRenewal;
      const expenses = row.bankCharges + row.expenditure;
      row.netProfit = income - expenses;
      monthlyBreakdown.push(row);

      totals.savings += row.savings;
      totals.loanInterest += row.loanInterest;
      totals.bankInterest += row.bankInterest;
      totals.finesAndPenalties += row.finesAndPenalties;
      totals.serviceAndRenewal += row.serviceAndRenewal;
      totals.navAndMisc += row.navAndMisc;
      totals.operatingIncome += income;
      totals.bankCharges += row.bankCharges;
      totals.expenditure += row.expenditure;
      totals.totalExpenses += expenses;
      totals.netProfit += row.netProfit;
      totals.loansDisbursed += row.loansDisbursed;
      totals.loansPrincipalRepaid += row.loansPrincipalRepaid;
    }

    totals.perMemberProfit =
      activeMemberCount > 0 ? Math.round(totals.netProfit / activeMemberCount) : 0;

    return NextResponse.json({
      success: true,
      data: {
        organization: org,
        fyStartYear,
        fyEndYear,
        fyLabel,
        adRange: `${getNepaliMonthAdSpan(fyStartYear, 4, false).split(" – ")[0]} – ${getNepaliMonthAdSpan(fyEndYear, 3, false).split(" – ")[1] || ""}`,
        activeMemberCount,
        totals,
        monthlyBreakdown,
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

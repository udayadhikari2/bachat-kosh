"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { FileDown, TrendingUp, Landmark, Wallet, HandCoins } from "lucide-react";
import { TableSkeleton, EmptyState, formatRs } from "@/components/ui/Primitives";
import { formatNepaliDate, getCurrentNepaliDate } from "@/lib/domain/nepali-date";
import { useFiscalSummaryQuery } from "@/hooks/queries/useDashboardQueries";

export default function FiscalYearReportTab({
  baselineYear,
}: {
  baselineYear?: number;
}) {
  const todayBs = getCurrentNepaliDate();
  const defaultFyStart = todayBs.month >= 4 ? todayBs.year : todayBs.year - 1;
  const [fyStartYear, setFyStartYear] = useState<number>(defaultFyStart);

  const { data, isLoading } = useFiscalSummaryQuery(fyStartYear);

  const minFy = Math.max(2077, Math.min(baselineYear || defaultFyStart - 2, defaultFyStart));
  const fyYears: number[] = [];
  for (let y = defaultFyStart; y >= minFy; y--) {
    fyYears.push(y);
  }

  const handleDownloadAgmPdf = async () => {
    if (!data) return;
    const { default: jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");

    const doc = new jsPDF({ orientation: "landscape" });
    const orgName = data.organization?.name || "Hamro Bachat Cooperative";

    doc.setFontSize(15);
    doc.setTextColor(6, 95, 70);
    doc.text(orgName, 14, 15);

    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(`ANNUAL FISCAL YEAR AGM SUMMARY — FY ${data.fyLabel}`, 14, 22);

    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Period: Shrawan ${data.fyStartYear} – Ashadh ${data.fyEndYear} BS (${data.adRange})  |  Active Members: ${data.activeMemberCount}  |  Generated: ${formatNepaliDate(new Date())}`,
      14,
      28
    );

    const t = data.totals;
    autoTable(doc, {
      startY: 33,
      head: [
        [
          "Month (BS)",
          "AD Span",
          "Savings",
          "Loan Int.",
          "Bank Int.",
          "Fines/Fees",
          "Expenses",
          "Net Profit",
          "Loans Out",
          "Closing Bank",
        ],
      ],
      body: [
        ...(data.monthlyBreakdown || []).map((r: any) => [
          r.month,
          r.adSpan,
          formatRs(r.savings),
          formatRs(r.loanInterest),
          formatRs(r.bankInterest),
          formatRs(r.finesAndPenalties + r.serviceAndRenewal),
          formatRs(r.bankCharges + r.expenditure),
          formatRs(r.netProfit),
          formatRs(r.loansDisbursed),
          formatRs(r.closingBalance),
        ]),
        [
          `FY ${data.fyLabel} TOTALS`,
          data.adRange,
          formatRs(t.savings),
          formatRs(t.loanInterest),
          formatRs(t.bankInterest),
          formatRs(t.finesAndPenalties + t.serviceAndRenewal),
          formatRs(t.totalExpenses),
          formatRs(t.netProfit),
          formatRs(t.loansDisbursed),
          "—",
        ],
      ],
      headStyles: { fillColor: [5, 150, 105] },
      styles: { fontSize: 7.5 },
      didParseCell: (hookData: any) => {
        if (
          hookData.section === "body" &&
          String(hookData.row.raw?.[0] || "").startsWith("FY ")
        ) {
          hookData.cell.styles.fontStyle = "bold";
          hookData.cell.styles.fillColor = [236, 253, 245];
        }
      },
    });

    const y1 = (doc as any).lastAutoTable?.finalY || 145;
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `Total Operating Income: ${formatRs(t.operatingIncome)}   |   Total Expenses: ${formatRs(t.totalExpenses)}   |   Net Cooperative Profit: ${formatRs(t.netProfit)}   |   Per-Member Profit Share (${data.activeMemberCount} members): ${formatRs(t.perMemberProfit)}`,
      14,
      Math.min(195, y1 + 10)
    );

    doc.save(`AGM-Fiscal-Summary-${data.fyStartYear}-${data.fyEndYear}.pdf`);
    toast.success("Annual Fiscal Year AGM PDF downloaded.");
  };

  return (
    <div className="space-y-5">
      {/* Fiscal Year Picker & AGM PDF Export */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Nepali Fiscal Year:
          </label>
          <select
            aria-label="Select Nepali Fiscal Year"
            value={fyStartYear}
            onChange={(e) => setFyStartYear(Number(e.target.value))}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white cursor-pointer"
          >
            {fyYears.map((y) => (
              <option key={y} value={y}>
                FY {y}/{String(y + 1).slice(-2)} BS (Shrawan {y} – Ashadh {y + 1})
              </option>
            ))}
          </select>
          {data?.adRange && (
            <span className="text-xs text-slate-500 tabular-nums">{data.adRange} AD</span>
          )}
        </div>

        <button
          type="button"
          disabled={!data || isLoading}
          onClick={handleDownloadAgmPdf}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
        >
          <FileDown className="w-4 h-4" />
          Download AGM PDF
        </button>
      </div>

      {isLoading ? (
        <TableSkeleton rows={6} />
      ) : !data ? (
        <EmptyState
          title="No fiscal year data available"
          description="Select a Nepali fiscal year with recorded transactions."
        />
      ) : (
        <>
          {/* 4 AGM KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/10">
              <p className="text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5" />
                FY Net Profit
              </p>
              <p className="text-xl font-extrabold tabular-nums text-emerald-800 dark:text-emerald-200 mt-1">
                {formatRs(data.totals.netProfit)}
              </p>
              <p className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
                Per Member: {formatRs(data.totals.perMemberProfit)} ({data.activeMemberCount})
              </p>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950">
              <p className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1">
                <Landmark className="w-3.5 h-3.5 text-blue-600" />
                Operating Income
              </p>
              <p className="text-xl font-extrabold tabular-nums text-slate-900 dark:text-white mt-1">
                {formatRs(data.totals.operatingIncome)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Expenses: {formatRs(data.totals.totalExpenses)}
              </p>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950">
              <p className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1">
                <Wallet className="w-3.5 h-3.5 text-emerald-600" />
                Annual Savings Added
              </p>
              <p className="text-xl font-extrabold tabular-nums text-slate-900 dark:text-white mt-1">
                {formatRs(data.totals.savings)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                NAV &amp; Misc: {formatRs(data.totals.navAndMisc)}
              </p>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950">
              <p className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1">
                <HandCoins className="w-3.5 h-3.5 text-amber-600" />
                Loans Disbursed (FY)
              </p>
              <p className="text-xl font-extrabold tabular-nums text-slate-900 dark:text-white mt-1">
                {formatRs(data.totals.loansDisbursed)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Principal Repaid: {formatRs(data.totals.loansPrincipalRepaid)}
              </p>
            </div>
          </div>

          {/* 12-Month Breakdown Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b-2 border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[10px]">
                  <th className="py-2.5 pr-3">Month (BS &amp; AD)</th>
                  <th className="py-2.5 px-2 text-right">Savings</th>
                  <th className="py-2.5 px-2 text-right">Loan Int.</th>
                  <th className="py-2.5 px-2 text-right">Bank Int.</th>
                  <th className="py-2.5 px-2 text-right">Fines &amp; Fees</th>
                  <th className="py-2.5 px-2 text-right">Expenses</th>
                  <th className="py-2.5 px-2 text-right">Net Profit</th>
                  <th className="py-2.5 pl-2 text-right">Closing Bank</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(data.monthlyBreakdown || []).map((row: any) => (
                  <tr key={row.month} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 pr-3">
                      <p className="font-semibold text-slate-900 dark:text-white">{row.month}</p>
                      <p className="text-[10px] text-slate-400 tabular-nums">{row.adSpan}</p>
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">{formatRs(row.savings)}</td>
                    <td className="py-2.5 px-2 text-right tabular-nums text-blue-600 dark:text-blue-400">
                      {formatRs(row.loanInterest)}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {formatRs(row.bankInterest)}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {formatRs(row.finesAndPenalties + row.serviceAndRenewal)}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums text-rose-600 dark:text-rose-400">
                      {formatRs(row.bankCharges + row.expenditure)}
                    </td>
                    <td
                      className={`py-2.5 px-2 text-right tabular-nums font-bold ${
                        row.netProfit >= 0
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {formatRs(row.netProfit)}
                    </td>
                    <td className="py-2.5 pl-2 text-right tabular-nums font-semibold">
                      {row.closingBalance > 0 ? formatRs(row.closingBalance) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-bold bg-emerald-50/60 dark:bg-emerald-500/10 border-t-2 border-emerald-200 dark:border-emerald-500/30">
                  <td className="py-3 pr-3 text-slate-900 dark:text-white">
                    FY {data.fyLabel} Total
                  </td>
                  <td className="py-3 px-2 text-right tabular-nums">
                    {formatRs(data.totals.savings)}
                  </td>
                  <td className="py-3 px-2 text-right tabular-nums text-blue-700 dark:text-blue-300">
                    {formatRs(data.totals.loanInterest)}
                  </td>
                  <td className="py-3 px-2 text-right tabular-nums">
                    {formatRs(data.totals.bankInterest)}
                  </td>
                  <td className="py-3 px-2 text-right tabular-nums">
                    {formatRs(data.totals.finesAndPenalties + data.totals.serviceAndRenewal)}
                  </td>
                  <td className="py-3 px-2 text-right tabular-nums text-rose-600 dark:text-rose-400">
                    {formatRs(data.totals.totalExpenses)}
                  </td>
                  <td className="py-3 px-2 text-right tabular-nums text-emerald-700 dark:text-emerald-300">
                    {formatRs(data.totals.netProfit)}
                  </td>
                  <td className="py-3 pl-2 text-right tabular-nums text-[11px] text-slate-500">
                    +{formatRs(data.totals.perMemberProfit)}/member
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

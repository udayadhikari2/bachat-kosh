"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import {
  FileDown,
  Printer,
  Landmark,
  Wallet,
  Scale,
  CheckCircle2,
  HandCoins,
  Loader2,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { StatusBadge, TableSkeleton, formatRs } from "@/components/ui/Primitives";
import { formatNepaliDate, getPreviousNepaliMonth } from "@/lib/domain/nepali-date";
import { useMemberReportQuery } from "@/hooks/queries/useDashboardQueries";

export default function MemberReportsTab({
  activeUserId,
  organization,
}: {
  activeUserId: string;
  organization: any;
}) {
  // Empty string tells API to return the latest OFFICIALLY PUBLISHED audit month automatically!
  const [selectedMonth, setSelectedMonth] = useState<string>("");
  const [downloading, setDownloading] = useState(false);

  const { data, isLoading } = useMemberReportQuery(
    selectedMonth || "latest",
    activeUserId,
    Boolean(activeUserId)
  );

  const isPublished = data?.isPublished === true;
  const availableMonths: string[] = [...(data?.availableMonths || [])].reverse(); // newest published first
  const monthStr = data?.month || data?.latestPublishedMonthStr || "";
  const prevLabel = monthStr ? `Up to ${getPreviousNepaliMonth(monthStr)}` : "Previous";

  const orgInfo = data?.organization;
  const coop = data?.cooperative;
  const member = data?.member;
  const ledger = coop?.ledgerSummary;
  const stats = coop?.stats;
  const nav = coop?.nav;

  const collectionRows = [
    {
      label: "Monthly Savings Collection",
      prev: stats?.prev?.totalApprovedAmount || 0,
      curr: stats?.totalApprovedAmount || 0,
      upto: stats?.upto?.totalApprovedAmount || 0,
    },
    {
      label: "Delayed Fines & Loan Penalties",
      prev: stats?.prev?.totalDelayedFinePaid || 0,
      curr: stats?.totalDelayedFinePaid || 0,
      upto: stats?.upto?.totalDelayedFinePaid || 0,
    },
    {
      label: "Service & Renewal Charges",
      prev: stats?.prev?.totalServiceChargePaid || 0,
      curr: stats?.totalServiceChargePaid || 0,
      upto: stats?.upto?.totalServiceChargePaid || 0,
    },
    {
      label: "Loan Interest Collected",
      prev: stats?.prev?.totalLoanInterestPaid || 0,
      curr: stats?.totalLoanInterestPaid || 0,
      upto: stats?.upto?.totalLoanInterestPaid || 0,
    },
    {
      label: "Bank Interest",
      prev: stats?.prev?.bankInterest || 0,
      curr: stats?.bankInterest || 0,
      upto: stats?.upto?.bankInterest || 0,
    },
    {
      label: "NAV & Miscellaneous",
      prev: (stats?.prev?.navCollection || 0) + (stats?.prev?.miscellaneous || 0),
      curr: (stats?.navCollection || 0) + (stats?.miscellaneous || 0),
      upto: (stats?.upto?.navCollection || 0) + (stats?.upto?.miscellaneous || 0),
    },
    {
      label: "Net Advance Inflow (Adv − Credit Used)",
      prev: (stats?.prev?.totalAdvancedPayment || 0) - (stats?.prev?.totalCreditUsed || 0),
      curr: (stats?.totalAdvancedPayment || 0) - (stats?.totalCreditUsed || 0),
      upto: (stats?.upto?.totalAdvancedPayment || 0) - (stats?.upto?.totalCreditUsed || 0),
    },
  ];

  const handleDownloadPdf = async () => {
    if (!data || !isPublished) return;
    setDownloading(true);
    try {
      const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
        import("jspdf"),
        import("jspdf-autotable"),
      ]);

      const doc = new jsPDF();
      const orgName = orgInfo?.name || organization?.name || "Hamro Bachat Cooperative";

      doc.setFontSize(15);
      doc.setTextColor(6, 95, 70);
      doc.text(orgName, 14, 16);

      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text(`OFFICIAL PUBLISHED AUDIT REPORT — ${monthStr.toUpperCase()}`, 14, 23);

      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Member: ${member?.name || "Member"} (#${member?.accountNumber || "—"})  |  Published: ${
          data.publishedAt ? formatNepaliDate(data.publishedAt) : formatNepaliDate(new Date())
        }`,
        14,
        29
      );

      autoTable(doc, {
        startY: 34,
        head: [["My Audited Member Summary", "Value"]],
        body: [
          ["Member Name & Account", `${member?.name || "—"} (#${member?.accountNumber || "—"})`],
          ["Cumulative Approved Savings", formatRs(member?.cumulativeSavings)],
          ...(member?.entryNavPaid > 0
            ? [["Entry NAV Capital Buy-In", formatRs(member.entryNavPaid)]]
            : []),
          ["Current Advance Credit Wallet", formatRs(member?.advanceBalance)],
          ["Estimated Cooperative Share (NAV)", formatRs(nav?.perMemberNetAssets)],
          [
            `Deposits in ${monthStr}`,
            member?.monthDeposits?.length
              ? member.monthDeposits
                  .map(
                    (d: any) =>
                      `${d.depositType} ${formatRs((d.amount || 0) + (d.advancedPayment || 0))} (${d.status})`
                  )
                  .join("; ")
              : "No deposit recorded for this month",
          ],
        ],
        headStyles: { fillColor: [5, 150, 105] },
      });

      const y1 = (doc as any).lastAutoTable?.finalY || 95;

      autoTable(doc, {
        startY: y1 + 8,
        head: [["Cooperative Audited Collection", prevLabel, monthStr, "Cumulative Up To"]],
        body: [
          ...collectionRows.map((r) => [
            r.label,
            formatRs(r.prev),
            formatRs(r.curr),
            formatRs(r.upto),
          ]),
          [
            "Grand Total Net Collection",
            formatRs(stats?.prev?.grandTotalCollection || 0),
            formatRs(stats?.grandTotalCollection || 0),
            formatRs(stats?.upto?.grandTotalCollection || 0),
          ],
        ],
        headStyles: { fillColor: [30, 58, 138] },
      });

      const y2 = (doc as any).lastAutoTable?.finalY || 170;

      autoTable(doc, {
        startY: y2 + 8,
        head: [["Cooperative Bank Cashbook & Valuation", "Amount (NPR)"]],
        body: [
          ["Opening Bank Balance", formatRs(ledger?.openingBalance)],
          ["Total Cash Inflow (Credits)", formatRs(ledger?.totalCashInflow)],
          ["Total Cash Outflow (Debits)", formatRs(ledger?.totalCashOutflow)],
          ["Closing Bank Balance", formatRs(ledger?.closingBalance)],
          ["Active Loan Principal Receivable", formatRs(coop?.health?.totalActiveLoans)],
          ["Net Cooperative Assets", formatRs(nav?.netAssets)],
          [
            `Per-Member Share Value (${coop?.activeMemberCount || 0} Active Members)`,
            formatRs(nav?.perMemberNetAssets),
          ],
        ],
        headStyles: { fillColor: [15, 23, 42] },
      });

      const sigY = Math.min(272, ((doc as any).lastAutoTable?.finalY || 240) + 18);
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.line(14, sigY, 64, sigY);
      doc.line(142, sigY, 196, sigY);
      doc.text("Treasurer / Sachib", 24, sigY + 5);
      doc.text("Chairperson / Adhyaksha", 150, sigY + 5);

      doc.save(`audited-report-${monthStr.replace(/\s+/g, "-").toLowerCase()}.pdf`);
      toast.success(`Audited report for ${monthStr} downloaded.`);
    } catch {
      toast.error("Failed to generate audited report PDF.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Published-Only Month Controls */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
            Published Monthly Audited Reports
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isPublished
              ? `Showing officially audited & published statements up to ${data.latestPublishedMonthStr}.`
              : "Audited statements become available here as soon as published by your administrator."}
          </p>
        </div>

        {isPublished && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select published audited month"
              value={monthStr}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer"
            >
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={isLoading || !data}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              Print
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isLoading || !data || downloading}
              className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {downloading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileDown className="w-4 h-4" />
              )}
              Download Audited PDF
            </button>
          </div>
        )}
      </div>

      {/* Main Report Surface */}
      {isLoading ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <TableSkeleton rows={6} />
        </div>
      ) : !isPublished ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            No Audited Monthly Report Published Yet
          </h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            Your cooperative administrator has not published a monthly audit cutoff yet. Only
            officially audited and published months are shown here. You will receive an instant
            notification as soon as the next audit is published.
          </p>
        </div>
      ) : (
        <div className="print-only-container rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-8 shadow-xs space-y-6">
          <div className="border-b-2 border-slate-200 dark:border-slate-800 pb-4 flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  {orgInfo?.name || organization?.name || "Hamro Bachat Cooperative"}
                </p>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                  <ShieldCheck className="w-3 h-3" />
                  Published Audit
                </span>
              </div>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                Official Monthly Audited Statement — {monthStr}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Prepared for {member?.name || "Member"} (#{member?.accountNumber || "—"})
              </p>
            </div>
            <div className="text-right text-xs text-slate-500 space-y-0.5">
              <p>Bank: {orgInfo?.bankDetails?.bankName || "—"}</p>
              <p>
                Published:{" "}
                {data.publishedAt ? formatNepaliDate(data.publishedAt) : formatNepaliDate(new Date())}
              </p>
            </div>
          </div>

          <div className="space-y-6">
            {/* Personal Member Monthly Audit Card */}
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-500/10 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  My Personal Audited Snapshot ({monthStr})
                </h3>
                <span className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                  {member?.approvedDepositsCount || 0} verified lifetime deposits
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200/70 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500">My Cumulative Savings</p>
                  <p className="font-extrabold tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {formatRs((member?.cumulativeSavings || 0) + (member?.entryNavPaid || 0))}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200/70 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500">Advance Credit Wallet</p>
                  <p className="font-extrabold tabular-nums text-indigo-600 dark:text-indigo-400 mt-0.5">
                    {formatRs(member?.advanceBalance)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200/70 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500">My Share Value (NAV)</p>
                  <p className="font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatRs(nav?.perMemberNetAssets)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200/70 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500">Active Loan Due</p>
                  <p className="font-extrabold tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
                    {formatRs(
                      (member?.activeLoans || []).reduce(
                        (s: number, l: any) => s + (l.outstandingAmount || 0),
                        0
                      )
                    )}
                  </p>
                </div>
              </div>

              {member?.monthDeposits?.length > 0 ? (
                <div className="divide-y divide-emerald-200/60 dark:divide-slate-800 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200/70 dark:border-slate-800">
                  {member.monthDeposits.map((d: any) => (
                    <div
                      key={d._id}
                      className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {(d.depositType || "MONTHLY").replace("_", " ")} Deposit
                        </span>
                        <span className="text-slate-500 ml-2">
                          {formatNepaliDate(d.depositDate)}
                        </span>
                        {d.remarks && <p className="text-slate-500 mt-0.5">{d.remarks}</p>}
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatRs(
                            (d.amount || 0) + (d.fineApplied || 0) + (d.advancedPayment || 0)
                          )}
                        </span>
                        <StatusBadge status={d.status} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  No personal deposit record found for {monthStr}.
                </p>
              )}
            </div>

            {/* Cooperative Bank Cashbook KPI Strip */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Landmark className="w-4 h-4 text-emerald-600" />
                Cooperative Bank Cashbook — {monthStr}
              </h3>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500">Opening Balance</p>
                  <p className="text-base font-bold tabular-nums mt-1">
                    {formatRs(ledger?.openingBalance)}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
                  <p className="text-xs text-emerald-700 dark:text-emerald-300">Cash Inflow</p>
                  <p className="text-base font-bold tabular-nums text-emerald-800 dark:text-emerald-200 mt-1">
                    {formatRs(ledger?.totalCashInflow)}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30">
                  <p className="text-xs text-rose-700 dark:text-rose-300">Cash Outflow</p>
                  <p className="text-base font-bold tabular-nums text-rose-800 dark:text-rose-200 mt-1">
                    {formatRs(ledger?.totalCashOutflow)}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30">
                  <p className="text-xs text-blue-700 dark:text-blue-300">Closing Bank Cash</p>
                  <p className="text-base font-bold tabular-nums text-blue-800 dark:text-blue-200 mt-1">
                    {formatRs(ledger?.closingBalance)}
                  </p>
                </div>
              </div>
            </div>

            {/* Cooperative Collection & Revenue Table */}
            <div className="overflow-x-auto">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-emerald-600" />
                Cooperative Audited Collection &amp; Valuation
              </h3>
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                    <th className="py-2.5">Category</th>
                    <th className="py-2.5 text-right">{prevLabel}</th>
                    <th className="py-2.5 text-right">{monthStr}</th>
                    <th className="py-2.5 text-right">Cumulative Up To</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {collectionRows.map((r) => (
                    <tr key={r.label}>
                      <td className="py-2.5 font-medium">{r.label}</td>
                      <td className="py-2.5 text-right tabular-nums text-slate-500">
                        {formatRs(r.prev)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums">{formatRs(r.curr)}</td>
                      <td className="py-2.5 text-right tabular-nums font-semibold">
                        {formatRs(r.upto)}
                      </td>
                    </tr>
                  ))}
                  <tr className="font-bold bg-slate-50 dark:bg-slate-950 border-t-2 border-slate-200 dark:border-slate-800">
                    <td className="py-3">Grand Total Net Collection</td>
                    <td className="py-3 text-right tabular-nums">
                      {formatRs(stats?.prev?.grandTotalCollection || 0)}
                    </td>
                    <td className="py-3 text-right tabular-nums text-emerald-700 dark:text-emerald-300">
                      {formatRs(stats?.grandTotalCollection || 0)}
                    </td>
                    <td className="py-3 text-right tabular-nums text-emerald-700 dark:text-emerald-300">
                      {formatRs(stats?.upto?.grandTotalCollection || 0)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs text-slate-500 flex items-center gap-1.5">
                  <HandCoins className="w-4 h-4 text-amber-500" /> Active Loans Pool
                </span>
                <strong className="tabular-nums">{formatRs(coop?.health?.totalActiveLoans)}</strong>
              </div>
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs text-slate-500 flex items-center gap-1.5">
                  <Scale className="w-4 h-4 text-indigo-500" /> Net Cooperative Assets
                </span>
                <strong className="tabular-nums text-indigo-700 dark:text-indigo-400">
                  {formatRs(nav?.netAssets)}
                </strong>
              </div>
              <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-500/10 flex items-center justify-between">
                <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  Per-Member NAV ({coop?.activeMemberCount || 0})
                </span>
                <strong className="tabular-nums text-emerald-800 dark:text-emerald-200">
                  {formatRs(nav?.perMemberNetAssets)}
                </strong>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

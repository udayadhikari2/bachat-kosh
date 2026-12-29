"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import {
  FileDown,
  Loader2,
  HandCoins,
  Calendar,
  ShieldCheck,
  RefreshCw,
  Receipt,
  Lock,
  TrendingUp,
} from "lucide-react";
import { AppModal } from "@/components/ui/Modal";
import { ProofViewerModal } from "@/components/ui/ProofViewerModal";
import { StatusBadge, formatRs } from "@/components/ui/Primitives";
import { LoanRenewalCountdown } from "@/components/ui/LoanRenewalCountdown";
import { formatNepaliDate } from "@/lib/domain/nepali-date";
import { useLoan360Query } from "@/hooks/queries/useDashboardQueries";

export default function Loan360Drawer({
  loanId,
  onClose,
  onSettle,
}: {
  loanId: string | null;
  onClose: () => void;
  onSettle?: (loan: any) => void;
}) {
  const { data, isLoading, isError } = useLoan360Query(loanId);
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [proofTitle, setProofTitle] = useState("Repayment Receipt");
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const loan = data?.loan;
  const stats = data?.stats;
  const org = data?.organization;

  const handleDownloadStatementPdf = async () => {
    if (!loan || !stats) return;
    setDownloadingPdf(true);
    try {
      const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
        import("jspdf"),
        import("jspdf-autotable"),
      ]);

      const doc = new jsPDF();
      const orgName = org?.name || "Hamro Bachat Cooperative";

      doc.setFontSize(16);
      doc.setTextColor(6, 95, 70);
      doc.text(orgName, 14, 18);

      doc.setFontSize(11);
      doc.setTextColor(30, 41, 59);
      doc.text("INDIVIDUAL LOAN STATEMENT & INTEREST AUDIT", 14, 25);

      doc.setFontSize(9);
      doc.setTextColor(100, 116, 139);
      doc.text(`Generated: ${formatNepaliDate(new Date())} | Loan Ref: #${String(loan._id).slice(-8).toUpperCase()}`, 14, 31);

      // Borrower & Loan Summary Box
      autoTable(doc, {
        startY: 36,
        theme: "grid",
        headStyles: { fillColor: [6, 95, 70] },
        head: [["Borrower & Loan Summary", "Value"]],
        body: [
          ["Borrower Name", `${loan.userId?.name || "Unknown"} (#${loan.userId?.accountNumber || "—"})`],
          ["Purpose / Reason", loan.reason || "—"],
          ["Status", stats.isOverdue ? "OVERDUE" : loan.status],
          ["Principal Sanctioned", formatRs(loan.principalAmount)],
          ["Activated Date (BS)", loan.activatedAt ? formatNepaliDate(loan.activatedAt) : "Not activated"],
          ["Due Date (BS)", loan.dueDate ? formatNepaliDate(loan.dueDate) : "—"],
          ["Principal Paid (Verified)", formatRs(stats.principalPaid)],
          ["Principal Remaining", formatRs(stats.principalOutstanding)],
          ["Total Base Interest Accrued / Paid", `${formatRs(stats.baseInterest)} / ${formatRs(stats.interestPaid)}`],
          ["Total Penalty Accrued / Paid", `${formatRs(stats.exceedInterest)} / ${formatRs(stats.penaltyPaid)}`],
          ["Service & Renewal Fees Unpaid", formatRs((stats.unpaidSC || 0) + (stats.unpaidRenewal || 0))],
          ...(loan.waivedAmount > 0 ? [["Audited Waiver Applied", formatRs(loan.waivedAmount)]] : []),
          ["Total Current Payoff Due", formatRs(stats.outstandingAmount)],
        ],
      });

      const afterSummaryY = (doc as any).lastAutoTable?.finalY || 120;

      // Piecewise Cumulative Interest Schedule
      if (stats.interestSegments?.length > 0) {
        doc.setFontSize(10);
        doc.setTextColor(15, 23, 42);
        doc.text("Cumulative Daily Interest Schedule", 14, afterSummaryY + 10);
        autoTable(doc, {
          startY: afterSummaryY + 14,
          theme: "striped",
          headStyles: { fillColor: [30, 58, 138] },
          head: [["From (BS)", "To (BS)", "Days", "Principal", "Rate", "Type", "Interest (Rs.)"]],
          body: stats.interestSegments.map((s: any) => [
            formatNepaliDate(s.fromDate),
            formatNepaliDate(s.toDate),
            String(s.days),
            formatRs(s.principal),
            `${s.rate}%`,
            s.isPenalty ? "Penalty" : "Base",
            Number(s.interestExact || 0).toFixed(2),
          ]),
        });
      }

      const afterSegY = (doc as any).lastAutoTable?.finalY || afterSummaryY + 20;

      // Payment Ledger
      const payments = loan.payments || [];
      if (payments.length > 0) {
        doc.setFontSize(10);
        doc.setTextColor(15, 23, 42);
        doc.text("Payment & Settlement Ledger", 14, afterSegY + 10);
        autoTable(doc, {
          startY: afterSegY + 14,
          theme: "striped",
          headStyles: { fillColor: [15, 23, 42] },
          head: [["Date (BS)", "Category", "Amount", "Status", "Remarks"]],
          body: payments.map((p: any) => [
            formatNepaliDate(p.date),
            p.type,
            formatRs(p.amount),
            p.verified ? "VERIFIED" : "PENDING",
            p.remarks || "—",
          ]),
        });
      }

      const safeName = String(loan.userId?.name || "member").replace(/\s+/g, "-").toLowerCase();
      doc.save(`loan-statement-${safeName}-${String(loan._id).slice(-6)}.pdf`);
      toast.success("Loan Statement PDF downloaded.");
    } catch {
      toast.error("Failed to generate PDF statement.");
    } finally {
      setDownloadingPdf(false);
    }
  };

  const payments = loan?.payments || [];
  const verifiedTotal = payments
    .filter((p: any) => p.verified)
    .reduce((sum: number, p: any) => sum + (Number(p.amount) || 0), 0);

  return (
    <>
      <AppModal
        open={Boolean(loanId)}
        onClose={onClose}
        title={loan ? `Loan 360° Dossier — ${loan.userId?.name || "Member"}` : "Loan 360° Dossier"}
        subtitle={
          loan
            ? `Ref #${String(loan._id).slice(-8).toUpperCase()} • Account #${loan.userId?.accountNumber || "—"}`
            : "Loading full rate schedule and payment ledger..."
        }
        maxWidth="max-w-4xl"
      >
        {isLoading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
            <span className="text-sm">Calculating cumulative rate segments &amp; ledger...</span>
          </div>
        ) : isError || !loan || !stats ? (
          <div className="py-12 text-center text-sm text-rose-600">
            Failed to load loan details. Please try again.
          </div>
        ) : (
          <div className="space-y-5">
            {/* Top Action Bar & Status */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <HandCoins className="w-5 h-5 text-emerald-600" />
                  <span className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {formatRs(loan.principalAmount)}
                  </span>
                  <StatusBadge status={stats.isOverdue ? "OVERDUE" : loan.status} />
                  {stats.renewalCount > 0 ? (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300">
                      Renewed {stats.renewalCount}×
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      Original Term (Not Renewed)
                    </span>
                  )}
                  {loan.settledSnapshot?.settledAt && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                      <Lock className="w-3 h-3" />
                      Settled &amp; Locked ({formatNepaliDate(loan.settledSnapshot.settledAt)})
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {loan.reason} • Activated:{" "}
                  <strong>{loan.activatedAt ? formatNepaliDate(loan.activatedAt) : "Pending"}</strong>
                  {loan.dueDate && (
                    <>
                      {" "}
                      • Due: <strong>{formatNepaliDate(loan.dueDate)}</strong>
                    </>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onSettle && (loan.status === "ACTIVE" || loan.status === "OVERDUE") && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onSettle(loan);
                    }}
                    className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Settle Loan
                  </button>
                )}
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={handleDownloadStatementPdf}
                  className="h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  {downloadingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileDown className="w-3.5 h-3.5 text-emerald-600" />
                  )}
                  Download Statement PDF
                </button>
              </div>
            </div>

            {/* Live Renewal Countdown for Active / Overdue Loans */}
            {(loan.status === "ACTIVE" || loan.status === "OVERDUE") && loan.dueDate && (
              <LoanRenewalCountdown
                dueDate={loan.dueDate}
                renewalCount={stats.renewalCount}
                variant="full"
              />
            )}

            {/* 4 Financial KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">Principal Left</p>
                <p className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-white mt-0.5">
                  {formatRs(stats.principalOutstanding)}
                </p>
                <p className="text-[11px] text-slate-500">
                  Paid: {formatRs(stats.principalPaid)} ({stats.principalPaidPercent}%)
                </p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">Base Interest</p>
                <p className="text-lg font-extrabold tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
                  {formatRs(stats.unpaidBaseInterest)}
                </p>
                <p className="text-[11px] text-slate-500">
                  Accrued: {formatRs(stats.baseInterest)} ({stats.baseDays}d)
                </p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">
                  Penalty &amp; Fees Due
                </p>
                <p className="text-lg font-extrabold tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
                  {formatRs(stats.unpaidPenaltyInterest + stats.unpaidSC + stats.unpaidRenewal)}
                </p>
                <p className="text-[11px] text-slate-500">
                  SC: {formatRs(stats.unpaidSC)} • Ren: {formatRs(stats.unpaidRenewal)}
                </p>
              </div>

              <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10">
                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 uppercase">
                  Total Payoff Due
                </p>
                <p className="text-lg font-extrabold tabular-nums text-emerald-900 dark:text-white mt-0.5">
                  {formatRs(stats.outstandingAmount)}
                </p>
                <p className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                  Verified Paid: {formatRs(verifiedTotal)}
                </p>
              </div>
            </div>

            {/* Progress Bars: Term & Principal */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>Principal Repaid</span>
                  <span className="font-bold tabular-nums">{stats.principalPaidPercent}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{ width: `${stats.principalPaidPercent}%` }}
                  />
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>
                    Term Elapsed ({stats.termElapsedDays}/{stats.termTotalDays}d)
                  </span>
                  <span className="font-bold tabular-nums">{stats.termProgressPercent}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      stats.isOverdue ? "bg-rose-500" : "bg-blue-500"
                    }`}
                    style={{ width: `${stats.termProgressPercent}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Piecewise Cumulative Interest Schedule */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-blue-600" />
                  Piecewise Cumulative Interest Schedule ({stats.interestSegments?.length || 0})
                </h4>
                <span className="text-[11px] text-slate-500">
                  Actual/365 daily accrual across rate revisions &amp; repayments
                </span>
              </div>
              {stats.interestSegments?.length > 0 ? (
                <div className="overflow-x-auto max-h-52">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 bg-white dark:bg-slate-900">
                        <th className="px-3 py-2">From (BS)</th>
                        <th className="px-3 py-2">To (BS)</th>
                        <th className="px-3 py-2 text-right">Days</th>
                        <th className="px-3 py-2 text-right">Principal</th>
                        <th className="px-3 py-2 text-right">Rate</th>
                        <th className="px-3 py-2 text-right">Exact Interest</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {stats.interestSegments.map((seg: any, idx: number) => (
                        <tr key={idx}>
                          <td className="px-3 py-2">{formatNepaliDate(seg.fromDate)}</td>
                          <td className="px-3 py-2">{formatNepaliDate(seg.toDate)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{seg.days}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatRs(seg.principal)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            <span
                              className={`font-semibold ${
                                seg.isPenalty ? "text-rose-600" : "text-blue-600"
                              }`}
                            >
                              {seg.rate}% {seg.isPenalty ? "(Pen)" : "(Base)"}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums font-semibold">
                            Rs. {Number(seg.interestExact || 0).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="p-4 text-xs text-slate-500">
                  No interest accrual segments recorded yet.
                </p>
              )}
            </div>

            {/* Payment Ledger with Proof Viewer */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Receipt className="w-3.5 h-3.5 text-emerald-600" />
                  Complete Payment Ledger ({payments.length})
                </h4>
              </div>
              {payments.length === 0 ? (
                <p className="p-4 text-xs text-slate-500">No repayments recorded yet.</p>
              ) : (
                <div className="overflow-x-auto max-h-56">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 bg-white dark:bg-slate-900">
                        <th className="px-3 py-2">Date (BS)</th>
                        <th className="px-3 py-2">Category</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Remarks</th>
                        <th className="px-3 py-2 text-right">Receipt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {payments.map((p: any, i: number) => (
                        <tr key={p._id || i}>
                          <td className="px-3 py-2">{formatNepaliDate(p.date)}</td>
                          <td className="px-3 py-2 font-semibold">{p.type}</td>
                          <td className="px-3 py-2 text-right tabular-nums font-bold">
                            {formatRs(p.amount)}
                          </td>
                          <td className="px-3 py-2">
                            <StatusBadge status={p.verified ? "APPROVED" : "PENDING"} />
                          </td>
                          <td className="px-3 py-2 text-slate-500 max-w-[200px] truncate">
                            {p.remarks || "—"}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {p.proof ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setProofUrl(p.proof);
                                  setProofTitle(
                                    `${loan.userId?.name || "Member"} — ${p.type} Receipt (${formatNepaliDate(p.date)})`
                                  );
                                }}
                                className="px-2 py-0.5 rounded-lg border border-blue-200 dark:border-blue-500/30 text-blue-600 dark:text-blue-400 font-semibold hover:bg-blue-50 dark:hover:bg-blue-500/10 cursor-pointer"
                              >
                                View
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Committee Approvals & Renewals */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  Governance &amp; Committee Trail
                </h4>
                <p>
                  <span className="text-slate-500">Committee Approvers:</span>{" "}
                  <strong>
                    {(loan.approvedByIds || []).length > 0
                      ? loan.approvedByIds.map((a: any) => a.name || "Approver").join(", ")
                      : "Direct Disbursement"}
                  </strong>
                </p>
                <p>
                  <span className="text-slate-500">Disbursed / Verified By:</span>{" "}
                  <strong>{loan.verifiedById?.name || "—"}</strong>
                </p>
                {(loan.waivedAmount > 0 || loan.settledSnapshot?.waivedAmount > 0) && (
                  <p className="text-amber-700 dark:text-amber-300">
                    <span>Audited Waiver:</span>{" "}
                    <strong>{formatRs(loan.waivedAmount || loan.settledSnapshot?.waivedAmount)}</strong>
                    {loan.settledSnapshot?.waiverReason
                      ? ` (${loan.settledSnapshot.waiverReason})`
                      : ""}
                  </p>
                )}
              </div>

              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5 text-indigo-600" />
                  Renewal History ({loan.renewalHistory?.length || 0})
                </h4>
                {(loan.renewalHistory || []).length === 0 ? (
                  <p className="text-slate-500">No renewals applied to this loan.</p>
                ) : (
                  <div className="space-y-1.5 max-h-28 overflow-y-auto">
                    {loan.renewalHistory.map((r: any, idx: number) => (
                      <div key={idx} className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300">
                          <Calendar className="w-3 h-3 text-slate-400" />
                          {formatNepaliDate(r.date)} &rarr; Due {formatNepaliDate(r.newDueDate)}
                        </span>
                        <span className="tabular-nums font-semibold">
                          Fee: {formatRs(r.renewalAmount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </AppModal>

      <ProofViewerModal
        depositId={null}
        directUrl={proofUrl}
        title={proofTitle}
        onClose={() => setProofUrl(null)}
      />
    </>
  );
}

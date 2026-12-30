"use client";

import { useState } from "react";
import Link from "next/link";
import {
  HandCoins,
  FileText,
  ArrowRight,
  Receipt,
  TrendingUp,
  RefreshCw,
  ShieldCheck,
  Calendar,
  Eye,
  History,
  Info,
} from "lucide-react";
import { StatusBadge, formatRs } from "@/components/ui/Primitives";
import { LoanRenewalCountdown } from "@/components/ui/LoanRenewalCountdown";
import { ProofViewerModal } from "@/components/ui/ProofViewerModal";
import { formatNepaliDate } from "@/lib/domain/nepali-date";
import { resolveEffectiveRates } from "@/lib/domain/loan-math";

type Loan360Tab = "summary" | "payments" | "interest" | "renewals" | "history";

export default function MemberLoan360Summary({
  loan,
  stats,
  allLoans = [],
  organization,
  onOpenLoan360,
  onPayClick,
  showManageLink = true,
}: {
  loan: any;
  stats: any;
  allLoans?: any[];
  organization?: any;
  onOpenLoan360: (loanId: string) => void;
  onPayClick?: (loan: any) => void;
  showManageLink?: boolean;
}) {
  const [tab, setTab] = useState<Loan360Tab>("summary");
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [proofTitle, setProofTitle] = useState("Repayment Receipt");

  const payments: any[] = loan?.payments || [];
  const interestSegments: any[] = stats?.interestSegments || [];
  const renewalHistory: any[] = loan?.renewalHistory || [];
  const otherLoans = allLoans.filter((l: any) => l._id !== loan?._id);

  const liveOrgRates = resolveEffectiveRates(
    new Date(),
    organization?.rateHistory || [],
    organization?.config || {}
  );
  const interestRatePct = stats?.effectiveInterestRate ?? loan?.interestRate ?? liveOrgRates.interestRate;
  const penaltyRatePct = stats?.effectivePenaltyRate ?? loan?.penaltyRate ?? liveOrgRates.penaltyRate;
  const serviceChargeRatePct =
    loan?.serviceCharge !== undefined && loan?.serviceCharge !== null
      ? Number(loan.serviceCharge)
      : liveOrgRates.serviceChargeRate;
  const renewalRatePct = liveOrgRates.renewalChargeRate;
  const estRenewalFee = Math.ceil(
    ((stats?.principalOutstanding || 0) * renewalRatePct) / 100
  );
  const amountToRenewToday =
    (stats?.unpaidBaseInterest || 0) +
    (stats?.unpaidPenaltyInterest || 0) +
    (stats?.unpaidSC || 0) +
    (stats?.unpaidRenewal || 0) +
    estRenewalFee;

  const verifiedTotal = payments
    .filter((p: any) => p.verified)
    .reduce((sum: number, p: any) => sum + (Number(p.amount) || 0), 0);

  const tabs: { id: Loan360Tab; label: string }[] = [
    { id: "summary", label: "Summary" },
    { id: "payments", label: `Payments (${payments.length})` },
    { id: "interest", label: `Interest (${interestSegments.length})` },
    { id: "renewals", label: `Renewals (${renewalHistory.length})` },
    ...(otherLoans.length > 0
      ? [{ id: "history" as const, label: `All Loans (${allLoans.length})` }]
      : []),
  ];

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-xs space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <HandCoins className="w-4 h-4 text-emerald-600 shrink-0" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              Active Loan 360° Summary
            </h2>
            <StatusBadge status={stats.isOverdue ? "OVERDUE" : loan.status} />
          </div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 truncate">
            Sanctioned <strong className="text-slate-700 dark:text-slate-300">{formatRs(loan.principalAmount)}</strong>
            {loan.reason ? ` • ${loan.reason}` : ""} • Activated{" "}
            <strong className="text-slate-700 dark:text-slate-300">
              {formatNepaliDate(loan.activatedAt)}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenLoan360(loan._id)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-emerald-600" />
            PDF / Full 360°
          </button>
          {onPayClick ? (
            <button
              type="button"
              onClick={() => onPayClick(loan)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              Pay Now
            </button>
          ) : (
            showManageLink && (
              <Link
                href="/dashboard?tab=loans"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-500/25"
              >
                Pay / Manage <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )
          )}
        </div>
      </div>

      {/* Live Renewal Date Countdown (Days · Hours · Mins · Secs) */}
      {loan.dueDate && (
        <LoanRenewalCountdown
          dueDate={loan.dueDate}
          renewalCount={stats.renewalCount}
          variant="full"
        />
      )}

      {/* Interest Paid Without Renewal Fee Notice */}
      {stats.hasInterestPaidWithoutRenewal && (
        <div className="p-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30 flex items-start gap-2 text-[11px] text-blue-900 dark:text-blue-200">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
          <span>
            Interest paid — your original duration &amp; due date (
            <strong>{formatNepaliDate(loan.dueDate)}</strong>) remain unchanged until the renewal
            fee is paid.
          </span>
        </div>
      )}

      {/* Clean Horizontal Pill Tabs for Inline 360° Views */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1 -mx-1 px-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              tab === t.id
                ? "bg-slate-900 text-white dark:bg-emerald-600 dark:text-white shadow-2xs"
                : "bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: SUMMARY */}
      {tab === "summary" && (
        <div className="space-y-3.5">
          {/* Loan Rate & Fee Terms Pill Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
            <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 block">Interest Rate</span>
              <strong className="text-slate-900 dark:text-white tabular-nums">
                {interestRatePct}% p.a.
              </strong>
            </div>
            <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 block">Overdue Penalty</span>
              <strong className="text-rose-600 dark:text-rose-400 tabular-nums">
                {penaltyRatePct}% p.a.
              </strong>
            </div>
            <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 block">Service Charge</span>
              <strong className="text-slate-900 dark:text-white tabular-nums">
                {serviceChargeRatePct}%{" "}
                <span
                  className={
                    stats.isServiceChargePaid
                      ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                      : "text-amber-600 dark:text-amber-400 font-semibold"
                  }
                >
                  ({stats.isServiceChargePaid ? "Paid" : `Due ${formatRs(stats.unpaidSC)}`})
                </span>
              </strong>
            </div>
            <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 block">Renewal Fee Rate</span>
              <strong className="text-indigo-600 dark:text-indigo-400 tabular-nums">
                {renewalRatePct}% ({formatRs(estRenewalFee)})
              </strong>
            </div>
            <div className="col-span-2 sm:col-span-1 px-2.5 py-2 rounded-xl bg-indigo-50/60 dark:bg-indigo-500/10 border border-indigo-200/70 dark:border-indigo-500/30">
              <span className="text-indigo-700 dark:text-indigo-300 block">Cycle Duration</span>
              <strong className="text-indigo-900 dark:text-indigo-100 tabular-nums">
                {stats.daysSinceLastRenewal !== null && stats.daysSinceLastRenewal !== undefined
                  ? `${stats.daysSinceLastRenewal}d since renewal`
                  : `${stats.daysSinceActivation ?? stats.totalDays}d active`}
              </strong>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-[11px] text-slate-500">Principal Left</p>
              <p className="text-sm sm:text-base font-bold tabular-nums mt-0.5 text-slate-900 dark:text-white">
                {formatRs(stats.principalOutstanding)}
              </p>
              <p className="text-[10px] text-slate-500">
                Paid: {formatRs(stats.principalPaid)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-[11px] text-slate-500">Unpaid Interest</p>
              <p className="text-sm sm:text-base font-bold tabular-nums mt-0.5 text-blue-600 dark:text-blue-400">
                {formatRs(stats.unpaidBaseInterest)}
              </p>
              <p className="text-[10px] text-slate-500">
                Total: {formatRs(stats.baseInterest)} ({stats.baseDays}d)
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-[11px] text-slate-500">Renew Today ({renewalRatePct}%)</p>
              <p className="text-sm sm:text-base font-bold tabular-nums mt-0.5 text-indigo-600 dark:text-indigo-400">
                {formatRs(amountToRenewToday)}
              </p>
              <p className="text-[10px] text-slate-500">
                Int + Pen + SC + {formatRs(estRenewalFee)} fee
              </p>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
              <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                Full Payoff Today
              </p>
              <p className="text-sm sm:text-base font-extrabold tabular-nums mt-0.5 text-emerald-800 dark:text-emerald-200">
                {formatRs(stats.outstandingAmount)}
              </p>
              <p className="text-[10px] text-emerald-700/80 dark:text-emerald-300/80">
                Paid Total: {formatRs(verifiedTotal)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>Principal Repaid</span>
                <span className="font-semibold tabular-nums">{stats.principalPaidPercent}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${stats.principalPaidPercent}%` }}
                />
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  Term Elapsed ({stats.termElapsedDays}/{stats.termTotalDays}d)
                </span>
                <span className="font-semibold tabular-nums">{stats.termProgressPercent}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    stats.isOverdue ? "bg-rose-500" : "bg-blue-500"
                  }`}
                  style={{ width: `${stats.termProgressPercent}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: COMPLETE PAYMENT HISTORY */}
      {tab === "payments" && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          {payments.length === 0 ? (
            <p className="p-4 text-xs text-slate-500 text-center">
              No loan repayments recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-60">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Date (BS)</th>
                    <th className="px-3 py-2 font-semibold">Type</th>
                    <th className="px-3 py-2 text-right font-semibold">Amount</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 text-right font-semibold">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {payments.map((p: any, i: number) => (
                    <tr key={p._id || i}>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <p className="font-medium text-slate-800 dark:text-slate-200">
                          {formatNepaliDate(p.date)}
                        </p>
                        {p.remarks && (
                          <p className="text-[10px] text-slate-500 max-w-[160px] truncate">
                            {p.remarks}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-700 dark:text-slate-300">
                        {p.type}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-bold text-slate-900 dark:text-white">
                        {formatRs(p.amount)}
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge status={p.verified ? "APPROVED" : "PENDING"} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        {p.proof ? (
                          <button
                            type="button"
                            onClick={() => {
                              setProofUrl(p.proof);
                              setProofTitle(`${p.type} Receipt — ${formatNepaliDate(p.date)}`);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-blue-200 dark:border-blue-500/30 text-blue-600 dark:text-blue-400 font-semibold hover:bg-blue-50 dark:hover:bg-blue-500/10 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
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
          <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px]">
            <span className="text-slate-500 flex items-center gap-1">
              <Receipt className="w-3.5 h-3.5 text-emerald-600" />
              Total Verified Paid
            </span>
            <strong className="tabular-nums text-emerald-700 dark:text-emerald-300">
              {formatRs(verifiedTotal)}
            </strong>
          </div>
        </div>
      )}

      {/* TAB 3: PIECEWISE DAILY INTEREST SCHEDULE */}
      {tab === "interest" && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          {interestSegments.length === 0 ? (
            <p className="p-4 text-xs text-slate-500 text-center">
              No daily interest segments accrued yet.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-60">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Period (BS)</th>
                    <th className="px-3 py-2 text-right font-semibold">Days</th>
                    <th className="px-3 py-2 text-right font-semibold">Principal</th>
                    <th className="px-3 py-2 text-right font-semibold">Rate</th>
                    <th className="px-3 py-2 text-right font-semibold">Interest</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {interestSegments.map((seg: any, idx: number) => (
                    <tr key={idx}>
                      <td className="px-3 py-2 whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {formatNepaliDate(seg.fromDate)} &rarr; {formatNepaliDate(seg.toDate)}
                      </td>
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
                          {seg.rate}% {seg.isPenalty ? "(Pen)" : ""}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-900 dark:text-white">
                        Rs. {Number(seg.interestExact || 0).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px]">
            <span className="text-slate-500 flex items-center gap-1">
              <TrendingUp className="w-3.5 h-3.5 text-blue-600" />
              Actual/365 Cumulative Accrual
            </span>
            <strong className="tabular-nums text-slate-900 dark:text-white">
              Base: {formatRs(stats.baseInterest)} • Penalty: {formatRs(stats.exceedInterest)}
            </strong>
          </div>
        </div>
      )}

      {/* TAB 4: RENEWAL & COMMITTEE TRAIL */}
      {tab === "renewals" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/60 space-y-2">
            <h4 className="font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 text-[11px]">
              <RefreshCw className="w-3.5 h-3.5 text-indigo-600" />
              Renewal History ({renewalHistory.length})
            </h4>
            {renewalHistory.length === 0 ? (
              <p className="text-slate-500">
                No renewals recorded yet. Current due date is the original term due date.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {renewalHistory.map((r: any, idx: number) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
                  >
                    <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300">
                      <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                      {formatNepaliDate(r.date)} &rarr; {formatNepaliDate(r.newDueDate)}
                    </span>
                    <span className="tabular-nums font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                      {formatRs(r.renewalAmount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/60 space-y-2">
            <h4 className="font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 text-[11px]">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              Approval &amp; Governance Trail
            </h4>
            <p className="text-slate-700 dark:text-slate-300">
              <span className="text-slate-500">Committee Approvers:</span>{" "}
              <strong>
                {(loan.approvedByIds || []).length > 0
                  ? loan.approvedByIds
                      .map((a: any) => (typeof a === "object" ? a.name : "Committee Approver"))
                      .join(", ")
                  : "Direct Disbursement"}
              </strong>
            </p>
            <p className="text-slate-700 dark:text-slate-300">
              <span className="text-slate-500">Disbursed / Verified By:</span>{" "}
              <strong>
                {typeof loan.verifiedById === "object"
                  ? loan.verifiedById?.name || "Admin"
                  : "Admin"}
              </strong>
            </p>
            {(loan.waivedAmount > 0 || loan.settledSnapshot?.waivedAmount > 0) && (
              <p className="text-amber-700 dark:text-amber-300">
                <span>Audited Waiver:</span>{" "}
                <strong>
                  {formatRs(loan.waivedAmount || loan.settledSnapshot?.waivedAmount)}
                </strong>
              </p>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: ALL MEMBER LOANS HISTORY */}
      {tab === "history" && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {allLoans.map((l: any) => (
            <div
              key={l._id}
              className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-white dark:bg-slate-900"
            >
              <div className="min-w-0">
                <p className="font-bold text-slate-900 dark:text-white truncate">
                  {formatRs(l.principalAmount)}
                  {l.reason ? ` — ${l.reason}` : ""}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {l.activatedAt
                    ? `Activated ${formatNepaliDate(l.activatedAt)}`
                    : `Requested ${formatNepaliDate(l.createdAt)}`}
                  {l.dueDate ? ` • Due ${formatNepaliDate(l.dueDate)}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <StatusBadge status={l.status} />
                <button
                  type="button"
                  onClick={() => onOpenLoan360(l._id)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 cursor-pointer"
                >
                  <History className="w-3 h-3" />
                  360°
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ProofViewerModal
        depositId={null}
        directUrl={proofUrl}
        title={proofTitle}
        onClose={() => setProofUrl(null)}
      />
    </div>
  );
}

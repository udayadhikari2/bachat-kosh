"use client";

import { useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { Loader2, CheckCircle2, RefreshCw, Wallet, Lock, Eye } from "lucide-react";
import { AppModal } from "@/components/ui/Modal";
import { ProofViewerModal } from "@/components/ui/ProofViewerModal";
import NepaliDatePicker from "@/components/dashboard/NepaliDatePicker";
import { formatRs } from "@/components/ui/Primitives";
import { formatNepaliDate } from "@/lib/domain/nepali-date";
import {
  allocateSettlementFunds,
  calculateLoanStats,
  resolveEffectiveRates,
  type LoanPaymentType,
  type RateRevisionLike,
} from "@/lib/domain/loan-math";
import { settleLoan } from "@/lib/actions/loan";

interface LoanSettleModalProps {
  loan: any;
  renewalPeriod?: number;
  renewalChargeRate?: number;
  rateHistory?: RateRevisionLike[];
  onClose: () => void;
  onSuccess: () => void;
}

export default function LoanSettleModal({
  loan,
  renewalPeriod = 180,
  renewalChargeRate = 0.5,
  rateHistory = [],
  onClose,
  onSuccess,
}: LoanSettleModalProps) {
  const { data: session } = useSession();
  const isPrimaryAdmin = (session?.user as { role?: string } | undefined)?.role === "ADMIN";

  const [effectiveDate, setEffectiveDate] = useState<Date>(new Date());
  const [cashInput, setCashInput] = useState<string>("");
  const [useAdvance, setUseAdvance] = useState(false);
  const [advanceToConsume, setAdvanceToConsume] = useState<string>("0");
  const [shouldRenew, setShouldRenew] = useState(false);
  const [isFullSettlement, setIsFullSettlement] = useState(false);
  const [waivedInput, setWaivedInput] = useState<string>("0");
  const [waiverReason, setWaiverReason] = useState("");
  const [surplusTarget, setSurplusTarget] = useState<"ADVANCE" | "ORGANIZATION">("ADVANCE");
  const [submitting, setSubmitting] = useState(false);
  const [pendingProofUrl, setPendingProofUrl] = useState<string | null>(null);

  const pendingPaymentWithProof = useMemo(
    () => (loan?.payments || []).find((p: any) => !p.verified && p.proof) || null,
    [loan]
  );

  const availableAdvance = Math.max(0, Number(loan?.userId?.advanceBalance) || 0);

  // Live piecewise cumulative stats synced to selected Settlement Date & rateHistory!
  const stats = useMemo(
    () =>
      calculateLoanStats(loan, effectiveDate, {
        defaultRenewalPeriod: renewalPeriod,
        rateHistory,
      }),
    [loan, effectiveDate, renewalPeriod, rateHistory]
  );

  const activeRenewalRate = useMemo(
    () =>
      resolveEffectiveRates(effectiveDate, rateHistory, {
        renewalChargeRate,
      }).renewalChargeRate,
    [effectiveDate, rateHistory, renewalChargeRate]
  );

  const newRenewalFee =
    shouldRenew && !isFullSettlement
      ? Math.ceil((stats.principalOutstanding * activeRenewalRate) / 100)
      : 0;

  const waivedAmount =
    isPrimaryAdmin && isFullSettlement ? Math.max(0, Math.ceil(Number(waivedInput) || 0)) : 0;

  const totalDue = Math.max(0, stats.outstandingAmount + newRenewalFee - waivedAmount);
  const cashNum = Math.max(0, Number(cashInput) || 0);
  const creditNum = useAdvance
    ? Math.min(availableAdvance, Math.max(0, Number(advanceToConsume) || 0))
    : 0;

  const allocations = useMemo(
    () =>
      allocateSettlementFunds({
        cashDeposit: cashNum,
        advanceToConsume: creditNum,
        stats,
        newRenewalFee,
        waivedAmount,
        surplusTarget,
      }),
    [cashNum, creditNum, stats, newRenewalFee, waivedAmount, surplusTarget]
  );

  const totalApplied =
    allocations.SERVICE_CHARGE +
    allocations.RENEWAL +
    allocations.PENALTY +
    allocations.INTEREST +
    allocations.PRINCIPAL +
    allocations.ADVANCE +
    allocations.ORGANIZATION;

  const handlePayoffFull = () => {
    setIsFullSettlement(true);
    setShouldRenew(false);
    const targetPayoff = Math.max(0, stats.outstandingAmount - waivedAmount);
    if (useAdvance && availableAdvance > 0) {
      const creditUsed = Math.min(availableAdvance, targetPayoff);
      setAdvanceToConsume(String(creditUsed));
      setCashInput(String(Math.max(0, targetPayoff - creditUsed)));
    } else {
      setCashInput(String(targetPayoff));
    }
  };

  const handlePayInterestAndFees = () => {
    setIsFullSettlement(false);
    const extras =
      stats.unpaidSC +
      stats.unpaidRenewal +
      newRenewalFee +
      stats.unpaidPenaltyInterest +
      stats.unpaidBaseInterest;
    if (useAdvance && availableAdvance > 0) {
      const creditUsed = Math.min(availableAdvance, extras);
      setAdvanceToConsume(String(creditUsed));
      setCashInput(String(Math.max(0, extras - creditUsed)));
    } else {
      setCashInput(String(extras));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (totalApplied <= 0) {
      toast.error("Enter a cash deposit or advance credit amount greater than zero.");
      return;
    }

    const entries: Array<{ type: LoanPaymentType; amount: number }> = (
      [
        ["SERVICE_CHARGE", allocations.SERVICE_CHARGE],
        ["RENEWAL", allocations.RENEWAL],
        ["PENALTY", allocations.PENALTY],
        ["INTEREST", allocations.INTEREST],
        ["PRINCIPAL", allocations.PRINCIPAL],
        ["ADVANCE", allocations.ADVANCE],
        ["ORGANIZATION", allocations.ORGANIZATION],
      ] as Array<[LoanPaymentType, number]>
    )
      .filter(([, amt]) => amt > 0)
      .map(([type, amount]) => ({ type, amount }));

    setSubmitting(true);
    try {
      const res = await settleLoan({
        loanId: loan._id,
        allocations: entries,
        useAdvance: creditNum,
        shouldRenew: shouldRenew && !isFullSettlement,
        renewalFee: newRenewalFee,
        isFullSettlement,
        waivedAmount,
        waiverReason: waiverReason.trim() || undefined,
        paymentDate: effectiveDate,
      });

      if (!res.success) {
        toast.error(res.error || "Settlement failed");
        return;
      }

      toast.success(
        isFullSettlement
          ? `Loan closed as of ${formatNepaliDate(effectiveDate)} with Rs. 0 pending.`
          : "Loan settlement recorded and ledger synced."
      );
      onSuccess();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppModal
      open={Boolean(loan)}
      onClose={onClose}
      title={`Settle Loan — ${loan?.userId?.name || "Member"}`}
      subtitle={`Account #${loan?.userId?.accountNumber || "N/A"} • Principal: ${formatRs(loan?.principalAmount)}`}
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {stats.pendingUnverifiedTotal > 0 && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
            <span>
              Member submitted an unverified payment of{" "}
              <strong>{formatRs(stats.pendingUnverifiedTotal)}</strong>. Confirming this settlement
              replaces the pending submission.
            </span>
            {pendingPaymentWithProof?.proof && (
              <button
                type="button"
                onClick={() => setPendingProofUrl(pendingPaymentWithProof.proof)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer shrink-0"
              >
                <Eye className="w-3.5 h-3.5" />
                View Member Receipt
              </button>
            )}
          </div>
        )}

        {/* Current Payoff Summary as of Effective Settlement Date */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500">Principal Due</p>
            <p className="text-base font-bold tabular-nums mt-0.5">
              {formatRs(stats.principalOutstanding)}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500">Interest ({stats.baseDays}d)</p>
            <p className="text-base font-bold tabular-nums mt-0.5 text-blue-600 dark:text-blue-400">
              {formatRs(stats.unpaidBaseInterest)}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500">Penalty / Fees</p>
            <p className="text-base font-bold tabular-nums mt-0.5 text-rose-600 dark:text-rose-400">
              {formatRs(
                stats.unpaidPenaltyInterest + stats.unpaidSC + stats.unpaidRenewal + newRenewalFee
              )}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
            <p className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
              Payoff ({formatNepaliDate(effectiveDate)})
            </p>
            <p className="text-base font-extrabold tabular-nums mt-0.5 text-emerald-800 dark:text-emerald-200">
              {formatRs(totalDue)}
            </p>
          </div>
        </div>

        {/* Piecewise Cumulative Rate Breakdown (Transparent audit whenever multiple segments exist) */}
        {stats.interestSegments.length > 0 && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
            <p className="font-bold text-slate-700 dark:text-slate-300">
              Cumulative Rate Schedule Breakdown ({stats.interestSegments.length} segment
              {stats.interestSegments.length > 1 ? "s" : ""})
            </p>
            <div className="space-y-1 max-h-28 overflow-y-auto">
              {stats.interestSegments.map((seg, i) => (
                <div key={i} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-600 dark:text-slate-400">
                    {formatNepaliDate(seg.fromDate)} → {formatNepaliDate(seg.toDate)} ({seg.days}d @{" "}
                    <strong className={seg.isPenalty ? "text-rose-600" : "text-blue-600"}>
                      {seg.rate}%{seg.isPenalty ? " pen" : ""}
                    </strong>{" "}
                    on {formatRs(seg.principal)})
                  </span>
                  <span className="tabular-nums font-semibold">
                    Rs. {seg.interestExact.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Date + Cash Input */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <NepaliDatePicker
            label="Actual Settlement Date (BS)"
            value={effectiveDate}
            onChange={setEffectiveDate}
            disableFuture
          />
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Cash Received (Rs.)
              </label>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={handlePayInterestAndFees}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Interest Only
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={handlePayoffFull}
                  className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Full Settlement
                </button>
              </div>
            </div>
            <input
              type="number"
              min="0"
              step="any"
              value={cashInput}
              onChange={(e) => setCashInput(e.target.value)}
              placeholder="0"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold tabular-nums"
            />
          </div>
        </div>

        {/* Full Settlement Lock Banner & Optional Audited Waiver */}
        <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-500/5 space-y-2.5">
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Lock className="w-4 h-4 text-emerald-600" />
              Close Loan as Full Settlement (Rs. 0 Pending After {formatNepaliDate(effectiveDate)})
            </span>
            <input
              type="checkbox"
              checked={isFullSettlement}
              onChange={(e) => {
                const checked = e.target.checked;
                setIsFullSettlement(checked);
                if (checked) {
                  setShouldRenew(false);
                } else {
                  setWaivedInput("0");
                }
              }}
              className="rounded border-slate-300 text-emerald-600"
            />
          </label>

          {isFullSettlement && isPrimaryAdmin && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Optional Rounding / Interest Waiver (Rs.)
                </label>
                <input
                  type="number"
                  min="0"
                  value={waivedInput}
                  onChange={(e) => setWaivedInput(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Waiver Note (Logged in AdminAudit)
                </label>
                <input
                  type="text"
                  value={waiverReason}
                  onChange={(e) => setWaiverReason(e.target.value)}
                  placeholder="e.g. Rounding waiver on full payoff"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
            </div>
          )}
        </div>

        {/* Apply Advance Credit + Renew Options */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Wallet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Apply Advance Credit
              </span>
              <input
                type="checkbox"
                disabled={availableAdvance <= 0}
                checked={useAdvance}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setUseAdvance(checked);
                  if (checked) {
                    setAdvanceToConsume(String(Math.min(availableAdvance, totalDue)));
                  } else {
                    setAdvanceToConsume("0");
                  }
                }}
                className="rounded border-slate-300 text-indigo-600"
              />
            </label>
            <p className="text-xs text-slate-500">
              Available wallet:{" "}
              <strong className="tabular-nums">{formatRs(availableAdvance)}</strong>
            </p>
            {useAdvance && availableAdvance > 0 && (
              <input
                type="number"
                min="0"
                max={availableAdvance}
                value={advanceToConsume}
                onChange={(e) => setAdvanceToConsume(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
              />
            )}
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <RefreshCw className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Renew Loan (+{renewalPeriod}d)
              </span>
              <input
                type="checkbox"
                disabled={isFullSettlement}
                checked={shouldRenew && !isFullSettlement}
                onChange={(e) => setShouldRenew(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600"
              />
            </label>
            <p className="text-xs text-slate-500">
              Renewal fee ({activeRenewalRate}%):{" "}
              <strong className="tabular-nums">{formatRs(newRenewalFee)}</strong>
            </p>
          </div>
        </div>

        {/* Live Priority Allocation Breakdown */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between font-bold text-slate-900 dark:text-white pb-1.5 border-b border-slate-200 dark:border-slate-800">
            <span>Auto-Allocation Breakdown</span>
            <span className="tabular-nums">Total Applied: {formatRs(totalApplied)}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div>
              Service Charge:{" "}
              <strong className="tabular-nums">{formatRs(allocations.SERVICE_CHARGE)}</strong>
            </div>
            <div>
              Renewal Fee: <strong className="tabular-nums">{formatRs(allocations.RENEWAL)}</strong>
            </div>
            <div>
              Penalty: <strong className="tabular-nums">{formatRs(allocations.PENALTY)}</strong>
            </div>
            <div>
              Interest: <strong className="tabular-nums">{formatRs(allocations.INTEREST)}</strong>
            </div>
            <div>
              Principal: <strong className="tabular-nums">{formatRs(allocations.PRINCIPAL)}</strong>
            </div>
            {(allocations.ADVANCE > 0 || allocations.ORGANIZATION > 0) && (
              <div className="text-indigo-600 dark:text-indigo-400">
                Surplus:{" "}
                <strong className="tabular-nums">
                  {formatRs(allocations.ADVANCE + allocations.ORGANIZATION)}
                </strong>
              </div>
            )}
          </div>
          {(allocations.ADVANCE > 0 || allocations.ORGANIZATION > 0) && (
            <div className="pt-2 flex items-center gap-3">
              <span className="text-slate-500">Route surplus to:</span>
              <select
                value={surplusTarget}
                onChange={(e) => setSurplusTarget(e.target.value as "ADVANCE" | "ORGANIZATION")}
                className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
              >
                <option value="ADVANCE">Member Advance Wallet</option>
                <option value="ORGANIZATION">Organization Misc Revenue</option>
              </select>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || totalApplied <= 0}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            {isFullSettlement ? "Confirm Full Settlement" : "Confirm Settlement"}
          </button>
        </div>
      </form>
      <ProofViewerModal
        depositId={null}
        directUrl={pendingProofUrl}
        title={`Member Repayment Receipt — ${loan?.userId?.name || "Member"}`}
        onClose={() => setPendingProofUrl(null)}
      />
    </AppModal>
  );
}

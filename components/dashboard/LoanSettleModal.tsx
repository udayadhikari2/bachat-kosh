"use client";

import { useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import {
  Loader2,
  CheckCircle2,
  RefreshCw,
  Wallet,
  Lock,
  Eye,
  CalendarClock,
  XCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  HandCoins,
  Receipt,
} from "lucide-react";
import { AppModal } from "@/components/ui/Modal";
import { ProofViewerModal } from "@/components/ui/ProofViewerModal";
import { MemberAvatar } from "@/components/ui/MemberAvatar";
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
import { rejectPendingLoanRepayment, settleLoan } from "@/lib/actions/loan";

interface LoanSettleModalProps {
  loan: any;
  renewalPeriod?: number;
  renewalChargeRate?: number;
  rateHistory?: RateRevisionLike[];
  onClose: () => void;
  onSuccess: () => void;
}

type SettlePreset = "INTEREST_ONLY" | "RENEWAL" | "CUSTOM" | "FULL_SETTLEMENT";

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
  const [preset, setPreset] = useState<SettlePreset>("CUSTOM");
  const [cashInput, setCashInput] = useState<string>("");
  const [useAdvance, setUseAdvance] = useState(false);
  const [advanceToConsume, setAdvanceToConsume] = useState<string>("0");
  const [shouldRenew, setShouldRenew] = useState(false);
  const [isFullSettlement, setIsFullSettlement] = useState(false);
  const [waivedInput, setWaivedInput] = useState<string>("0");
  const [waiverReason, setWaiverReason] = useState("");
  const [surplusTarget, setSurplusTarget] = useState<"ADVANCE" | "ORGANIZATION">("ADVANCE");
  const [showSchedule, setShowSchedule] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [pendingProofUrl, setPendingProofUrl] = useState<string | null>(null);
  const [rejectingOpen, setRejectingOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejecting, setRejecting] = useState(false);

  const availableAdvance = Math.max(0, Number(loan?.userId?.advanceBalance) || 0);

  const pendingSubmissions = useMemo(
    () => (loan?.payments || []).filter((p: any) => p.verified !== true),
    [loan]
  );

  // Live piecewise cumulative stats synced to selected Settlement Date & rateHistory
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

  const estRenewalFee = Math.ceil((stats.principalOutstanding * activeRenewalRate) / 100);
  const newRenewalFee = shouldRenew && !isFullSettlement ? estRenewalFee : 0;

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

  const extrasOnlyAmount =
    stats.unpaidSC +
    stats.unpaidRenewal +
    stats.unpaidPenaltyInterest +
    stats.unpaidBaseInterest;

  const requiredForRenewal = extrasOnlyAmount + newRenewalFee;

  const renewalConditionsMet =
    shouldRenew &&
    !isFullSettlement &&
    allocations.SERVICE_CHARGE >= stats.unpaidSC &&
    allocations.PENALTY >= stats.unpaidPenaltyInterest &&
    allocations.INTEREST >= stats.unpaidBaseInterest &&
    allocations.RENEWAL >= stats.unpaidRenewal + newRenewalFee;

  const projectedNewDueDate = useMemo(() => {
    const prevDue = loan?.dueDate ? new Date(loan.dueDate) : effectiveDate;
    const base = prevDue.getTime() > effectiveDate.getTime() ? prevDue : effectiveDate;
    return new Date(base.getTime() + renewalPeriod * 24 * 60 * 60 * 1000);
  }, [loan?.dueDate, effectiveDate, renewalPeriod]);

  const projectedPrincipalAfter = Math.max(0, stats.principalOutstanding - allocations.PRINCIPAL);

  const fillAmount = (target: number) => {
    if (useAdvance && availableAdvance > 0) {
      const creditUsed = Math.min(availableAdvance, target);
      setAdvanceToConsume(String(creditUsed));
      setCashInput(String(Math.max(0, target - creditUsed)));
    } else {
      setCashInput(String(target));
    }
  };

  const applyPreset = (next: SettlePreset) => {
    setPreset(next);
    if (next === "INTEREST_ONLY") {
      setIsFullSettlement(false);
      setShouldRenew(false);
      fillAmount(extrasOnlyAmount);
    } else if (next === "RENEWAL") {
      setIsFullSettlement(false);
      setShouldRenew(true);
      fillAmount(extrasOnlyAmount + estRenewalFee);
    } else if (next === "FULL_SETTLEMENT") {
      setIsFullSettlement(true);
      setShouldRenew(false);
      fillAmount(Math.max(0, stats.outstandingAmount - waivedAmount));
    } else {
      setIsFullSettlement(false);
      setShouldRenew(false);
    }
  };

  const handleLoadMemberSubmission = (sub: any) => {
    setCashInput(String(sub.amount || 0));
    if (sub.intendedAction === "RENEWAL") {
      setPreset("RENEWAL");
      setIsFullSettlement(false);
      setShouldRenew(true);
    } else if (sub.intendedAction === "FULL_SETTLEMENT") {
      setPreset("FULL_SETTLEMENT");
      setShouldRenew(false);
      setIsFullSettlement(true);
    } else if (sub.intendedAction === "INTEREST_ONLY") {
      setPreset("INTEREST_ONLY");
      setShouldRenew(false);
      setIsFullSettlement(false);
    } else {
      setPreset("CUSTOM");
    }
    toast.success(`Loaded member submitted amount (${formatRs(sub.amount)}).`);
  };

  const handleRejectPending = async () => {
    setRejecting(true);
    try {
      const res = await rejectPendingLoanRepayment({
        loanId: loan._id,
        reason: rejectReason.trim() || undefined,
      });
      if (!res.success) {
        toast.error(res.error || "Could not reject repayment submission");
        return;
      }
      toast.success("Member repayment receipt rejected and member notified.");
      setRejectingOpen(false);
      setRejectReason("");
      onSuccess();
      onClose();
    } finally {
      setRejecting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (totalApplied <= 0) {
      toast.error("Enter a cash deposit or advance credit amount greater than zero.");
      return;
    }
    if (shouldRenew && !isFullSettlement && !renewalConditionsMet) {
      toast.error(
        `Renewal requires paying all interest, penalties, and renewal fee (${formatRs(requiredForRenewal)}). Switch to Interest Only to keep the current duration unchanged.`
      );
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
          : shouldRenew
            ? `Loan renewed (+${renewalPeriod}d) with renewal fee paid.`
            : "Loan payment verified (original loan duration unchanged)."
      );
      onSuccess();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const allocationRows = [
    { label: "1. Service Charge", due: stats.unpaidSC, paid: allocations.SERVICE_CHARGE },
    {
      label: "2. Renewal Fee",
      due: stats.unpaidRenewal + newRenewalFee,
      paid: allocations.RENEWAL,
    },
    { label: "3. Overdue Penalty", due: stats.unpaidPenaltyInterest, paid: allocations.PENALTY },
    {
      label: `4. Base Interest (${stats.baseDays}d)`,
      due: stats.unpaidBaseInterest,
      paid: allocations.INTEREST,
    },
    { label: "5. Loan Principal", due: stats.principalOutstanding, paid: allocations.PRINCIPAL },
  ];

  return (
    <AppModal
      open={Boolean(loan)}
      onClose={onClose}
      title="Loan Settlement & Renewal Desk"
      subtitle={`Loan #${String(loan?._id || "").slice(-6).toUpperCase()} • Original Principal: ${formatRs(loan?.principalAmount)}`}
      maxWidth="max-w-5xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Clean Borrower Identity Strip */}
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <MemberAvatar
              src={loan?.userId?.profileImage}
              name={loan?.userId?.name}
              accountNumber={loan?.userId?.accountNumber}
              size="lg"
            />
            <div className="min-w-0">
              <p className="text-base font-bold text-slate-900 dark:text-white truncate">
                {loan?.userId?.name || "Member"}{" "}
                <span className="text-xs font-medium text-slate-500">
                  (#{loan?.userId?.accountNumber || "N/A"})
                </span>
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Due Date:{" "}
                <strong
                  className={
                    stats.isOverdue
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-slate-700 dark:text-slate-200"
                  }
                >
                  {formatNepaliDate(loan?.dueDate)}
                </strong>{" "}
                •{" "}
                {stats.daysRemaining < 0
                  ? `Overdue by ${Math.abs(stats.daysRemaining)}d`
                  : `${stats.daysRemaining}d remaining`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                Principal Left
              </span>
              <strong className="text-sm tabular-nums text-slate-900 dark:text-white">
                {formatRs(stats.principalOutstanding)}
              </strong>
            </div>
            <div className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                Interest &amp; Fees
              </span>
              <strong className="text-sm tabular-nums text-blue-600 dark:text-blue-400">
                {formatRs(extrasOnlyAmount)}
              </strong>
            </div>
            <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30">
              <span className="text-emerald-700 dark:text-emerald-300 block text-[10px] uppercase font-bold">
                Full Payoff
              </span>
              <strong className="text-sm tabular-nums text-emerald-800 dark:text-emerald-200">
                {formatRs(totalDue)}
              </strong>
            </div>
          </div>
        </div>

        {/* Pending Member Repayment Proof Banner (when present) */}
        {pendingSubmissions.length > 0 && (
          <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-2.5 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold flex items-center gap-1.5 text-sm">
                <Receipt className="w-4 h-4 text-amber-600" />
                Member Uploaded Repayment Proof ({formatRs(stats.pendingUnverifiedTotal)} pending)
              </span>
              <button
                type="button"
                onClick={() => setRejectingOpen((v) => !v)}
                className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-semibold hover:underline cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                {rejectingOpen ? "Cancel Reject" : "Reject Receipt"}
              </button>
            </div>

            <div className="space-y-2">
              {pendingSubmissions.map((sub: any, idx: number) => (
                <div
                  key={sub._id || idx}
                  className="p-3 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-amber-200/70 dark:border-amber-500/20 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-slate-900 dark:text-white tabular-nums">
                      {formatRs(sub.amount)}{" "}
                      <span className="text-xs font-normal text-slate-500">
                        • {formatNepaliDate(sub.date)}
                      </span>
                    </p>
                    {sub.remarks && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        {sub.remarks}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {sub.proof && (
                      <button
                        type="button"
                        onClick={() => setPendingProofUrl(sub.proof)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        View Receipt
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleLoadMemberSubmission(sub)}
                      className="px-3 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold hover:bg-emerald-100 cursor-pointer"
                    >
                      Auto-Fill Amount
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {rejectingOpen && (
              <div className="pt-2 border-t border-amber-200 dark:border-amber-500/30 flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Reason for rejecting screenshot (e.g. blurry or amount mismatch)"
                  className="flex-1 px-3 py-2 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  disabled={rejecting}
                  onClick={handleRejectPending}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {rejecting ? "Rejecting..." : "Confirm Reject"}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Spacious 2-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Clear Step-by-Step Controls */}
          <div className="lg:col-span-7 space-y-5">
            {/* Step 1: Settlement Mode Selector */}
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Step 1 • Select Payment Action
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(
                  [
                    {
                      id: "INTEREST_ONLY" as const,
                      title: "Interest Only",
                      desc: `Pay ${formatRs(extrasOnlyAmount)} • Keeps current due date`,
                      tone: "blue",
                    },
                    {
                      id: "RENEWAL" as const,
                      title: `Interest + Renew (+${renewalPeriod}d)`,
                      desc: `Pay ${formatRs(extrasOnlyAmount + estRenewalFee)} (incl. ${formatRs(estRenewalFee)} fee)`,
                      tone: "indigo",
                    },
                    {
                      id: "CUSTOM" as const,
                      title: "Custom / Partial Principal",
                      desc: "Enter any custom cash or advance amount",
                      tone: "slate",
                    },
                    {
                      id: "FULL_SETTLEMENT" as const,
                      title: "Full Payoff & Close Loan",
                      desc: `Pay ${formatRs(Math.max(0, stats.outstandingAmount - waivedAmount))} • Locks at Rs. 0`,
                      tone: "emerald",
                    },
                  ] as const
                ).map((opt) => {
                  const active = preset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => applyPreset(opt.id)}
                      className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                        active
                          ? "border-emerald-500 ring-2 ring-emerald-500/20 bg-emerald-50/60 dark:bg-emerald-500/15"
                          : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700"
                      }`}
                    >
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {opt.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Settlement Date & Amount */}
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Step 2 • Settlement Date &amp; Payment Source
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <NepaliDatePicker
                  label="Actual Settlement Date (BS / AD)"
                  value={effectiveDate}
                  onChange={setEffectiveDate}
                  disableFuture
                />
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Cash / Bank Received (Rs.)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={cashInput}
                    onChange={(e) => setCashInput(e.target.value)}
                    placeholder="Enter amount received"
                    className="w-full h-[54px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-lg font-extrabold tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </div>
              </div>

              {/* Advance Wallet + Renew / Close Fine Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/60 space-y-2">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                      <Wallet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      Use Advance Credit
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
                    Wallet balance:{" "}
                    <strong className="tabular-nums text-slate-800 dark:text-slate-200">
                      {formatRs(availableAdvance)}
                    </strong>
                  </p>
                  {useAdvance && availableAdvance > 0 && (
                    <input
                      type="number"
                      min="0"
                      max={availableAdvance}
                      value={advanceToConsume}
                      onChange={(e) => setAdvanceToConsume(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold tabular-nums"
                    />
                  )}
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/60 space-y-2">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                      <RefreshCw className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      Extend Due Date (+{renewalPeriod}d)
                    </span>
                    <input
                      type="checkbox"
                      disabled={isFullSettlement}
                      checked={shouldRenew && !isFullSettlement}
                      onChange={(e) => {
                        const c = e.target.checked;
                        setShouldRenew(c);
                        if (c) setPreset("RENEWAL");
                      }}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                  </label>
                  <p className="text-xs text-slate-500">
                    Renewal fee ({activeRenewalRate}%):{" "}
                    <strong className="tabular-nums text-slate-800 dark:text-slate-200">
                      {formatRs(estRenewalFee)}
                    </strong>
                  </p>
                </div>
              </div>

              {/* Optional Primary Admin Waiver on Full Settlement */}
              {isFullSettlement && isPrimaryAdmin && (
                <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-500/10 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Optional Rounding / Interest Waiver (Rs.)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={waivedInput}
                      onChange={(e) => setWaivedInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Waiver Note (Logged in Audit Trail)
                    </label>
                    <input
                      type="text"
                      value={waiverReason}
                      onChange={(e) => setWaiverReason(e.target.value)}
                      placeholder="e.g. Rounding waiver on full payoff"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible Piecewise Rate Schedule (Clean & Out of the Way) */}
            {stats.interestSegments.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowSchedule((v) => !v)}
                  className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-950 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <span>
                    Daily Interest Calculation Schedule ({stats.interestSegments.length} segment
                    {stats.interestSegments.length > 1 ? "s" : ""})
                  </span>
                  {showSchedule ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
                {showSchedule && (
                  <div className="p-3 bg-white dark:bg-slate-900 space-y-1.5 max-h-40 overflow-y-auto text-[11px]">
                    {stats.interestSegments.map((seg, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between gap-2 py-1 border-b last:border-b-0 border-slate-100 dark:border-slate-800"
                      >
                        <span className="text-slate-600 dark:text-slate-400">
                          {formatNepaliDate(seg.fromDate, { includeAd: false })} &rarr;{" "}
                          {formatNepaliDate(seg.toDate, { includeAd: false })} ({seg.days}d @{" "}
                          <strong className={seg.isPenalty ? "text-rose-600" : "text-blue-600"}>
                            {seg.rate}%{seg.isPenalty ? " pen" : ""}
                          </strong>{" "}
                          on {formatRs(seg.principal)})
                        </span>
                        <span className="tabular-nums font-semibold shrink-0">
                          Rs. {seg.interestExact.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: Live Allocation Receipt & Outcome Preview */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <HandCoins className="w-4 h-4 text-emerald-600" />
                  Live Payment Allocation
                </h3>
                <span className="text-xs font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
                  {formatRs(totalApplied)}
                </span>
              </div>

              <div className="space-y-2 text-xs">
                {allocationRows.map((r) => (
                  <div
                    key={r.label}
                    className="flex items-center justify-between py-1.5 border-b border-slate-200/70 dark:border-slate-800/70 last:border-b-0"
                  >
                    <div>
                      <p className="font-medium text-slate-700 dark:text-slate-300">{r.label}</p>
                      <p className="text-[10px] text-slate-400 tabular-nums">
                        Due: {formatRs(r.due)}
                      </p>
                    </div>
                    <span
                      className={`text-sm font-bold tabular-nums ${
                        r.paid > 0
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-slate-400"
                      }`}
                    >
                      {formatRs(r.paid)}
                    </span>
                  </div>
                ))}

                {(allocations.ADVANCE > 0 || allocations.ORGANIZATION > 0) && (
                  <div className="pt-2 space-y-2 border-t border-indigo-200 dark:border-indigo-500/30">
                    <div className="flex items-center justify-between text-indigo-700 dark:text-indigo-300 font-bold">
                      <span>Surplus Amount</span>
                      <span className="tabular-nums">
                        {formatRs(allocations.ADVANCE + allocations.ORGANIZATION)}
                      </span>
                    </div>
                    <select
                      value={surplusTarget}
                      onChange={(e) =>
                        setSurplusTarget(e.target.value as "ADVANCE" | "ORGANIZATION")
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                    >
                      <option value="ADVANCE">Credit to Member Advance Wallet</option>
                      <option value="ORGANIZATION">Record as Organization Misc Income</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Outcome After Saving */}
              <div
                className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                  isFullSettlement
                    ? "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-200"
                    : shouldRenew && !renewalConditionsMet
                      ? "bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-900 dark:text-rose-200"
                      : shouldRenew
                        ? "bg-indigo-50 dark:bg-indigo-500/10 border-indigo-200 dark:border-indigo-500/30 text-indigo-900 dark:text-indigo-200"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
                }`}
              >
                <p className="font-bold flex items-center gap-1.5">
                  {isFullSettlement ? (
                    <>
                      <Lock className="w-3.5 h-3.5 text-emerald-600" />
                      Loan Closes &amp; Locks at Rs. 0
                    </>
                  ) : shouldRenew && !renewalConditionsMet ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                      Need {formatRs(requiredForRenewal)} to Renew
                    </>
                  ) : shouldRenew ? (
                    <>
                      <CalendarClock className="w-3.5 h-3.5 text-indigo-600" />
                      Due Date Extends (+{renewalPeriod} Days)
                    </>
                  ) : (
                    <>
                      <CalendarClock className="w-3.5 h-3.5 text-slate-500" />
                      Duration Unchanged (No Renewal Fee)
                    </>
                  )}
                </p>

                <div className="flex items-center justify-between pt-1">
                  <span className="opacity-80">Principal After Payment:</span>
                  <strong className="tabular-nums">
                    {isFullSettlement ? "Rs. 0 (Closed)" : formatRs(projectedPrincipalAfter)}
                  </strong>
                </div>
                {!isFullSettlement && (
                  <div className="flex items-center justify-between">
                    <span className="opacity-80">Due Date After:</span>
                    <strong className="text-right">
                      {shouldRenew && renewalConditionsMet
                        ? formatNepaliDate(projectedNewDueDate, { includeAd: false })
                        : formatNepaliDate(loan?.dueDate, { includeAd: false })}
                    </strong>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="submit"
                  disabled={
                    submitting ||
                    totalApplied <= 0 ||
                    (shouldRenew && !isFullSettlement && !renewalConditionsMet)
                  }
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-xs inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  {isFullSettlement
                    ? "Confirm Full Settlement & Close"
                    : shouldRenew
                      ? "Confirm Payment & Renew Loan"
                      : "Confirm Payment (Keep Duration)"}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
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

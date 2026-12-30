"use client";

import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  Plus,
  Upload,
  Loader2,
  Landmark,
  Copy,
  Check,
  Eye,
  Trash2,
  X,
} from "lucide-react";
import { StatusBadge, EmptyState, formatRs } from "@/components/ui/Primitives";
import { AppModal } from "@/components/ui/Modal";
import { ProofViewerModal } from "@/components/ui/ProofViewerModal";
import Loan360Drawer from "@/components/dashboard/Loan360Drawer";
import MemberLoan360Summary from "@/components/dashboard/member/MemberLoan360Summary";
import { formatNepaliDate } from "@/lib/domain/nepali-date";
import { calculateLoanStats, resolveEffectiveRates } from "@/lib/domain/loan-math";
import { compressImageFile } from "@/lib/utils/compress-image";
import {
  cancelPendingLoanRepayment,
  createLoanRequest,
  submitLoanRepaymentRequest,
} from "@/lib/actions/loan";

type RepaymentIntent = "INTEREST_ONLY" | "RENEWAL" | "PARTIAL" | "FULL_SETTLEMENT";

export default function MemberLoansTab({
  memberData,
  organization,
  onRefresh,
}: {
  memberData: any;
  organization: any;
  onRefresh: () => void;
}) {
  const user = memberData?.user;
  const loans = memberData?.loans || [];
  const renewalPeriod = organization?.config?.renewalPeriod || 180;
  const rateHistory = organization?.rateHistory || [];

  const [applyOpen, setApplyOpen] = useState(false);
  const [applyAmount, setApplyAmount] = useState("");
  const [applyReason, setApplyReason] = useState("");
  const [applying, setApplying] = useState(false);

  const [repayLoan, setRepayLoan] = useState<any | null>(null);
  const [repayIntent, setRepayIntent] = useState<RepaymentIntent>("INTEREST_ONLY");
  const [repayAmount, setRepayAmount] = useState("");
  const [repayRemarks, setRepayRemarks] = useState("");
  const [repayProof, setRepayProof] = useState("");
  const [repayLocalPreview, setRepayLocalPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [repaying, setRepaying] = useState(false);
  const [copiedAcc, setCopiedAcc] = useState(false);

  const [loan360Id, setLoan360Id] = useState<string | null>(null);
  const [viewProofUrl, setViewProofUrl] = useState<string | null>(null);
  const [cancelingId, setCancelingId] = useState<string | null>(null);

  const liveRates = useMemo(
    () => resolveEffectiveRates(new Date(), rateHistory, organization?.config || {}),
    [rateHistory, organization?.config]
  );
  const activeInterestRate = liveRates.interestRate;
  const activePenaltyRate = liveRates.penaltyRate;
  const activeServiceChargeRate = liveRates.serviceChargeRate;
  const activeRenewalRate = liveRates.renewalChargeRate;

  const applyPrincipalNum = Math.max(0, Number(applyAmount) || 0);
  const applyEstServiceCharge = Math.ceil((applyPrincipalNum * activeServiceChargeRate) / 100);
  const applyEstRenewalFee = Math.ceil((applyPrincipalNum * activeRenewalRate) / 100);
  const applyEstMonthlyInterest = Math.ceil((applyPrincipalNum * activeInterestRate * 30) / 36500);

  const enrichedLoans = useMemo(
    () =>
      loans.map((l: any) => ({
        ...l,
        stats: calculateLoanStats(l, undefined, {
          defaultRenewalPeriod: renewalPeriod,
          rateHistory,
        }),
      })),
    [loans, renewalPeriod, rateHistory]
  );

  const activeLoans = enrichedLoans.filter(
    (l: any) => l.status === "ACTIVE" || l.status === "OVERDUE"
  );
  const otherLoans = enrichedLoans.filter(
    (l: any) => l.status !== "ACTIVE" && l.status !== "OVERDUE"
  );

  const openRepayModal = (loan: any) => {
    const st = loan.stats;
    const interestAndFees =
      (st?.unpaidSC || 0) +
      (st?.unpaidRenewal || 0) +
      (st?.unpaidPenaltyInterest || 0) +
      (st?.unpaidBaseInterest || 0);
    setRepayLoan(loan);
    if (interestAndFees > 0) {
      setRepayIntent("INTEREST_ONLY");
      setRepayAmount(String(interestAndFees));
    } else {
      setRepayIntent("FULL_SETTLEMENT");
      setRepayAmount(String(st?.outstandingAmount || 0));
    }
    setRepayRemarks("");
    setRepayProof("");
    setRepayLocalPreview(null);
  };

  const selectIntent = (intent: RepaymentIntent) => {
    if (!repayLoan) return;
    setRepayIntent(intent);
    const st = repayLoan.stats;
    const extras =
      (st?.unpaidSC || 0) +
      (st?.unpaidRenewal || 0) +
      (st?.unpaidPenaltyInterest || 0) +
      (st?.unpaidBaseInterest || 0);
    const renFee = Math.ceil(((st?.principalOutstanding || 0) * activeRenewalRate) / 100);

    if (intent === "INTEREST_ONLY") {
      setRepayAmount(String(extras));
    } else if (intent === "RENEWAL") {
      setRepayAmount(String(extras + renFee));
    } else if (intent === "FULL_SETTLEMENT") {
      setRepayAmount(String(st?.outstandingAmount || 0));
    }
  };

  const handleCopyAccount = async () => {
    const accNo = organization?.bankDetails?.accountNo;
    if (!accNo) return;
    try {
      await navigator.clipboard.writeText(accNo);
      setCopiedAcc(true);
      toast.success("Bank account number copied.");
      setTimeout(() => setCopiedAcc(false), 2000);
    } catch {
      toast.error("Could not copy account number.");
    }
  };

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setApplying(true);
    try {
      const res = await createLoanRequest({
        userId: user._id,
        organizationId: organization?._id || user.organizationId,
        principalAmount: Number(applyAmount) || 0,
        reason: applyReason,
      });
      if (!res.success) {
        toast.error(res.error || "Application failed");
        return;
      }
      toast.success("Loan application submitted for committee approval.");
      setApplyOpen(false);
      setApplyAmount("");
      setApplyReason("");
      onRefresh();
    } finally {
      setApplying(false);
    }
  };

  const handleUploadRepayProof = async (rawFile: File) => {
    setUploading(true);
    const previewUrl = URL.createObjectURL(rawFile);
    setRepayLocalPreview(previewUrl);
    try {
      const compressed = await compressImageFile(rawFile, { maxDimension: 1400, quality: 0.82 });
      const fd = new FormData();
      fd.append("file", compressed);
      fd.append("category", "proofs");
      const res = await fetch("/api/v1/uploads", {
        method: "POST",
        body: fd,
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.url) {
        setRepayLocalPreview(null);
        setRepayProof("");
        toast.error(json?.error || `Upload failed (${res.status}). Try a smaller image.`);
        return;
      }
      setRepayProof(json.url);
      toast.success("Payment screenshot attached successfully.");
    } catch {
      setRepayLocalPreview(null);
      setRepayProof("");
      toast.error("Network error while uploading screenshot. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  const handleRepaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayLoan) return;
    if (!repayProof) {
      toast.error("Please attach your payment receipt screenshot first.");
      return;
    }
    setRepaying(true);
    try {
      const res = await submitLoanRepaymentRequest({
        loanId: repayLoan._id,
        amount: Number(repayAmount) || 0,
        proof: repayProof,
        intendedAction: repayIntent,
        remarks: repayRemarks.trim() || undefined,
      });
      if (!res.success) {
        toast.error(res.error || "Submission failed");
        return;
      }
      toast.success("Repayment screenshot submitted! Admin can now review and approve it.");
      setRepayLoan(null);
      setRepayAmount("");
      setRepayRemarks("");
      setRepayProof("");
      setRepayLocalPreview(null);
      onRefresh();
    } finally {
      setRepaying(false);
    }
  };

  const handleCancelPending = async (loanId: string, paymentId: string) => {
    setCancelingId(paymentId);
    try {
      const res = await cancelPendingLoanRepayment({ loanId, paymentId });
      if (!res.success) {
        toast.error(res.error || "Could not cancel pending payment");
        return;
      }
      toast.success("Pending repayment submission cancelled.");
      onRefresh();
    } finally {
      setCancelingId(null);
    }
  };

  const repayEstRenewalFee = repayLoan
    ? Math.ceil(((repayLoan.stats?.principalOutstanding || 0) * activeRenewalRate) / 100)
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">My Loans</h1>
          <p className="text-xs text-slate-500">
            Live cooperative loan terms, renewal countdown, and full repayment history
          </p>
        </div>
        <button
          type="button"
          onClick={() => setApplyOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Apply for Loan
        </button>
      </div>

      {/* Clear Cooperative Loan Rate & Fee Policy Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        <div className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs">
          <p className="text-[11px] font-medium text-slate-500">Base Interest Rate</p>
          <p className="text-base font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
            {activeInterestRate}% <span className="text-xs font-normal text-slate-400">p.a.</span>
          </p>
        </div>
        <div className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs">
          <p className="text-[11px] font-medium text-slate-500">Overdue Penalty</p>
          <p className="text-base font-extrabold text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
            {activePenaltyRate}% <span className="text-xs font-normal text-slate-400">p.a.</span>
          </p>
        </div>
        <div className="p-3 rounded-2xl border border-emerald-200/80 dark:border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-500/10 shadow-2xs">
          <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            Service Charge Rate
          </p>
          <p className="text-base font-extrabold text-emerald-800 dark:text-emerald-200 tabular-nums mt-0.5">
            {activeServiceChargeRate}%{" "}
            <span className="text-[11px] font-normal opacity-80">on loan</span>
          </p>
        </div>
        <div className="p-3 rounded-2xl border border-indigo-200/80 dark:border-indigo-500/30 bg-indigo-50/40 dark:bg-indigo-500/10 shadow-2xs">
          <p className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
            Renewal Fee Rate
          </p>
          <p className="text-base font-extrabold text-indigo-800 dark:text-indigo-200 tabular-nums mt-0.5">
            {activeRenewalRate}%{" "}
            <span className="text-[11px] font-normal opacity-80">per renewal</span>
          </p>
        </div>
        <div className="col-span-2 sm:col-span-1 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs">
          <p className="text-[11px] font-medium text-slate-500">Loan Term / Cycle</p>
          <p className="text-base font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
            {renewalPeriod} <span className="text-xs font-normal text-slate-400">days</span>
          </p>
        </div>
      </div>

      {/* Active Loans with Live Renewal Countdown & Inline Full 360° History */}
      {activeLoans.length > 0 ? (
        <div className="space-y-4">
          {activeLoans.map((loan: any) => {
            const st = loan.stats;
            const pendingPayments = (loan.payments || []).filter((p: any) => p.verified !== true);
            return (
              <div key={loan._id} className="space-y-3">
                <MemberLoan360Summary
                  loan={loan}
                  stats={st}
                  allLoans={enrichedLoans}
                  organization={organization}
                  onOpenLoan360={(id) => setLoan360Id(id)}
                  onPayClick={(l) => openRepayModal(l)}
                  showManageLink={false}
                />

                {/* Pending Member Submissions List (with Receipt Viewer & Cancel!) */}
                {pendingPayments.length > 0 && (
                  <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-2 text-xs text-amber-900 dark:text-amber-200">
                    <p className="font-bold">
                      Pending Verification ({formatRs(st.pendingUnverifiedTotal)} awaiting admin
                      approval — interest continues until verified)
                    </p>
                    <div className="space-y-1.5">
                      {pendingPayments.map((p: any, idx: number) => (
                        <div
                          key={p._id || idx}
                          className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-amber-200/70 dark:border-amber-500/20"
                        >
                          <div className="min-w-0">
                            <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                              {formatRs(p.amount)}
                            </span>
                            <span className="text-slate-500 ml-2">
                              {formatNepaliDate(p.date)}
                            </span>
                            {p.remarks && (
                              <span className="block text-[11px] text-slate-600 dark:text-slate-400 truncate">
                                {p.remarks}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {p.proof && (
                              <button
                                type="button"
                                onClick={() => setViewProofUrl(p.proof)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-blue-200 dark:border-blue-500/30 text-blue-600 dark:text-blue-400 font-semibold hover:bg-blue-50 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Receipt
                              </button>
                            )}
                            {p._id && (
                              <button
                                type="button"
                                disabled={cancelingId === p._id}
                                onClick={() => handleCancelPending(loan._id, p._id)}
                                title="Cancel pending submission"
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <EmptyState
            title="No active loans"
            description="Apply for a cooperative loan anytime and track approvals in real time."
          />
        </div>
      )}

      {/* Applications & Completed History */}
      {otherLoans.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Applications &amp; Completed History
            </h2>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {otherLoans.map((l: any) => (
              <div key={l._id} className="px-6 py-4 flex items-center justify-between gap-4 text-sm">
                <div>
                  <p className="font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatRs(l.principalAmount)} — <span className="font-normal">{l.reason}</span>
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Requested {formatNepaliDate(l.createdAt)}
                    {l.interestRate !== undefined ? ` • Interest ${l.interestRate}%` : ""}
                    {l.serviceCharge !== undefined ? ` • Service Fee ${l.serviceCharge}%` : ""}
                    {l.completedAt ? ` • Settled ${formatNepaliDate(l.completedAt)}` : ""}
                    {l.status === "PENDING"
                      ? ` • Approvals: ${l.approvedByIds?.length || 0}/2`
                      : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLoan360Id(l._id)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 cursor-pointer"
                  >
                    Statement
                  </button>
                  <StatusBadge status={l.status} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Apply Loan Modal */}
      <AppModal open={applyOpen} onClose={() => setApplyOpen(false)} title="Apply for Loan">
        <form onSubmit={handleApply} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">Requested Amount (Rs.)</label>
            <input
              type="number"
              min="1"
              required
              value={applyAmount}
              onChange={(e) => setApplyAmount(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Purpose / Reason</label>
            <textarea
              rows={3}
              required
              minLength={3}
              value={applyReason}
              onChange={(e) => setApplyReason(e.target.value)}
              placeholder="Explain the purpose of this loan..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          {/* Live Cooperative Loan Terms & Fee Estimate */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
            <p className="font-bold text-slate-800 dark:text-slate-100">
              Applicable Loan Rates &amp; Fee Estimate
            </p>
            <div className="flex justify-between">
              <span className="text-slate-500">Interest Rate ({activeInterestRate}% p.a.)</span>
              <strong className="tabular-nums text-slate-900 dark:text-white">
                {applyPrincipalNum > 0
                  ? `~${formatRs(applyEstMonthlyInterest)} / 30d`
                  : `${activeInterestRate}% p.a.`}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">
                Service Charge ({activeServiceChargeRate}%)
              </span>
              <strong className="tabular-nums text-emerald-700 dark:text-emerald-300">
                {applyPrincipalNum > 0 ? formatRs(applyEstServiceCharge) : `${activeServiceChargeRate}%`}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">
                Renewal Fee ({activeRenewalRate}% after {renewalPeriod}d)
              </span>
              <strong className="tabular-nums text-indigo-700 dark:text-indigo-300">
                {applyPrincipalNum > 0 ? formatRs(applyEstRenewalFee) : `${activeRenewalRate}%`}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Overdue Penalty Rate</span>
              <strong className="tabular-nums text-rose-600 dark:text-rose-400">
                {activePenaltyRate}% p.a. (after {renewalPeriod}d)
              </strong>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setApplyOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={applying}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {applying && <Loader2 className="w-4 h-4 animate-spin" />}
              Submit Request
            </button>
          </div>
        </form>
      </AppModal>

      {/* Bulletproof Submit Loan Repayment Modal */}
      <AppModal
        open={Boolean(repayLoan)}
        onClose={() => setRepayLoan(null)}
        title="Submit Loan Payment & Receipt"
        subtitle={`Current Outstanding: ${formatRs(repayLoan?.stats?.outstandingAmount)} • Due: ${formatNepaliDate(repayLoan?.dueDate)}`}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleRepaySubmit} className="space-y-4">
          {/* Cooperative Bank Details & QR */}
          {organization?.bankDetails && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="text-xs space-y-1 min-w-0">
                <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Landmark className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate">{organization.bankDetails.bankName}</span>
                </p>
                <p className="text-slate-600 dark:text-slate-400 truncate">
                  A/C Name: <strong>{organization.bankDetails.accountName}</strong>
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-slate-600 dark:text-slate-400 tabular-nums">
                    A/C No: <strong>{organization.bankDetails.accountNo}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyAccount}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 cursor-pointer"
                  >
                    {copiedAcc ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedAcc ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
              {organization.bankQr && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={organization.bankQr}
                  alt="Bank QR"
                  className="w-16 h-16 rounded-lg object-contain bg-white p-1 border border-slate-200 shrink-0"
                />
              )}
            </div>
          )}

          {/* Payment Purpose Selector */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              What are you paying?
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  {
                    id: "INTEREST_ONLY" as const,
                    label: "Interest Only",
                    sub: "Keeps current due date",
                  },
                  {
                    id: "RENEWAL" as const,
                    label: `Interest + Renewal (+${renewalPeriod}d)`,
                    sub: `Includes ${formatRs(repayEstRenewalFee)} fee`,
                  },
                  {
                    id: "PARTIAL" as const,
                    label: "Partial Principal",
                    sub: "Custom amount",
                  },
                  {
                    id: "FULL_SETTLEMENT" as const,
                    label: "Full Loan Payoff",
                    sub: formatRs(repayLoan?.stats?.outstandingAmount || 0),
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => selectIntent(opt.id)}
                  className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    repayIntent === opt.id
                      ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-900 dark:text-emerald-200"
                      : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  <p className="text-xs font-bold">{opt.label}</p>
                  <p className="text-[11px] opacity-80">{opt.sub}</p>
                </button>
              ))}
            </div>
            {repayIntent === "INTEREST_ONLY" && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300 pt-0.5">
                Note: Paying interest without the renewal fee ({formatRs(repayEstRenewalFee)}) will{" "}
                <strong>not extend</strong> your due date ({formatNepaliDate(repayLoan?.dueDate)}).
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium mb-1">Payment Amount (Rs.)</label>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={repayAmount}
                onChange={(e) => setRepayAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm tabular-nums font-semibold"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Remarks / Ref # (optional)</label>
              <input
                type="text"
                value={repayRemarks}
                onChange={(e) => setRepayRemarks(e.target.value)}
                placeholder="e.g. eSewa / ConnectIPS Ref"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          {/* Bulletproof Screenshot Upload Area */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm font-medium">
                Transaction Receipt Screenshot <span className="text-rose-500">*</span>
              </label>
              {(repayProof || repayLocalPreview) && !uploading && (
                <button
                  type="button"
                  onClick={() => {
                    setRepayProof("");
                    setRepayLocalPreview(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Remove
                </button>
              )}
            </div>
            <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 transition-colors cursor-pointer bg-slate-50/50 dark:bg-slate-950/40">
              {uploading ? (
                <div className="flex flex-col items-center gap-1.5 py-3">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Compressing &amp; uploading screenshot...
                  </span>
                </div>
              ) : repayProof || repayLocalPreview ? (
                <div className="flex flex-col items-center gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={repayProof || repayLocalPreview || ""}
                    alt="Repayment receipt"
                    className="max-h-40 rounded-lg object-contain border border-slate-200 dark:border-slate-700"
                  />
                  <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    Screenshot attached — tap to replace
                  </span>
                </div>
              ) : (
                <>
                  <Upload className="w-6 h-6 text-emerald-600" />
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Tap to attach transaction screenshot
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Auto-compressed for fast upload (JPG, PNG, WebP)
                  </span>
                </>
              )}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) handleUploadRepayProof(f);
                }}
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRepayLoan(null)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={repaying || uploading || !repayProof}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {repaying && <Loader2 className="w-4 h-4 animate-spin" />}
              Submit Payment for Admin Review
            </button>
          </div>
        </form>
      </AppModal>

      <ProofViewerModal
        depositId={null}
        directUrl={viewProofUrl}
        title="Submitted Loan Repayment Receipt"
        onClose={() => setViewProofUrl(null)}
      />

      <Loan360Drawer loanId={loan360Id} onClose={() => setLoan360Id(null)} />
    </div>
  );
}

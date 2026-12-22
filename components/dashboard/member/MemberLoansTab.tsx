"use client";

import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Plus, Upload, Loader2, HandCoins, FileText } from "lucide-react";
import { StatusBadge, EmptyState, formatRs } from "@/components/ui/Primitives";
import { AppModal } from "@/components/ui/Modal";
import Loan360Drawer from "@/components/dashboard/Loan360Drawer";
import { formatNepaliDate } from "@/lib/domain/nepali-date";
import { calculateLoanStats } from "@/lib/domain/loan-math";
import { createLoanRequest, submitLoanRepaymentRequest } from "@/lib/actions/loan";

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

  const [applyOpen, setApplyOpen] = useState(false);
  const [applyAmount, setApplyAmount] = useState("");
  const [applyReason, setApplyReason] = useState("");
  const [applying, setApplying] = useState(false);

  const [repayLoan, setRepayLoan] = useState<any | null>(null);
  const [repayAmount, setRepayAmount] = useState("");
  const [repayProof, setRepayProof] = useState("");
  const [uploading, setUploading] = useState(false);
  const [repaying, setRepaying] = useState(false);
  const [loan360Id, setLoan360Id] = useState<string | null>(null);

  const enrichedLoans = useMemo(
    () =>
      loans.map((l: any) => ({
        ...l,
        stats: calculateLoanStats(l, undefined, {
          defaultRenewalPeriod: renewalPeriod,
          rateHistory: organization?.rateHistory || [],
        }),
      })),
    [loans, renewalPeriod, organization?.rateHistory]
  );

  const activeLoans = enrichedLoans.filter(
    (l: any) => l.status === "ACTIVE" || l.status === "OVERDUE"
  );
  const otherLoans = enrichedLoans.filter(
    (l: any) => l.status !== "ACTIVE" && l.status !== "OVERDUE"
  );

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

  const handleUploadRepayProof = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("category", "proofs");
      const res = await fetch("/api/v1/uploads", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Upload failed");
        return;
      }
      setRepayProof(json.url);
      toast.success("Repayment receipt uploaded.");
    } finally {
      setUploading(false);
    }
  };

  const handleRepaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayLoan) return;
    setRepaying(true);
    try {
      const res = await submitLoanRepaymentRequest({
        loanId: repayLoan._id,
        amount: Number(repayAmount) || 0,
        proof: repayProof,
      });
      if (!res.success) {
        toast.error(res.error || "Submission failed");
        return;
      }
      toast.success("Repayment proof submitted for admin verification.");
      setRepayLoan(null);
      setRepayAmount("");
      setRepayProof("");
      onRefresh();
    } finally {
      setRepaying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">My Loans</h1>
          <p className="text-xs text-slate-500">
            Policy: {organization?.config?.interestRate ?? 12}% annual interest •{" "}
            {organization?.config?.penaltyRate ?? 20}% overdue penalty after {renewalPeriod} days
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

      {/* Active Loans */}
      {activeLoans.length > 0 ? (
        <div className="space-y-4">
          {activeLoans.map((loan: any) => {
            const st = loan.stats;
            return (
              <div
                key={loan._id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <HandCoins className="w-5 h-5 text-emerald-600" />
                      <h2 className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                        {formatRs(loan.principalAmount)}
                      </h2>
                      <StatusBadge status={st.isOverdue ? "OVERDUE" : loan.status} />
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {loan.reason} • Activated {formatNepaliDate(loan.activatedAt)} • Due{" "}
                      {formatNepaliDate(loan.dueDate)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setLoan360Id(loan._id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-emerald-600" />
                      360° Statement
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRepayLoan(loan);
                        setRepayAmount(String(st.outstandingAmount));
                        setRepayProof("");
                      }}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Submit Repayment
                    </button>
                  </div>
                </div>

                {st.pendingUnverifiedTotal > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-900 dark:text-amber-200">
                    You have <strong>{formatRs(st.pendingUnverifiedTotal)}</strong> awaiting admin
                    verification (interest continues until verified).
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500">Principal Left</p>
                    <p className="font-bold tabular-nums mt-0.5">{formatRs(st.principalOutstanding)}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500">Unpaid Interest</p>
                    <p className="font-bold tabular-nums mt-0.5 text-blue-600 dark:text-blue-400">
                      {formatRs(st.unpaidBaseInterest)}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500">Penalty &amp; Fees</p>
                    <p className="font-bold tabular-nums mt-0.5 text-rose-600 dark:text-rose-400">
                      {formatRs(st.unpaidPenaltyInterest + st.unpaidSC + st.unpaidRenewal)}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      Total Outstanding
                    </p>
                    <p className="font-extrabold tabular-nums mt-0.5 text-emerald-800 dark:text-emerald-200">
                      {formatRs(st.outstandingAmount)}
                    </p>
                  </div>
                </div>

                {/* Principal Repayment Progress Bar (Verified-only!) */}
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>Principal Repaid: {formatRs(st.principalPaid)}</span>
                    <span className="font-semibold tabular-nums">{st.principalPaidPercent}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${st.principalPaidPercent}%` }}
                    />
                  </div>
                </div>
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

      {/* Submit Repayment Modal (with real Cloudinary file upload!) */}
      <AppModal
        open={Boolean(repayLoan)}
        onClose={() => setRepayLoan(null)}
        title="Submit Loan Repayment"
        subtitle={`Current Outstanding: ${formatRs(repayLoan?.stats?.outstandingAmount)}`}
      >
        <form onSubmit={handleRepaySubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">Payment Amount (Rs.)</label>
            <input
              type="number"
              min="1"
              required
              value={repayAmount}
              onChange={(e) => setRepayAmount(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm tabular-nums"
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-1">
              Payment Proof Receipt (JPG / PNG / WebP)
            </label>
            <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 cursor-pointer">
              {uploading ? (
                <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
              ) : repayProof ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={repayProof} alt="Repayment receipt" className="max-h-32 rounded-lg object-contain" />
              ) : (
                <>
                  <Upload className="w-5 h-5 text-slate-400" />
                  <span className="text-xs text-slate-500">Click to upload receipt screenshot</span>
                </>
              )}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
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
              disabled={repaying || uploading}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {repaying && <Loader2 className="w-4 h-4 animate-spin" />}
              Submit Proof
            </button>
          </div>
        </form>
      </AppModal>
      <Loan360Drawer loanId={loan360Id} onClose={() => setLoan360Id(null)} />
    </div>
  );
}

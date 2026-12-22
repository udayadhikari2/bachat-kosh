"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { CalendarClock, Eye, ShieldCheck, Loader2, Lock, AlertTriangle } from "lucide-react";
import NepaliDatePicker from "./NepaliDatePicker";
import { AppModal } from "@/components/ui/Modal";
import { ConfirmPasswordModal } from "@/components/ui/ConfirmPasswordModal";
import { formatRs } from "@/components/ui/Primitives";
import {
  addRateRevision,
  getRateHistory,
  previewRateRevision,
} from "@/lib/actions/rate-revision";

export default function RateRevisionSection({
  organizationId,
  onUpdated,
}: {
  organizationId: string;
  onUpdated?: () => void;
}) {
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [effectiveFrom, setEffectiveFrom] = useState<Date>(new Date());
  const [interestRate, setInterestRate] = useState("12");
  const [penaltyRate, setPenaltyRate] = useState("20");
  const [serviceChargeRate, setServiceChargeRate] = useState("0.5");
  const [renewalChargeRate, setRenewalChargeRate] = useState("0.5");
  const [remarks, setRemarks] = useState("");
  const [applySC, setApplySC] = useState(false);

  const [previewing, setPreviewing] = useState(false);
  const [previewData, setPreviewData] = useState<any | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadHistory = async () => {
    setLoading(true);
    try {
      const res = await getRateHistory(organizationId);
      if (res.success && "data" in res && res.data) {
        setHistory(res.data.rateHistory || []);
        const c = res.data.config;
        if (c) {
          setInterestRate(String(c.interestRate ?? 12));
          setPenaltyRate(String(c.penaltyRate ?? 20));
          setServiceChargeRate(String(c.serviceChargeRate ?? 0.5));
          setRenewalChargeRate(String(c.renewalChargeRate ?? 0.5));
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (organizationId) loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId]);

  const handlePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    setPreviewing(true);
    setApplySC(false);
    try {
      const res = await previewRateRevision(organizationId, {
        effectiveFrom,
        interestRate: Number(interestRate),
        penaltyRate: Number(penaltyRate),
        serviceChargeRate: Number(serviceChargeRate),
        renewalChargeRate: Number(renewalChargeRate),
        remarks,
      });
      if (!res.success || !("data" in res)) {
        toast.error((!res.success && res.error) || "Could not generate preview.");
        return;
      }
      setPreviewData(res.data);
    } finally {
      setPreviewing(false);
    }
  };

  const handleCommit = async () => {
    const res = await addRateRevision(organizationId, {
      effectiveFrom,
      interestRate: Number(interestRate),
      penaltyRate: Number(penaltyRate),
      serviceChargeRate: Number(serviceChargeRate),
      renewalChargeRate: Number(renewalChargeRate),
      remarks,
      applyServiceChargeToUnpaidSinceEffective: applySC,
    });
    if (!res.success) {
      toast.error(res.error || "Failed to publish rate revision.");
      return;
    }
    toast.success("Rate revision published and active loan schedules updated.");
    setPreviewData(null);
    setRemarks("");
    await loadHistory();
    onUpdated?.();
  };

  return (
    <div className="space-y-6 pt-6 border-t border-slate-200 dark:border-slate-800">
      <div>
        <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-emerald-600" />
          Effective-Dated Rate Revisions (Piecewise Interest Engine)
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Adjust Interest, Penalty, Service Charge, and Renewal rates effective from any Bikram
          Sambat date. Existing active loans automatically split interest cumulatively (old rate
          before effective date + new rate from effective date onward). Completed loans stay locked.
        </p>
      </div>

      <form
        onSubmit={handlePreview}
        className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <NepaliDatePicker
            label="Effective From Date (BS)"
            value={effectiveFrom}
            onChange={setEffectiveFrom}
          />
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              New Interest Rate (% Annual)
            </label>
            <input
              type="number"
              min="0"
              step="0.05"
              required
              value={interestRate}
              onChange={(e) => setInterestRate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              New Penalty Rate (% Annual)
            </label>
            <input
              type="number"
              min="0"
              step="0.05"
              required
              value={penaltyRate}
              onChange={(e) => setPenaltyRate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              New Service Charge (%)
            </label>
            <input
              type="number"
              min="0"
              step="0.05"
              required
              value={serviceChargeRate}
              onChange={(e) => setServiceChargeRate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              New Renewal Charge (%)
            </label>
            <input
              type="number"
              min="0"
              step="0.05"
              required
              value={renewalChargeRate}
              onChange={(e) => setRenewalChargeRate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Resolution / Reason
            </label>
            <input
              type="text"
              required
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="e.g. Committee AGM decision"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={previewing}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            {previewing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
            Preview Loan Impact
          </button>
        </div>
      </form>

      {/* Historical Rate Schedule */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-xs font-bold uppercase tracking-wider text-slate-500">
          Published Rate Revision History ({history.length})
        </div>
        {loading ? (
          <div className="p-4 text-xs text-slate-400">Loading schedule...</div>
        ) : history.length === 0 ? (
          <div className="p-4 text-xs text-slate-500">
            No rate revisions recorded yet. Existing loans use their baseline rates from Organization
            Rules above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="px-4 py-2.5">Effective From (BS)</th>
                  <th className="px-4 py-2.5">Interest</th>
                  <th className="px-4 py-2.5">Penalty</th>
                  <th className="px-4 py-2.5">Service</th>
                  <th className="px-4 py-2.5">Renewal</th>
                  <th className="px-4 py-2.5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {history.map((r: any, idx: number) => (
                  <tr key={r._id || idx}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                      {r.effectiveBsDate}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      {r.interestRate}%
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-rose-600 dark:text-rose-400">
                      {r.penaltyRate}%
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">{r.serviceChargeRate}%</td>
                    <td className="px-4 py-2.5 tabular-nums">{r.renewalChargeRate}%</td>
                    <td className="px-4 py-2.5 text-slate-500">{r.remarks || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live Impact Preview Modal */}
      <AppModal
        open={Boolean(previewData)}
        onClose={() => setPreviewData(null)}
        title={`Impact Preview — Effective ${previewData?.effectiveBsDate || ""}`}
        subtitle={`New Rates: ${interestRate}% Int • ${penaltyRate}% Penalty • ${serviceChargeRate}% SC • ${renewalChargeRate}% Renewal`}
        maxWidth="max-w-2xl"
      >
        {previewData && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500">Active Loans Affected</p>
                <p className="text-lg font-bold mt-0.5">{previewData.activeLoansAffected}</p>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
                <p className="text-emerald-700 dark:text-emerald-300 flex items-center gap-1 font-semibold">
                  <Lock className="w-3.5 h-3.5" /> Locked Closed Loans
                </p>
                <p className="text-lg font-bold mt-0.5 text-emerald-800 dark:text-emerald-200">
                  {previewData.lockedCompletedCount} (Untouched)
                </p>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30">
                <p className="text-amber-700 dark:text-amber-300 font-semibold">Backdated Entry?</p>
                <p className="text-lg font-bold mt-0.5">
                  {previewData.isBackdated ? "Yes (Retroactive)" : "No (Future/Today)"}
                </p>
              </div>
            </div>

            {previewData.unpaidServiceChargeLoans?.length > 0 && (
              <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-2 text-xs">
                <div className="flex items-start gap-2 font-semibold text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {previewData.unpaidServiceChargeLoans.length} active loan(s) were disbursed on
                    or after {previewData.effectiveBsDate} with unpaid service charge.
                  </span>
                </div>
                <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-800 dark:text-slate-200 pt-1">
                  <input
                    type="checkbox"
                    checked={applySC}
                    onChange={(e) => setApplySC(e.target.checked)}
                    className="rounded border-slate-300 text-amber-600"
                  />
                  <span>
                    Also update unpaid Service Charge on these{" "}
                    {previewData.unpaidServiceChargeLoans.length} loan(s) to {serviceChargeRate}%
                    (optional — unchecked keeps their original service charge)
                  </span>
                </label>
              </div>
            )}

            {previewData.sampleImpacts?.length > 0 && (
              <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="px-3 py-2">Borrower</th>
                      <th className="px-3 py-2">Activated</th>
                      <th className="px-3 py-2 text-right">Interest Before</th>
                      <th className="px-3 py-2 text-right">Interest After</th>
                      <th className="px-3 py-2 text-right">Delta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {previewData.sampleImpacts.map((row: any) => (
                      <tr key={row.loanId}>
                        <td className="px-3 py-2 font-medium">{row.memberName}</td>
                        <td className="px-3 py-2 text-slate-500">{row.activatedBs}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatRs(row.interestBefore)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold">
                          {formatRs(row.interestAfter)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right tabular-nums font-semibold ${
                            row.interestDelta > 0
                              ? "text-rose-600"
                              : row.interestDelta < 0
                                ? "text-emerald-600"
                                : "text-slate-400"
                          }`}
                        >
                          {row.interestDelta > 0 ? "+" : ""}
                          {formatRs(row.interestDelta)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPreviewData(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                Publish Rate Revision
              </button>
            </div>
          </div>
        )}
      </AppModal>

      <ConfirmPasswordModal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirmed={handleCommit}
        title="Confirm Effective-Dated Rate Revision"
        description={`Publishing revised rates effective ${previewData?.effectiveBsDate || ""} will apply piecewise cumulative interest to active loans while keeping closed loans locked.`}
        confirmLabel="Verify & Publish"
        danger={false}
      />
    </div>
  );
}

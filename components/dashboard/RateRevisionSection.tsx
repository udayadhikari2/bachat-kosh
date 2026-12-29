"use client";

import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  CalendarClock,
  Eye,
  ShieldCheck,
  Loader2,
  Lock,
  AlertTriangle,
  Save,
  RotateCcw,
  Sparkles,
  CheckCircle2,
  ArrowRight,
} from "lucide-react";
import NepaliDatePicker from "./NepaliDatePicker";
import { AppModal } from "@/components/ui/Modal";
import { ConfirmPasswordModal } from "@/components/ui/ConfirmPasswordModal";
import { formatRs } from "@/components/ui/Primitives";
import { formatNepaliDate } from "@/lib/domain/nepali-date";
import {
  addRateRevision,
  getRateHistory,
  previewRateRevision,
} from "@/lib/actions/rate-revision";

export default function RateRevisionSection({
  organizationId,
  onUpdated,
  standalone = false,
}: {
  organizationId: string;
  onUpdated?: () => void;
  standalone?: boolean;
}) {
  const [history, setHistory] = useState<any[]>([]);
  const [baselineConfig, setBaselineConfig] = useState({
    interestRate: 12,
    penaltyRate: 20,
    serviceChargeRate: 0.5,
    renewalChargeRate: 0.5,
  });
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
          const current = {
            interestRate: c.interestRate ?? 12,
            penaltyRate: c.penaltyRate ?? 20,
            serviceChargeRate: c.serviceChargeRate ?? 0.5,
            renewalChargeRate: c.renewalChargeRate ?? 0.5,
          };
          setBaselineConfig(current);
          setInterestRate(String(current.interestRate));
          setPenaltyRate(String(current.penaltyRate));
          setServiceChargeRate(String(current.serviceChargeRate));
          setRenewalChargeRate(String(current.renewalChargeRate));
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

  const numInt = Number(interestRate) || 0;
  const numPen = Number(penaltyRate) || 0;
  const numSC = Number(serviceChargeRate) || 0;
  const numRen = Number(renewalChargeRate) || 0;

  const hasChanges =
    numInt !== baselineConfig.interestRate ||
    numPen !== baselineConfig.penaltyRate ||
    numSC !== baselineConfig.serviceChargeRate ||
    numRen !== baselineConfig.renewalChargeRate;

  // Live instant piecewise calculation preview for a Rs. 1,00,000 sample loan (30d before + 30d after effective date)
  const samplePreview = useMemo(() => {
    const samplePrincipal = 100000;
    const beforeDays = 30;
    const afterDays = 30;
    const seg1 = Math.round((samplePrincipal * baselineConfig.interestRate * beforeDays) / 36500);
    const seg2 = Math.round((samplePrincipal * numInt * afterDays) / 36500);
    return {
      samplePrincipal,
      beforeDays,
      afterDays,
      seg1,
      seg2,
      total: seg1 + seg2,
      newServiceCharge: Math.ceil((samplePrincipal * numSC) / 100),
      newRenewalFee: Math.ceil((samplePrincipal * numRen) / 100),
    };
  }, [baselineConfig.interestRate, numInt, numSC, numRen]);

  const resetToCurrent = () => {
    setInterestRate(String(baselineConfig.interestRate));
    setPenaltyRate(String(baselineConfig.penaltyRate));
    setServiceChargeRate(String(baselineConfig.serviceChargeRate));
    setRenewalChargeRate(String(baselineConfig.renewalChargeRate));
    setRemarks("");
    setEffectiveFrom(new Date());
  };

  const runPreview = async (openConfirmImmediately = false) => {
    setPreviewing(true);
    setApplySC(false);
    try {
      const effectiveRemarks = remarks.trim() || "Committee rate revision";
      const res = await previewRateRevision(organizationId, {
        effectiveFrom,
        interestRate: numInt,
        penaltyRate: numPen,
        serviceChargeRate: numSC,
        renewalChargeRate: numRen,
        remarks: effectiveRemarks,
      });
      if (!res.success || !("data" in res)) {
        toast.error((!res.success && res.error) || "Could not generate preview.");
        return;
      }
      setPreviewData(res.data);
      if (openConfirmImmediately) {
        setConfirmOpen(true);
      }
    } finally {
      setPreviewing(false);
    }
  };

  const handlePreviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runPreview(false);
  };

  const handleCommit = async () => {
    const res = await addRateRevision(organizationId, {
      effectiveFrom,
      interestRate: numInt,
      penaltyRate: numPen,
      serviceChargeRate: numSC,
      renewalChargeRate: numRen,
      remarks: remarks.trim() || "Committee rate revision",
      applyServiceChargeToUnpaidSinceEffective: applySC,
    });
    if (!res.success) {
      toast.error(res.error || "Failed to publish rate revision.");
      return;
    }
    toast.success("Rate revision saved & applied! Active loan schedules updated.");
    setPreviewData(null);
    setRemarks("");
    await loadHistory();
    onUpdated?.();
  };

  const diffBadge = (before: number, after: number) => {
    const d = Number((after - before).toFixed(2));
    if (d === 0) {
      return (
        <span className="text-[10px] font-medium text-slate-400">Unchanged ({before}%)</span>
      );
    }
    return (
      <span
        className={`text-[10px] font-bold ${
          d > 0 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"
        }`}
      >
        {before}% &rarr; {after}% ({d > 0 ? `+${d}%` : `${d}%`})
      </span>
    );
  };

  return (
    <div
      className={`space-y-5 ${
        standalone ? "" : "pt-6 border-t border-slate-200 dark:border-slate-800"
      }`}
    >
      {/* Header & 3-Step Quick Guide */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-emerald-600" />
              Effective-Dated Rate Revisions (Piecewise Interest Engine)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Set new rates effective from any Nepali (BS) date — past, today, or future. Existing
              active loans automatically split interest cumulatively (old rate before effective date
              + new rate from effective date onward). Already-settled loans remain 100% locked.
            </p>
          </div>
          {hasChanges && (
            <button
              type="button"
              onClick={resetToCurrent}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset to Current
            </button>
          )}
        </div>

        {/* Simple 3-Step Guide Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <span className="text-slate-700 dark:text-slate-300">
              Pick <strong>Effective BS Date</strong> &amp; edit rates
            </span>
          </div>
          <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <span className="text-slate-700 dark:text-slate-300">
              Click <strong>Preview Loan Impact</strong> to inspect loans
            </span>
          </div>
          <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
              3
            </span>
            <span className="text-slate-700 dark:text-slate-300">
              Click <strong>Save &amp; Apply</strong> to publish live
            </span>
          </div>
        </div>
      </div>

      {/* Main Editor Form */}
      <form
        onSubmit={handlePreviewSubmit}
        className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <NepaliDatePicker
            label="Effective From Date (BS)"
            value={effectiveFrom}
            onChange={setEffectiveFrom}
          />
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Base Interest (% / yr)
              </label>
              {diffBadge(baselineConfig.interestRate, numInt)}
            </div>
            <input
              type="number"
              min="0"
              step="0.05"
              required
              value={interestRate}
              onChange={(e) => setInterestRate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold tabular-nums"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Overdue Penalty (% / yr)
              </label>
              {diffBadge(baselineConfig.penaltyRate, numPen)}
            </div>
            <input
              type="number"
              min="0"
              step="0.05"
              required
              value={penaltyRate}
              onChange={(e) => setPenaltyRate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold tabular-nums"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Service Charge (%)
              </label>
              {diffBadge(baselineConfig.serviceChargeRate, numSC)}
            </div>
            <input
              type="number"
              min="0"
              step="0.05"
              required
              value={serviceChargeRate}
              onChange={(e) => setServiceChargeRate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold tabular-nums"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Renewal Charge (%)
              </label>
              {diffBadge(baselineConfig.renewalChargeRate, numRen)}
            </div>
            <input
              type="number"
              min="0"
              step="0.05"
              required
              value={renewalChargeRate}
              onChange={(e) => setRenewalChargeRate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Resolution / Reason (Optional)
            </label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="e.g. Committee AGM decision"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            />
          </div>
        </div>

        {/* Live Instant Piecewise Simulator Box */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-500/25 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Live Example Preview (Rs. 1,00,000 Loan Split at {formatNepaliDate(effectiveFrom)})
            </p>
            <span className="text-[11px] text-slate-500">
              SC: {formatRs(samplePreview.newServiceCharge)} • Renewal:{" "}
              {formatRs(samplePreview.newRenewalFee)}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-[11px] text-slate-500">
                Before {formatNepaliDate(effectiveFrom)} ({samplePreview.beforeDays}d @{" "}
                {baselineConfig.interestRate}%)
              </p>
              <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
                {formatRs(samplePreview.seg1)}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30">
              <p className="text-[11px] text-indigo-700 dark:text-indigo-300">
                From {formatNepaliDate(effectiveFrom)} ({samplePreview.afterDays}d @ {numInt}%)
              </p>
              <p className="text-sm font-bold tabular-nums text-indigo-700 dark:text-indigo-300 mt-0.5">
                + {formatRs(samplePreview.seg2)}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
                Total Cumulative Interest (60d)
              </p>
              <p className="text-sm font-extrabold tabular-nums text-emerald-800 dark:text-emerald-200 mt-0.5">
                = {formatRs(samplePreview.total)}
              </p>
            </div>
          </div>
        </div>

        {/* Clear Dual Action Buttons: Preview Impact + Direct Save & Apply */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            Closed loans stay locked; only active loans &amp; new loans use the revised schedule.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={previewing}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-indigo-300 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-500/15 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {previewing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
              Preview Loan Impact
            </button>
            <button
              type="button"
              disabled={previewing}
              onClick={() => runPreview(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-xs cursor-pointer disabled:opacity-50"
            >
              {previewing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              Save &amp; Apply Rates
            </button>
          </div>
        </div>
      </form>

      {/* Historical Rate Schedule */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center justify-between">
          <span>Published Rate Revision History ({history.length})</span>
          <span className="font-semibold text-emerald-600 dark:text-emerald-400 normal-case">
            Active Now: {baselineConfig.interestRate}% Int • {baselineConfig.penaltyRate}% Pen •{" "}
            {baselineConfig.serviceChargeRate}% SC • {baselineConfig.renewalChargeRate}% Ren
          </span>
        </div>
        {loading ? (
          <div className="p-4 text-xs text-slate-400">Loading schedule...</div>
        ) : history.length === 0 ? (
          <div className="p-4 text-xs text-slate-500">
            No rate revisions recorded yet. Existing loans use your baseline rates above (
            {baselineConfig.interestRate}% interest / {baselineConfig.penaltyRate}% penalty).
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
                Save &amp; Publish Rates
                <ArrowRight className="w-4 h-4" />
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
        description={`Publishing revised rates effective ${previewData?.effectiveBsDate || formatNepaliDate(effectiveFrom)} will apply piecewise cumulative interest to active loans while keeping closed loans locked.`}
        confirmLabel="Verify & Save Rates"
        danger={false}
      />
    </div>
  );
}

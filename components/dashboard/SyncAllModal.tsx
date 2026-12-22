"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { RefreshCw, CheckCircle2, AlertTriangle, ShieldCheck } from "lucide-react";
import { AppModal } from "@/components/ui/Modal";
import { formatRs } from "@/components/ui/Primitives";
import { useInvalidateFinance } from "@/hooks/queries/useDashboardQueries";

interface SyncSummary {
  monthsSynced: number;
  startMonth: string;
  endMonth: string;
  latestClosingBalance: number;
  loansMarkedOverdue: number;
  loansRestoredActive: number;
  duplicateMonthlyDeposits: number;
  advanceDriftCount: number;
  advanceDriftSamples: Array<{
    name: string;
    accountNumber: string;
    stored: number;
    expected: number;
    drift: number;
  }>;
  durationMs: number;
  integrityStatus: "PASS" | "WARNINGS";
}

export function SyncAllButton({
  orgId,
  label = "Sync All Records",
  variant = "outline",
}: {
  orgId?: string;
  label?: string;
  variant?: "outline" | "primary";
}) {
  const [syncing, setSyncing] = useState(false);
  const [summary, setSummary] = useState<SyncSummary | null>(null);
  const invalidateFinance = useInvalidateFinance();

  const handleSyncAll = async () => {
    setSyncing(true);
    try {
      const res = await fetch("/api/v1/sync-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(orgId ? { orgId } : {}),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.error || "Full synchronization failed.");
        return;
      }
      setSummary(json as SyncSummary);
      invalidateFinance();
      toast.success(`Synced ${json.monthsSynced} months in ${json.durationMs}ms!`);
    } catch {
      toast.error("Network error while syncing records.");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleSyncAll}
        disabled={syncing}
        className={`h-9 px-3.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors ${
          variant === "primary"
            ? "bg-indigo-600 hover:bg-indigo-700 text-white"
            : "border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/20"
        }`}
      >
        <RefreshCw className={`w-4 h-4 ${syncing ? "animate-spin" : ""}`} />
        <span>{syncing ? "Syncing..." : label}</span>
      </button>

      <AppModal
        open={Boolean(summary)}
        onClose={() => setSummary(null)}
        title="Full System Synchronization Complete"
        subtitle={
          summary
            ? `${summary.startMonth} → ${summary.endMonth} (${summary.durationMs}ms)`
            : undefined
        }
        maxWidth="max-w-lg"
      >
        {summary && (
          <div className="space-y-4">
            <div
              className={`p-3.5 rounded-xl border flex items-start gap-3 text-xs ${
                summary.integrityStatus === "PASS"
                  ? "bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-200"
                  : "bg-amber-50/70 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-900 dark:text-amber-200"
              }`}
            >
              {summary.integrityStatus === "PASS" ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="font-bold text-sm">
                  {summary.integrityStatus === "PASS"
                    ? "All Ledgers & Integrity Checks Passed"
                    : "Ledgers Synced with Audit Notes"}
                </p>
                <p className="mt-0.5">
                  Reconciled {summary.monthsSynced} monthly bank ledgers atomically and refreshed
                  all dashboards.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500">Months Synced</p>
                <p className="text-base font-extrabold tabular-nums mt-0.5">
                  {summary.monthsSynced}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500">Latest Closing Bank Cash</p>
                <p className="text-base font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {formatRs(summary.latestClosingBalance)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500">Loans Status Updated</p>
                <p className="text-sm font-bold mt-0.5">
                  {summary.loansMarkedOverdue} overdue • {summary.loansRestoredActive} active
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500">Duplicate Monthly Deposits</p>
                <p className="text-sm font-bold mt-0.5">{summary.duplicateMonthlyDeposits}</p>
              </div>
            </div>

            {summary.advanceDriftSamples.length > 0 && (
              <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/40 dark:bg-amber-500/5 space-y-2 text-xs">
                <p className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  Historical Advance Wallet Differences Detected ({summary.advanceDriftCount})
                </p>
                <p className="text-slate-600 dark:text-slate-400">
                  These were NOT auto-overwritten. Review in Members &rarr; Advance Wallet if
                  needed:
                </p>
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {summary.advanceDriftSamples.map((s) => (
                    <div key={s.accountNumber} className="flex justify-between gap-2">
                      <span>
                        {s.name} (#{s.accountNumber})
                      </span>
                      <span className="tabular-nums font-semibold">
                        Stored {formatRs(s.stored)} vs Calc {formatRs(s.expected)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setSummary(null)}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </AppModal>
    </>
  );
}

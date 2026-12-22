"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { Lock, ShieldCheck, Save, Loader2, AlertTriangle } from "lucide-react";
import PageHeader from "@/components/dashboard/PageHeader";
import { ConfirmPasswordModal } from "@/components/ui/ConfirmPasswordModal";
import { NEPALI_MONTHS, getNepaliYearRange } from "@/lib/domain/nepali-date";
import { useInvalidateFinance, useOverviewQuery } from "@/hooks/queries/useDashboardQueries";

export default function ExternalFundsPage() {
  const { data: session } = useSession();
  const user = session?.user as { role?: string; organizationId?: string } | undefined;
  const isPrimaryAdmin = user?.role === "ADMIN";

  const [unlocked, setUnlocked] = useState(false);
  const [vaultPromptOpen, setVaultPromptOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const { data: overviewData, isLoading } = useOverviewQuery("all", undefined, unlocked);
  const invalidateFinance = useInvalidateFinance();

  const [form, setForm] = useState({
    initialOpeningMonth: "Poush",
    initialOpeningYear: 2082,
    initialOpeningBalance: 0,
    initialMonthlyCollection: 0,
    initialDelayedFine: 0,
    initialServiceCharge: 0,
    initialLoanInterest: 0,
    initialBankInterest: 0,
    initialNav: 0,
    initialMiscellaneous: 0,
    initialBankCharges: 0,
    initialExpenditure: 0,
    isFrameworkLocked: false,
  });

  useEffect(() => {
    const fin = overviewData?.organization?.financials;
    if (fin) {
      setForm({
        initialOpeningMonth: fin.initialOpeningMonth || "Poush",
        initialOpeningYear: fin.initialOpeningYear || 2082,
        initialOpeningBalance: fin.initialOpeningBalance || 0,
        initialMonthlyCollection: fin.initialMonthlyCollection || 0,
        initialDelayedFine: fin.initialDelayedFine || 0,
        initialServiceCharge: fin.initialServiceCharge || 0,
        initialLoanInterest: fin.initialLoanInterest || 0,
        initialBankInterest: fin.initialBankInterest || 0,
        initialNav: fin.initialNav || 0,
        initialMiscellaneous: fin.initialMiscellaneous || 0,
        initialBankCharges: fin.initialBankCharges || 0,
        initialExpenditure: fin.initialExpenditure || 0,
        isFrameworkLocked: Boolean(fin.isFrameworkLocked),
      });
    }
  }, [overviewData]);

  const years = getNepaliYearRange(2075, 2);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.isFrameworkLocked) {
      toast.error("This baseline framework is locked and cannot be edited.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/financials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: user?.organizationId,
          financials: form,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to save financial baseline.");
        return;
      }
      toast.success("Opening financial baseline committed and reconciled.");
      invalidateFinance();
    } catch {
      toast.error("Failed to commit baseline.");
    } finally {
      setSaving(false);
    }
  };

  if (!isPrimaryAdmin) {
    return (
      <div className="p-8 rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/50 dark:bg-rose-500/10 text-center max-w-md mx-auto mt-12">
        <ShieldCheck className="w-8 h-8 text-rose-600 mx-auto mb-2" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          Primary Administrator Only
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Only the Primary Organization Administrator can access the opening financial baseline vault.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="External Funds & Opening Baseline"
        description="Configure historical pre-system balances and baseline month. Locked automatically once ledger transactions begin."
      />

      {!unlocked ? (
        <div className="max-w-lg mx-auto mt-10 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center shadow-xs space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Baseline Vault Protected
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Verify your administrator password to inspect or configure historical opening balances.
          </p>
          <button
            type="button"
            onClick={() => setVaultPromptOpen(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            Unlock Baseline Vault
          </button>
        </div>
      ) : isLoading ? (
        <div className="h-64 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : (
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs space-y-6"
        >
          {form.isFrameworkLocked && (
            <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-900 dark:text-amber-200 text-sm">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Baseline Framework Locked</p>
                <p className="text-xs mt-0.5 opacity-90">
                  These opening values are read-only because active ledger entries exist. Locking protects historical closing balances from drift.
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                Opening Nepali Month
              </label>
              <select
                disabled={form.isFrameworkLocked}
                value={form.initialOpeningMonth}
                onChange={(e) => setForm({ ...form, initialOpeningMonth: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-60"
              >
                {NEPALI_MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                Opening Nepali Year
              </label>
              <select
                disabled={form.isFrameworkLocked}
                value={form.initialOpeningYear}
                onChange={(e) => setForm({ ...form, initialOpeningYear: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-60"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y} BS
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                Opening Bank Balance (Rs.)
              </label>
              <input
                type="number"
                disabled={form.isFrameworkLocked}
                value={form.initialOpeningBalance}
                onChange={(e) => setForm({ ...form, initialOpeningBalance: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums disabled:opacity-60"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              ["initialMonthlyCollection", "Initial Monthly Savings (Rs.)"],
              ["initialDelayedFine", "Initial Delayed Fines (Rs.)"],
              ["initialServiceCharge", "Initial Service Charges (Rs.)"],
              ["initialLoanInterest", "Initial Loan Interest (Rs.)"],
              ["initialBankInterest", "Initial Bank Interest (Rs.)"],
              ["initialNav", "Initial NAV / Capital (Rs.)"],
              ["initialMiscellaneous", "Initial Miscellaneous (Rs.)"],
              ["initialBankCharges", "Initial Bank Charges (Rs.)"],
              ["initialExpenditure", "Initial Expenditure (Rs.)"],
            ].map(([key, label]) => (
              <div key={key}>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {label}
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={form.isFrameworkLocked}
                  value={(form as Record<string, number | string | boolean>)[key] as number}
                  onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums disabled:opacity-60"
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="submit"
              disabled={saving || form.isFrameworkLocked}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {form.isFrameworkLocked ? "Framework Locked" : "Commit Opening Baseline"}
            </button>
          </div>
        </form>
      )}

      <ConfirmPasswordModal
        open={vaultPromptOpen}
        onClose={() => setVaultPromptOpen(false)}
        onConfirmed={() => setUnlocked(true)}
        title="Unlock External Funds Vault"
        description="Enter your administrator password to view opening financial baselines."
        confirmLabel="Unlock Vault"
        danger={false}
      />
    </div>
  );
}

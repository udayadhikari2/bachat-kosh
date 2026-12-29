"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { Landmark, RefreshCw, Edit3, ArrowDownLeft, ArrowUpRight, Scale, Loader2 } from "lucide-react";
import PageHeader from "@/components/dashboard/PageHeader";
import { SyncAllButton } from "@/components/dashboard/SyncAllModal";
import { NepaliMonthPicker } from "@/components/ui/NepaliMonthPicker";
import { StatCard, TableSkeleton, formatRs } from "@/components/ui/Primitives";
import { AppModal } from "@/components/ui/Modal";
import { getCurrentNepaliDate } from "@/lib/domain/nepali-date";
import { useInvalidateFinance, useLedgerQuery } from "@/hooks/queries/useDashboardQueries";
import { updateBankLedger } from "@/lib/actions/bank-ledger";

export default function BankLedgerPage() {
  const todayBs = getCurrentNepaliDate();
  const [month, setMonth] = useState(todayBs.monthName || "Baisakh");
  const [year, setYear] = useState(todayBs.year || 2083);
  const monthStr = `${month} ${year}`;

  const { data, isLoading, isFetching, refetch } = useLedgerQuery(monthStr);
  const invalidateFinance = useInvalidateFinance();

  const [reconciling, setReconciling] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    bankInterest: 0,
    bankCharges: 0,
    totalExpenditure: 0,
    remarks: "",
  });

  const ledger = data?.ledger;
  const summary = data?.summary;
  const baseline = data?.baseline;
  const isBaseline = Boolean(data?.isBaseline);

  const openEditModal = () => {
    if (!ledger) return;
    setForm({
      bankInterest: ledger.bankInterest || 0,
      bankCharges: ledger.manualBankCharges ?? ledger.bankCharges ?? 0,
      totalExpenditure: ledger.totalExpenditure || 0,
      remarks: ledger.remarks || "",
    });
    setEditOpen(true);
  };

  const handleSaveLedger = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledger?._id) return;
    setSaving(true);
    try {
      const res = await updateBankLedger(ledger._id, {
        bankInterest: Number(form.bankInterest) || 0,
        bankCharges: Number(form.bankCharges) || 0,
        totalExpenditure: Number(form.totalExpenditure) || 0,
        remarks: form.remarks,
      });
      if (!res.success) {
        toast.error(res.error || "Failed to update ledger");
        return;
      }
      toast.success("Bank ledger updated and downstream months synced.");
      setEditOpen(false);
      invalidateFinance();
    } finally {
      setSaving(false);
    }
  };

  const handleReconcile = async (fullFromBaseline = false) => {
    setReconciling(true);
    try {
      const res = await fetch("/api/v1/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month: monthStr, fullFromBaseline }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Reconciliation failed");
      } else {
        toast.success(
          fullFromBaseline
            ? "Full ledger chain reconciled from baseline."
            : `Reconciled from ${monthStr} onward.`
        );
        invalidateFinance();
        refetch();
      }
    } catch {
      toast.error("Reconciliation request failed.");
    } finally {
      setReconciling(false);
    }
  };

  const creditRows = [
    { label: "Approved Deposits & Institutional Inflows", amount: ledger?.totalDeposits || 0 },
    { label: "Verified Loan Repayments", amount: ledger?.totalLoanRepaid || 0 },
    { label: "Bank Interest Credited", amount: ledger?.bankInterest || 0 },
  ];

  const debitRows = [
    { label: "Loans Disbursed", amount: ledger?.totalLoanDisbursed || 0 },
    {
      label: isBaseline
        ? "Bank Charges (Incremental beyond baseline)"
        : "Bank Charges (Manual + Loan Fees)",
      amount: summary?.chargesSubtracted ?? ledger?.bankCharges ?? 0,
    },
    {
      label: isBaseline
        ? "Operational Expenditure (Incremental beyond baseline)"
        : "Operational Expenditure",
      amount: summary?.expenditureSubtracted ?? ledger?.totalExpenditure ?? 0,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bank Ledger"
        description="Monthly bank cashbook reconciling deposits, loans, bank interest, charges, and closing balance."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <NepaliMonthPicker
              month={month}
              year={year}
              baselineMonth={baseline?.month}
              baselineYear={baseline?.year}
              onChange={(m, y) => {
                setMonth(m);
                setYear(y);
              }}
            />
            <SyncAllButton label="Sync All Months" />
            <button
              type="button"
              onClick={() => handleReconcile(false)}
              disabled={reconciling || isFetching}
              className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${reconciling ? "animate-spin" : ""}`} />
              Reconcile
            </button>
            <button
              type="button"
              onClick={openEditModal}
              disabled={!ledger}
              className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              <Edit3 className="w-4 h-4" />
              Edit Bank Entries
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Opening Balance"
          value={isLoading ? "—" : formatRs(summary?.openingBalance, { alwaysDecimals: true })}
          subtext={isBaseline ? "Initial baseline opening" : "Carried from previous month"}
          icon={<Landmark className="w-5 h-5" />}
        />
        <StatCard
          label="Total Credits (Inflow)"
          value={isLoading ? "—" : formatRs(summary?.totalCashInflow, { alwaysDecimals: true })}
          subtext="Deposits + Repayments + Interest"
          icon={<ArrowDownLeft className="w-5 h-5" />}
          tone="emerald"
        />
        <StatCard
          label="Total Debits (Outflow)"
          value={isLoading ? "—" : formatRs(summary?.totalCashOutflow, { alwaysDecimals: true })}
          subtext="Disbursed + Charges + Expenses"
          icon={<ArrowUpRight className="w-5 h-5" />}
          tone="rose"
        />
        <StatCard
          label="Closing Balance"
          value={isLoading ? "—" : formatRs(summary?.closingBalance, { alwaysDecimals: true })}
          subtext="Opening + Credits − Debits"
          icon={<Scale className="w-5 h-5" />}
          tone="blue"
        />
      </div>

      {isLoading ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <TableSkeleton rows={6} />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Credits Table */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-emerald-50/50 dark:bg-emerald-500/5">
              <h2 className="text-sm font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider">
                Cash Inflows (Credits) — {monthStr}
              </h2>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {creditRows.map((r) => (
                <div key={r.label} className="px-6 py-3.5 flex items-center justify-between text-sm">
                  <span className="text-slate-700 dark:text-slate-300">{r.label}</span>
                  <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    + {formatRs(r.amount, { alwaysDecimals: true })}
                  </span>
                </div>
              ))}
              <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950/50 flex items-center justify-between text-sm font-bold">
                <span>Total Credits</span>
                <span className="tabular-nums text-emerald-700 dark:text-emerald-300">
                  {formatRs(summary?.totalCashInflow, { alwaysDecimals: true })}
                </span>
              </div>
            </div>
          </div>

          {/* Debits Table */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-rose-50/50 dark:bg-rose-500/5">
              <h2 className="text-sm font-bold text-rose-800 dark:text-rose-300 uppercase tracking-wider">
                Cash Outflows (Debits) — {monthStr}
              </h2>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {debitRows.map((r) => (
                <div key={r.label} className="px-6 py-3.5 flex items-center justify-between text-sm">
                  <span className="text-slate-700 dark:text-slate-300">{r.label}</span>
                  <span className="font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                    − {formatRs(r.amount, { alwaysDecimals: true })}
                  </span>
                </div>
              ))}
              <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950/50 flex items-center justify-between text-sm font-bold">
                <span>Total Debits</span>
                <span className="tabular-nums text-rose-600 dark:text-rose-400">
                  {formatRs(summary?.totalCashOutflow, { alwaysDecimals: true })}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {ledger?.remarks && (
        <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-600 dark:text-slate-300">
          <span className="font-semibold text-slate-900 dark:text-white">Remarks: </span>
          {ledger.remarks}
        </div>
      )}

      <AppModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`Edit Bank Entries — ${monthStr}`}
        subtitle="Saving automatically cascades closing balances to all following months."
      >
        <form onSubmit={handleSaveLedger} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Bank Interest Credited (Rs.)
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={form.bankInterest}
              onChange={(e) => setForm({ ...form, bankInterest: Number(e.target.value) })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
            />
          </div>

          {!isBaseline && (
            <>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Manual Bank Charges (Rs.)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={form.bankCharges}
                  onChange={(e) => setForm({ ...form, bankCharges: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Operational Expenditure (Rs.)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={form.totalExpenditure}
                  onChange={(e) => setForm({ ...form, totalExpenditure: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Remarks
            </label>
            <textarea
              rows={3}
              value={form.remarks}
              onChange={(e) => setForm({ ...form, remarks: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              placeholder="Optional reconciliation notes..."
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Save &amp; Sync Chain
            </button>
          </div>
        </form>
      </AppModal>
    </div>
  );
}

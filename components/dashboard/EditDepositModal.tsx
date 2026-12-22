"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Loader2, Save, Info } from "lucide-react";
import { AppModal } from "@/components/ui/Modal";
import NepaliDatePicker from "@/components/dashboard/NepaliDatePicker";
import { NepaliMonthPicker } from "@/components/ui/NepaliMonthPicker";
import { formatRs } from "@/components/ui/Primitives";
import { parseNepaliMonth } from "@/lib/domain/nepali-date";
import { type DepositType } from "@/lib/domain/deposit-math";
import { updateDeposit } from "@/lib/actions/deposit";

export default function EditDepositModal({
  deposit,
  onClose,
  onSuccess,
}: {
  deposit: any | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [amount, setAmount] = useState("0");
  const [fineApplied, setFineApplied] = useState("0");
  const [advancedPayment, setAdvancedPayment] = useState("0");
  const [creditUsed, setCreditUsed] = useState("0");
  const [depositType, setDepositType] = useState<DepositType>("MONTHLY");
  const [month, setMonth] = useState("Baisakh");
  const [year, setYear] = useState(2083);
  const [depositDate, setDepositDate] = useState<Date>(new Date());
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!deposit) return;
    setAmount(String(deposit.amount ?? 0));
    setFineApplied(String(deposit.fineApplied ?? 0));
    setAdvancedPayment(String(deposit.advancedPayment ?? 0));
    setCreditUsed(String(deposit.creditUsed ?? 0));
    setDepositType((deposit.depositType as DepositType) || "MONTHLY");
    const parsed = parseNepaliMonth(deposit.month || "");
    if (parsed.valid) {
      setMonth(parsed.monthName);
      setYear(parsed.year);
    }
    setDepositDate(deposit.depositDate ? new Date(deposit.depositDate) : new Date());
    setRemarks(deposit.remarks || "");
  }, [deposit]);

  if (!deposit) return null;

  const numAmount = Math.max(0, Number(amount) || 0);
  const numFine = Math.max(0, Number(fineApplied) || 0);
  const numAdv = Number(advancedPayment) || 0;
  const numCredit = Math.max(0, Number(creditUsed) || 0);
  const netCashTotal = numAmount + numFine + numAdv - numCredit;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await updateDeposit(deposit._id, {
        amount: numAmount,
        fineApplied: numFine,
        advancedPayment: numAdv,
        creditUsed: numCredit,
        depositType,
        month: `${month} ${year}`,
        depositDate,
        remarks: remarks.trim(),
      });
      if (!res.success) {
        toast.error(res.error || "Could not update deposit");
        return;
      }
      toast.success("Deposit updated and Bank Ledger reconciled.");
      onSuccess();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppModal
      open={Boolean(deposit)}
      onClose={onClose}
      title={`Edit Deposit — ${deposit.userId?.name || "Member"}`}
      subtitle={`Account #${deposit.userId?.accountNumber || "—"} • Status: ${deposit.status}`}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSave} className="space-y-4">
        <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30 flex items-start gap-2.5 text-xs text-blue-800 dark:text-blue-200">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Edits are transactionally audited. Approved changes automatically adjust the member&apos;s
            advance wallet delta and reconcile the Bank Ledger from the affected month onward.
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Target Nepali Month
            </label>
            <NepaliMonthPicker
              month={month}
              year={year}
              onChange={(m, y) => {
                setMonth(m);
                setYear(y);
              }}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Deposit Type
            </label>
            <select
              value={depositType}
              onChange={(e) => setDepositType(e.target.value as DepositType)}
              className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="MONTHLY">Monthly Savings</option>
              <option value="ADVANCE">Advance Credit</option>
              <option value="SERVICE_CHARGE">Service Charge</option>
              <option value="LOAN_INTEREST">Loan Interest</option>
              <option value="NAV">NAV Contribution</option>
              <option value="MISCELLANEOUS">Miscellaneous</option>
            </select>
          </div>
        </div>

        <NepaliDatePicker
          label="Deposit Date (BS)"
          value={depositDate}
          onChange={setDepositDate}
          disableFuture
        />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Principal Amount (Rs.)
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Late Fine Applied (Rs.)
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={fineApplied}
              onChange={(e) => setFineApplied(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Advance Added (Rs.)
            </label>
            <input
              type="number"
              step="any"
              value={advancedPayment}
              onChange={(e) => setAdvancedPayment(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Credit Used (Rs.)
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={creditUsed}
              onChange={(e) => setCreditUsed(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
            />
          </div>
        </div>

        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
          <span className="text-slate-500">Net Cash Bank Inflow</span>
          <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatRs(netCashTotal)}
          </span>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
            Remarks
          </label>
          <input
            type="text"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Changes
          </button>
        </div>
      </form>
    </AppModal>
  );
}

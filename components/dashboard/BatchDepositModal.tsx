"use client";

import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Loader2, Users, CheckSquare, Square } from "lucide-react";
import { AppModal } from "@/components/ui/Modal";
import { NepaliMonthPicker } from "@/components/ui/NepaliMonthPicker";
import NepaliDatePicker from "@/components/dashboard/NepaliDatePicker";
import { formatRs } from "@/components/ui/Primitives";
import { getCurrentNepaliDate } from "@/lib/domain/nepali-date";
import { calculateDepositBreakdown } from "@/lib/domain/deposit-math";
import { useDepositsQuery } from "@/hooks/queries/useDashboardQueries";
import { createMultipleDeposits } from "@/lib/actions/deposit";

export default function BatchDepositModal({
  open,
  organizationId,
  initialMonth,
  initialYear,
  monthlyDepositAmount,
  lateFee,
  baselineMonth,
  baselineYear,
  onClose,
  onSuccess,
}: {
  open: boolean;
  organizationId: string;
  initialMonth: string;
  initialYear: number;
  monthlyDepositAmount: number;
  lateFee: number;
  baselineMonth?: string;
  baselineYear?: number;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const todayBs = getCurrentNepaliDate();
  const [month, setMonth] = useState(
    initialMonth === "all" ? todayBs.monthName || "Baisakh" : initialMonth
  );
  const [year, setYear] = useState(initialYear || todayBs.year || 2083);
  const [payDate, setPayDate] = useState<Date>(new Date());
  const [remarks, setRemarks] = useState("Batch monthly collection");
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [useCredits, setUseCredits] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);

  const monthStr = `${month} ${year}`;
  const { data, isLoading } = useDepositsQuery(
    { month: monthStr, status: "NOT_DEPOSITED", limit: 200, page: 1 },
    open
  );

  const unpaidMembers = useMemo(() => {
    const raw = data?.data || [];
    return raw.map((d: any) => d.userId).filter(Boolean);
  }, [data]);

  const sampleBreakdown = useMemo(
    () =>
      calculateDepositBreakdown({
        depositType: "MONTHLY",
        targetMonth: monthStr,
        depositDate: payDate,
        monthlyDepositAmount,
        lateFee,
        cashAmount: monthlyDepositAmount + lateFee,
        creditUsed: 0,
        availableCredit: 0,
      }),
    [monthStr, payDate, monthlyDepositAmount, lateFee]
  );

  const defaultDuePerMember = monthlyDepositAmount + sampleBreakdown.fineApplied;

  useEffect(() => {
    if (!open) return;
    const nextAmounts: Record<string, string> = {};
    for (const m of unpaidMembers) {
      nextAmounts[m._id] = String(defaultDuePerMember);
    }
    setAmounts(nextAmounts);
    setSelected({});
    setUseCredits({});
  }, [open, monthStr, defaultDuePerMember, unpaidMembers]);

  const selectedMembers = unpaidMembers.filter((m: any) => selected[m._id]);

  const toggleAll = (checked: boolean) => {
    const next: Record<string, boolean> = {};
    for (const m of unpaidMembers) next[m._id] = checked;
    setSelected(next);
  };

  const handleSubmit = async () => {
    if (selectedMembers.length === 0) {
      toast.error("Select at least one member.");
      return;
    }
    setSubmitting(true);
    try {
      const items = selectedMembers.map((m: any) => {
        const cashVal = Math.max(0, Number(amounts[m._id]) || 0);
        const wantsCredit = Boolean(useCredits[m._id]);
        const creditVal = wantsCredit
          ? Math.min(m.advanceBalance || 0, defaultDuePerMember)
          : 0;
        return {
          userId: m._id,
          organizationId,
          amount: wantsCredit ? Math.max(0, defaultDuePerMember - creditVal) : cashVal,
          creditUsed: creditVal,
          month: monthStr,
          depositDate: payDate,
          depositType: "MONTHLY" as const,
          remarks: remarks.trim() || "Batch monthly collection",
          status: "APPROVED" as const,
        };
      });

      const res = await createMultipleDeposits(items);
      if (!res.success) {
        toast.error(res.error || "Batch collection failed");
        return;
      }
      const count = "count" in res ? res.count : items.length;
      toast.success(`Recorded and approved ${count} monthly deposit(s)!`);
      onSuccess();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppModal
      open={open}
      onClose={onClose}
      title="Batch Monthly Collection"
      subtitle="Select unpaid members to record approved monthly deposits in one pass."
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Target Month
            </label>
            <NepaliMonthPicker
              month={month}
              year={year}
              baselineMonth={baselineMonth}
              baselineYear={baselineYear}
              onChange={(m, y) => {
                setMonth(m);
                setYear(y);
              }}
            />
          </div>
          <div>
            <NepaliDatePicker
              label="Collection Date (BS)"
              value={payDate}
              onChange={setPayDate}
              disableFuture
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Shared Remarks
            </label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-600" />
            <span>
              <strong>{unpaidMembers.length}</strong> unpaid member(s) for{" "}
              <strong>{monthStr}</strong> • Required:{" "}
              <strong>{formatRs(defaultDuePerMember)}</strong>
              {sampleBreakdown.fineApplied > 0 && (
                <span className="text-rose-600 ml-1">
                  (incl. Rs. {sampleBreakdown.fineApplied} flat 1× late fee)
                </span>
              )}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => toggleAll(true)}
              className="inline-flex items-center gap-1 text-emerald-600 font-semibold hover:underline cursor-pointer"
            >
              <CheckSquare className="w-3.5 h-3.5" /> Select All
            </button>
            <button
              type="button"
              onClick={() => toggleAll(false)}
              className="inline-flex items-center gap-1 text-slate-500 font-semibold hover:underline cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" /> Clear
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
            Loading unpaid members...
          </div>
        ) : unpaidMembers.length === 0 ? (
          <div className="py-10 text-center text-sm text-emerald-700 dark:text-emerald-400 font-semibold">
            All active members have already paid or submitted for {monthStr}!
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800">
            {unpaidMembers.map((m: any) => {
              const checked = Boolean(selected[m._id]);
              const hasCredit = (m.advanceBalance || 0) > 0;
              return (
                <div
                  key={m._id}
                  className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                    checked ? "bg-emerald-50/50 dark:bg-emerald-500/10" : ""
                  }`}
                >
                  <label className="flex items-center gap-2.5 cursor-pointer min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelected((prev) => ({ ...prev, [m._id]: !prev[m._id] }))
                      }
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">
                        {m.name}
                      </p>
                      <p className="text-slate-500">
                        #{m.accountNumber}
                        {hasCredit ? ` • Credit: ${formatRs(m.advanceBalance)}` : ""}
                      </p>
                    </div>
                  </label>

                  <div className="flex items-center gap-2">
                    {hasCredit && (
                      <label className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(useCredits[m._id])}
                          onChange={() =>
                            setUseCredits((prev) => ({ ...prev, [m._id]: !prev[m._id] }))
                          }
                          className="rounded border-slate-300 text-indigo-600"
                        />
                        Use Credit
                      </label>
                    )}
                    <input
                      type="number"
                      min="0"
                      disabled={Boolean(useCredits[m._id])}
                      value={amounts[m._id] ?? String(defaultDuePerMember)}
                      onChange={(e) =>
                        setAmounts((prev) => ({ ...prev, [m._id]: e.target.value }))
                      }
                      aria-label={`Amount for ${m.name}`}
                      className="w-24 h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-right tabular-nums disabled:opacity-50"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Selected: {selectedMembers.length} member(s)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedMembers.length === 0 || submitting}
              onClick={handleSubmit}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Approve {selectedMembers.length} Deposit{selectedMembers.length === 1 ? "" : "s"}
            </button>
          </div>
        </div>
      </div>
    </AppModal>
  );
}

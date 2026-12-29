"use client";

import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Loader2, Users, CheckSquare, Square } from "lucide-react";
import { AppModal } from "@/components/ui/Modal";
import { MemberAvatar } from "@/components/ui/MemberAvatar";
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
  const [fines, setFines] = useState<Record<string, string>>({});
  const [advances, setAdvances] = useState<Record<string, string>>({});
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

  const defaultFine = sampleBreakdown.fineApplied;

  useEffect(() => {
    if (!open) return;
    const nextFines: Record<string, string> = {};
    const nextAdv: Record<string, string> = {};
    for (const m of unpaidMembers) {
      nextFines[m._id] = String(defaultFine);
      nextAdv[m._id] = "0";
    }
    setFines(nextFines);
    setAdvances(nextAdv);
    setSelected({});
    setUseCredits({});
  }, [open, monthStr, defaultFine, unpaidMembers]);

  const selectedMembers = unpaidMembers.filter((m: any) => selected[m._id]);

  const toggleAll = (checked: boolean) => {
    const next: Record<string, boolean> = {};
    for (const m of unpaidMembers) next[m._id] = checked;
    setSelected(next);
  };

  const applyFineToAll = (val: number) => {
    const next: Record<string, string> = {};
    for (const m of unpaidMembers) next[m._id] = String(val);
    setFines(next);
  };

  const getMemberRowCalc = (m: any) => {
    const fineVal = Math.max(0, Number(fines[m._id] ?? defaultFine) || 0);
    const advVal = Math.max(0, Number(advances[m._id] ?? 0) || 0);
    const basePlusFine = monthlyDepositAmount + fineVal;
    const wantsCredit = Boolean(useCredits[m._id]);
    const creditVal = wantsCredit ? Math.min(Math.max(0, m.advanceBalance || 0), basePlusFine) : 0;
    const cashVal = Math.max(0, basePlusFine - creditVal) + advVal;
    return { fineVal, advVal, creditVal, cashVal };
  };

  const batchSummary = useMemo(() => {
    return selectedMembers.reduce(
      (acc: { base: number; fine: number; adv: number; credit: number; cash: number }, m: any) => {
        const c = getMemberRowCalc(m);
        acc.base += monthlyDepositAmount;
        acc.fine += c.fineVal;
        acc.adv += c.advVal;
        acc.credit += c.creditVal;
        acc.cash += c.cashVal;
        return acc;
      },
      { base: 0, fine: 0, adv: 0, credit: 0, cash: 0 }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMembers, fines, advances, useCredits, monthlyDepositAmount, defaultFine]);

  const handleSubmit = async () => {
    if (selectedMembers.length === 0) {
      toast.error("Select at least one member.");
      return;
    }
    setSubmitting(true);
    try {
      const items = selectedMembers.map((m: any) => {
        const c = getMemberRowCalc(m);
        return {
          userId: m._id,
          organizationId,
          amount: c.cashVal,
          creditUsed: c.creditVal,
          fineApplied: c.fineVal,
          advancedPayment: c.advVal,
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
      toast.success(
        `Recorded & approved ${count} deposit(s) — Bank Cash Inflow: ${formatRs(batchSummary.cash)}`
      );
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
      subtitle="Select unpaid members and customize Fine, Advance Top-Up, or Advance Credit Used per member."
      maxWidth="max-w-5xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Target Month
            </label>
            <NepaliMonthPicker
              month={month}
              year={year}
              showAdSpan={false}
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
              label="Collection Date (BS / AD)"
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
              className="w-full h-[54px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>
        </div>

        {/* Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Users className="w-4 h-4 text-emerald-600" />
            <span>
              <strong>{unpaidMembers.length}</strong> unpaid for <strong>{monthStr}</strong> • Base:{" "}
              <strong>{formatRs(monthlyDepositAmount)}</strong>
              {defaultFine > 0 && (
                <span className="text-rose-600 ml-1">
                  (Auto late fine: Rs. {defaultFine})
                </span>
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {lateFee > 0 && (
              <div className="inline-flex items-center gap-1.5 border-r border-slate-200 dark:border-slate-800 pr-3">
                <button
                  type="button"
                  onClick={() => applyFineToAll(lateFee)}
                  className="text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer"
                >
                  +Rs. {lateFee} Fine All
                </button>
                <span className="text-slate-300 dark:text-slate-700">|</span>
                <button
                  type="button"
                  onClick={() => applyFineToAll(0)}
                  className="text-slate-500 font-semibold hover:underline cursor-pointer"
                >
                  Clear Fines
                </button>
              </div>
            )}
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
          <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Member</th>
                  <th className="px-2 py-2.5 text-right">Base</th>
                  <th className="px-2 py-2.5 text-right">Fine (Rs.)</th>
                  <th className="px-2 py-2.5 text-right">Advance + (Rs.)</th>
                  <th className="px-2 py-2.5 text-center">Wallet Credit</th>
                  <th className="px-3 py-2.5 text-right">Cash Inflow</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {unpaidMembers.map((m: any) => {
                  const checked = Boolean(selected[m._id]);
                  const hasCredit = (m.advanceBalance || 0) > 0;
                  const calc = getMemberRowCalc(m);
                  return (
                    <tr
                      key={m._id}
                      className={
                        checked
                          ? "bg-emerald-50/50 dark:bg-emerald-500/10"
                          : "hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      }
                    >
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelected((prev) => ({ ...prev, [m._id]: !prev[m._id] }))
                            }
                            aria-label={`Select ${m.name}`}
                            className="rounded border-slate-300 text-emerald-600 cursor-pointer shrink-0"
                          />
                          <MemberAvatar
                            src={m.profileImage}
                            name={m.name}
                            accountNumber={m.accountNumber}
                            size="sm"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setSelected((prev) => ({ ...prev, [m._id]: !prev[m._id] }))
                            }
                            className="text-left min-w-0 cursor-pointer"
                          >
                            <p className="font-semibold text-slate-900 dark:text-white truncate max-w-[160px]">
                              {m.name}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              #{m.accountNumber}
                            </p>
                          </button>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums font-medium text-slate-600 dark:text-slate-300">
                        {formatRs(monthlyDepositAmount)}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={fines[m._id] ?? String(defaultFine)}
                          onChange={(e) => {
                            setFines((prev) => ({ ...prev, [m._id]: e.target.value }));
                            setSelected((prev) => ({ ...prev, [m._id]: true }));
                          }}
                          aria-label={`Fine for ${m.name}`}
                          className="w-20 h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-right tabular-nums text-rose-600 dark:text-rose-400 font-semibold"
                        />
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={advances[m._id] ?? "0"}
                          onChange={(e) => {
                            setAdvances((prev) => ({ ...prev, [m._id]: e.target.value }));
                            setSelected((prev) => ({ ...prev, [m._id]: true }));
                          }}
                          aria-label={`Advance top-up for ${m.name}`}
                          className="w-24 h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-right tabular-nums text-indigo-600 dark:text-indigo-400 font-semibold"
                        />
                      </td>
                      <td className="px-2 py-2.5 text-center">
                        {hasCredit ? (
                          <label className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(useCredits[m._id])}
                              onChange={() => {
                                setUseCredits((prev) => ({ ...prev, [m._id]: !prev[m._id] }));
                                setSelected((prev) => ({ ...prev, [m._id]: true }));
                              }}
                              className="rounded border-slate-300 text-indigo-600"
                            />
                            <span className="tabular-nums">{formatRs(m.advanceBalance)}</span>
                          </label>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-extrabold text-emerald-700 dark:text-emerald-400">
                        {formatRs(calc.cashVal)}
                        {calc.creditVal > 0 && (
                          <span className="block text-[10px] font-medium text-indigo-500">
                            (−{formatRs(calc.creditVal)} cr.)
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Live Batch Totals & Confirm Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-bold text-slate-900 dark:text-white">
              Selected: {selectedMembers.length}
            </span>
            {selectedMembers.length > 0 && (
              <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                Base {formatRs(batchSummary.base)}
                {batchSummary.fine > 0 ? ` + Fine ${formatRs(batchSummary.fine)}` : ""}
                {batchSummary.adv > 0 ? ` + Adv ${formatRs(batchSummary.adv)}` : ""}
                {batchSummary.credit > 0 ? ` − Credit ${formatRs(batchSummary.credit)}` : ""} ={" "}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  Bank Cash {formatRs(batchSummary.cash)}
                </strong>
              </span>
            )}
          </div>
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
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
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

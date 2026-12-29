"use client";

import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  Upload,
  Loader2,
  Landmark,
  Wallet,
  Copy,
  Check,
  Users,
  Plus,
  X,
  Info,
  Lock,
  CheckSquare,
} from "lucide-react";
import { AppModal } from "@/components/ui/Modal";
import { NepaliMonthPicker } from "@/components/ui/NepaliMonthPicker";
import NepaliDatePicker from "@/components/dashboard/NepaliDatePicker";
import { formatRs } from "@/components/ui/Primitives";
import { getCurrentNepaliDate, parseNepaliMonth } from "@/lib/domain/nepali-date";
import { calculateDepositBreakdown, type DepositType } from "@/lib/domain/deposit-math";
import { compressImageFile } from "@/lib/utils/compress-image";
import { createDeposit, createMultipleDeposits } from "@/lib/actions/deposit";
import { useLinkedMonthStatusQuery } from "@/hooks/queries/useDashboardQueries";

export interface SwitchableAccount {
  _id: string;
  name: string;
  accountNumber?: string;
  advanceBalance?: number;
  relationship?: string;
  profileImage?: string;
  isMinor?: boolean;
  allowFamilySwitch?: boolean;
}

export default function SubmitDepositForm({
  open,
  memberData,
  organization,
  linkedAccounts = [],
  defaultMonth,
  onClose,
  onSuccess,
}: {
  open: boolean;
  memberData: any;
  organization: any;
  linkedAccounts?: SwitchableAccount[];
  defaultMonth?: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const todayBs = getCurrentNepaliDate();
  const parsedDefault = defaultMonth ? parseNepaliMonth(defaultMonth) : null;
  const monthlyFee = organization?.config?.monthlyDepositAmount ?? 1000;
  const lateFee = organization?.config?.lateFee ?? 30;

  const [month, setMonth] = useState(
    parsedDefault?.valid ? parsedDefault.monthName : todayBs.monthName || "Baisakh"
  );
  const [year, setYear] = useState(
    parsedDefault?.valid ? parsedDefault.year : todayBs.year || 2083
  );
  const [depositType, setDepositType] = useState<DepositType>("MONTHLY");
  const [depositDate, setDepositDate] = useState<Date>(new Date());
  const [cashAmount, setCashAmount] = useState<string>(String(monthlyFee));
  const [useCredit, setUseCredit] = useState(false);
  const [remarks, setRemarks] = useState("");
  const [proofUrl, setProofUrl] = useState<string>("");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [copiedAcc, setCopiedAcc] = useState(false);

  // Additional linked family/minor accounts included in this single receipt submission!
  const otherLinked = useMemo(
    () => linkedAccounts.filter((a) => a._id !== memberData?.user?._id),
    [linkedAccounts, memberData?.user?._id]
  );
  const [extraAccountIds, setExtraAccountIds] = useState<string[]>([]);
  const [extraAmounts, setExtraAmounts] = useState<Record<string, string>>({});
  const [extraUseCredits, setExtraUseCredits] = useState<Record<string, boolean>>({});

  const availableCredit = Math.max(0, Number(memberData?.user?.advanceBalance) || 0);
  const targetMonthStr = `${month} ${year}`;

  // Live per-account paid/pending status check for duplicate-month lock across ALL linked family accounts!
  const allCandidateIds = useMemo(
    () =>
      [memberData?.user?._id, ...otherLinked.map((a) => a._id)].filter(Boolean) as string[],
    [memberData?.user?._id, otherLinked]
  );
  const { data: linkedStatusMap = {} } = useLinkedMonthStatusQuery(
    targetMonthStr,
    allCandidateIds,
    open && allCandidateIds.length > 0
  );

  const primaryMonthStatus = linkedStatusMap[memberData?.user?._id]?.status;

  // Detect if the active member already has an APPROVED or PENDING MONTHLY deposit for this month
  const alreadyPaidPrimary = useMemo(() => {
    if (primaryMonthStatus === "APPROVED" || primaryMonthStatus === "PENDING") return true;
    const timeline = memberData?.timeline || [];
    const targetNorm = parseNepaliMonth(targetMonthStr).normalized.toLowerCase();
    return timeline.some(
      (t: any) =>
        t.type === "DEPOSIT" &&
        t.depositType === "MONTHLY" &&
        (t.status === "APPROVED" || t.status === "PENDING") &&
        parseNepaliMonth(t.month || "").normalized.toLowerCase() === targetNorm
    );
  }, [primaryMonthStatus, memberData?.timeline, targetMonthStr]);

  const isAccountLockedForMonthly = (uid: string) => {
    if (depositType !== "MONTHLY") return false;
    const st = linkedStatusMap[uid]?.status;
    return st === "APPROVED" || st === "PENDING";
  };

  const unpaidLinkedAccounts = useMemo(
    () => otherLinked.filter((a) => !isAccountLockedForMonthly(a._id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [otherLinked, linkedStatusMap, depositType]
  );

  const [includePrimary, setIncludePrimary] = useState(true);
  const effectiveIncludePrimary =
    depositType === "ADVANCE" ? true : !alreadyPaidPrimary ? true : includePrimary;

  const breakdown = useMemo(
    () =>
      calculateDepositBreakdown({
        depositType,
        targetMonth: targetMonthStr,
        depositDate,
        monthlyDepositAmount: monthlyFee,
        lateFee,
        cashAmount: Math.max(0, Number(cashAmount) || 0),
        creditUsed: useCredit && !alreadyPaidPrimary ? availableCredit : 0,
        availableCredit,
        alreadyPaidForMonth: depositType === "MONTHLY" && alreadyPaidPrimary,
      }),
    [
      depositType,
      targetMonthStr,
      depositDate,
      monthlyFee,
      lateFee,
      cashAmount,
      useCredit,
      availableCredit,
      alreadyPaidPrimary,
    ]
  );

  // Standard required due for a linked account for the chosen month & date
  const linkedBaseBreakdown = useMemo(
    () =>
      calculateDepositBreakdown({
        depositType,
        targetMonth: targetMonthStr,
        depositDate,
        monthlyDepositAmount: monthlyFee,
        lateFee,
        cashAmount: monthlyFee + lateFee,
        creditUsed: 0,
        availableCredit: 0,
      }),
    [depositType, targetMonthStr, depositDate, monthlyFee, lateFee]
  );

  const selectedExtraAccounts = useMemo(
    () =>
      otherLinked.filter(
        (a) => extraAccountIds.includes(a._id) && !isAccountLockedForMonthly(a._id)
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [otherLinked, extraAccountIds, linkedStatusMap, depositType]
  );

  const selectAllUnpaidLinked = () => {
    const unpaidIds = unpaidLinkedAccounts.map((a) => a._id);
    setExtraAccountIds(unpaidIds);
    setExtraAmounts((prev) => {
      const next = { ...prev };
      for (const id of unpaidIds) {
        if (!next[id]) {
          next[id] = String(
            depositType === "MONTHLY" ? linkedBaseBreakdown.requiredTotal : monthlyFee
          );
        }
      }
      return next;
    });
    if (alreadyPaidPrimary && depositType === "MONTHLY") {
      setIncludePrimary(false);
    }
  };

  const toggleExtraAccount = (acc: SwitchableAccount) => {
    if (isAccountLockedForMonthly(acc._id)) {
      toast.error(
        `${acc.name} already has a ${linkedStatusMap[acc._id]?.status?.toLowerCase()} monthly deposit for ${targetMonthStr} (locked against duplicates).`
      );
      return;
    }
    setExtraAccountIds((prev) => {
      if (prev.includes(acc._id)) {
        return prev.filter((id) => id !== acc._id);
      }
      setExtraAmounts((aPrev) => ({
        ...aPrev,
        [acc._id]: String(
          depositType === "MONTHLY" ? linkedBaseBreakdown.requiredTotal : monthlyFee
        ),
      }));
      return [...prev, acc._id];
    });
  };

  const grandTotalCash = useMemo(() => {
    const primaryCash = effectiveIncludePrimary ? Math.max(0, Number(cashAmount) || 0) : 0;
    const extrasCash = selectedExtraAccounts.reduce((sum, acc) => {
      const val = Math.max(
        0,
        Number(extraAmounts[acc._id] ?? linkedBaseBreakdown.requiredTotal) || 0
      );
      return sum + val;
    }, 0);
    return primaryCash + extrasCash;
  }, [
    effectiveIncludePrimary,
    cashAmount,
    selectedExtraAccounts,
    extraAmounts,
    linkedBaseBreakdown.requiredTotal,
  ]);

  const handleCopyAccount = async () => {
    const accNo = organization?.bankDetails?.accountNo;
    if (!accNo) return;
    try {
      await navigator.clipboard.writeText(accNo);
      setCopiedAcc(true);
      toast.success("Bank account number copied.");
      setTimeout(() => setCopiedAcc(false), 2000);
    } catch {
      toast.error("Copy failed.");
    }
  };

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    try {
      const compressed = await compressImageFile(file, { maxDimension: 1400, quality: 0.82 });
      const fd = new FormData();
      fd.append("file", compressed);
      fd.append("category", "proofs");
      const res = await fetch("/api/v1/uploads", {
        method: "POST",
        body: fd,
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        toast.error(json?.error || "Image upload failed");
        return;
      }
      setProofUrl(json.url);
      toast.success("Receipt uploaded.");
    } catch {
      toast.error("Could not upload receipt image.");
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cash = Math.max(0, Number(cashAmount) || 0);
    const creditToUse =
      useCredit && !alreadyPaidPrimary
        ? Math.min(availableCredit, breakdown.requiredTotal)
        : 0;

    if (cash <= 0 && creditToUse <= 0 && selectedExtraAccounts.length === 0) {
      toast.error("Please enter a valid deposit amount or apply advance credit.");
      return;
    }

    const orgId = organization?._id || memberData.user.organizationId;

    setSubmitting(true);
    try {
      if (selectedExtraAccounts.length === 0) {
        const res = await createDeposit({
          userId: memberData.user._id,
          organizationId: orgId,
          amount: cash,
          creditUsed: creditToUse,
          month: targetMonthStr,
          depositDate,
          depositType,
          proof: proofUrl,
          remarks,
          status: "PENDING",
        });

        if (!res.success) {
          toast.error(res.error || "Submission failed");
          return;
        }
        if ("convertedToAdvance" in res && res.convertedToAdvance) {
          toast.success(
            `Already paid for ${targetMonthStr} — submitted as Advance Credit for verification!`
          );
        } else {
          toast.success("Deposit submitted for administrator verification.");
        }
        onSuccess();
        return;
      }

      // Multi-account linked family deposit submission (ONE shared receipt!)
      const totalAccountCount =
        (effectiveIncludePrimary ? 1 : 0) + selectedExtraAccounts.length;
      const items = [
        ...(effectiveIncludePrimary
          ? [
              {
                userId: memberData.user._id,
                organizationId: orgId,
                amount: cash,
                creditUsed: creditToUse,
                month: targetMonthStr,
                depositDate,
                depositType,
                proof: proofUrl,
                remarks:
                  remarks || `Combined family deposit (${totalAccountCount} accounts)`,
                status: "PENDING" as const,
              },
            ]
          : []),
        ...selectedExtraAccounts.map((acc) => {
          const accCash = Math.max(
            0,
            Number(extraAmounts[acc._id] ?? linkedBaseBreakdown.requiredTotal) || 0
          );
          const accAvail = Math.max(0, Number(acc.advanceBalance) || 0);
          const accCredit = extraUseCredits[acc._id]
            ? Math.min(accAvail, linkedBaseBreakdown.requiredTotal)
            : 0;
          return {
            userId: acc._id,
            organizationId: orgId,
            amount: accCash,
            creditUsed: accCredit,
            month: targetMonthStr,
            depositDate,
            depositType,
            proof: proofUrl,
            remarks:
              remarks ||
              `Combined family deposit by ${memberData.user.name} (${totalAccountCount} account${totalAccountCount > 1 ? "s" : ""})`,
            status: "PENDING" as const,
          };
        }),
      ];

      const res = await createMultipleDeposits(items);
      if (!res.success) {
        toast.error(res.error || "Multi-account submission failed");
        return;
      }
      const count = "count" in res ? res.count : items.length;
      toast.success(
        `Submitted ${count} linked deposits for ${targetMonthStr}! (Any already-paid month was auto-credited as Advance.)`
      );
      onSuccess();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppModal
      open={open}
      onClose={onClose}
      title="Upload Deposit"
      subtitle={`Primary: ${memberData?.user?.name || "Member"} (#${memberData?.user?.accountNumber || ""})`}
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Organization Bank Info / QR with 1-Click Copy */}
        {organization?.bankDetails && (
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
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
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 cursor-pointer"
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
                alt="Organization Bank QR"
                className="w-16 h-16 rounded-lg object-contain bg-white p-1 border border-slate-200 shrink-0"
              />
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Target Month (BS)
            </label>
            <NepaliMonthPicker
              month={month}
              year={year}
              baselineMonth={organization?.financials?.initialOpeningMonth}
              baselineYear={organization?.financials?.initialOpeningYear}
              onChange={(m, y) => {
                setMonth(m);
                setYear(y);
              }}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Deposit Type
            </label>
            <select
              value={depositType}
              onChange={(e) => setDepositType(e.target.value as DepositType)}
              className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="MONTHLY">Monthly Savings</option>
              <option value="ADVANCE">Advance Credit Top-up</option>
            </select>
          </div>
        </div>

        {/* Duplicate Month Lock / Auto-Advance Notice */}
        {depositType === "MONTHLY" && alreadyPaidPrimary && (
          <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 space-y-2 text-xs text-indigo-900 dark:text-indigo-200">
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-indigo-600 dark:text-indigo-400" />
              <span>
                <strong>{targetMonthStr}</strong> is already{" "}
                <strong>{(primaryMonthStatus || "PAID").toLowerCase()}</strong> for{" "}
                <strong>{memberData?.user?.name}</strong> (duplicate monthly deposit locked).
                {otherLinked.length > 0
                  ? " You can pay only for unpaid linked family accounts below, or include yours as Advance Credit."
                  : " Submitting cash for this month will automatically credit your Advance Wallet (Rs. 0 fine)."}
              </span>
            </div>
            {selectedExtraAccounts.length > 0 && (
              <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePrimary}
                  onChange={(e) => setIncludePrimary(e.target.checked)}
                  className="rounded border-indigo-300 text-indigo-600"
                />
                Include {memberData?.user?.name} as Advance Credit top-up
              </label>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <NepaliDatePicker
            label="Payment Date (BS)"
            value={depositDate}
            onChange={setDepositDate}
            disableFuture
          />

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {selectedExtraAccounts.length > 0
                ? `${memberData?.user?.name?.split(" ")[0]}'s Cash (Rs.)`
                : "Cash / Bank Transfer (Rs.)"}
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={cashAmount}
              onChange={(e) => setCashAmount(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm tabular-nums"
            />
          </div>
        </div>

        {availableCredit > 0 && depositType === "MONTHLY" && !alreadyPaidPrimary && (
          <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-500/10 cursor-pointer">
            <span className="flex items-center gap-2 text-sm font-medium">
              <Wallet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Apply My Advance Credit ({formatRs(availableCredit)})
            </span>
            <input
              type="checkbox"
              checked={useCredit}
              onChange={(e) => {
                const checked = e.target.checked;
                setUseCredit(checked);
                if (checked) {
                  const needed = Math.max(0, breakdown.requiredTotal - availableCredit);
                  setCashAmount(String(needed));
                } else {
                  setCashAmount(String(breakdown.requiredTotal));
                }
              }}
              className="rounded border-slate-300 text-indigo-600"
            />
          </label>
        )}

        {/* Add Linked Family / Minor Account(s) with Per-Account Duplicate-Month Lock! */}
        {otherLinked.length > 0 && (
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-emerald-600" />
                Bundle Linked Family Accounts (1 Shared Receipt)
              </p>
              {unpaidLinkedAccounts.length > 0 && (
                <button
                  type="button"
                  onClick={selectAllUnpaidLinked}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  Select All Unpaid ({unpaidLinkedAccounts.length})
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {otherLinked.map((acc) => {
                const locked = isAccountLockedForMonthly(acc._id);
                const st = linkedStatusMap[acc._id]?.status;
                const added = !locked && extraAccountIds.includes(acc._id);
                return (
                  <button
                    key={acc._id}
                    type="button"
                    disabled={locked}
                    onClick={() => toggleExtraAccount(acc)}
                    title={
                      locked
                        ? `Duplicate lock: ${acc.name} is already ${st?.toLowerCase()} for ${targetMonthStr}`
                        : `Include ${acc.name}`
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      locked
                        ? "bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400 cursor-not-allowed"
                        : added
                          ? "bg-emerald-600 text-white border-emerald-600 cursor-pointer"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-emerald-400 cursor-pointer"
                    }`}
                  >
                    {locked ? (
                      <Lock className="w-3 h-3" />
                    ) : added ? (
                      <X className="w-3 h-3" />
                    ) : (
                      <Plus className="w-3 h-3" />
                    )}
                    <span>
                      {acc.name} (#{acc.accountNumber})
                    </span>
                    {locked && (
                      <span className="text-[10px] font-bold uppercase opacity-80">
                        • {st === "APPROVED" ? "Paid" : "Pending"}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {selectedExtraAccounts.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                {selectedExtraAccounts.map((acc) => {
                  const accAvail = Math.max(0, Number(acc.advanceBalance) || 0);
                  const accUsingCredit = Boolean(extraUseCredits[acc._id]);
                  return (
                    <div
                      key={acc._id}
                      className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {acc.name}{" "}
                          <span className="text-slate-400 font-normal">
                            ({acc.relationship || "Linked"})
                          </span>
                        </p>
                        {accAvail > 0 && depositType === "MONTHLY" && (
                          <label className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 cursor-pointer mt-0.5">
                            <input
                              type="checkbox"
                              checked={accUsingCredit}
                              onChange={(e) => {
                                const c = e.target.checked;
                                setExtraUseCredits((p) => ({ ...p, [acc._id]: c }));
                                if (c) {
                                  const needed = Math.max(
                                    0,
                                    linkedBaseBreakdown.requiredTotal - accAvail
                                  );
                                  setExtraAmounts((p) => ({ ...p, [acc._id]: String(needed) }));
                                } else {
                                  setExtraAmounts((p) => ({
                                    ...p,
                                    [acc._id]: String(linkedBaseBreakdown.requiredTotal),
                                  }));
                                }
                              }}
                              className="rounded border-slate-300 text-indigo-600"
                            />
                            Use credit ({formatRs(accAvail)})
                          </label>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-500">Rs.</span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={
                            extraAmounts[acc._id] ?? String(linkedBaseBreakdown.requiredTotal)
                          }
                          onChange={(e) =>
                            setExtraAmounts((p) => ({ ...p, [acc._id]: e.target.value }))
                          }
                          aria-label={`Amount for ${acc.name}`}
                          className="w-24 h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-right tabular-nums font-semibold"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Clear Live Summary */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-500">Recorded Type (Primary)</span>
            <span className="font-bold text-slate-900 dark:text-white">
              {breakdown.effectiveType}
              {breakdown.convertedFromDuplicate ? " (Auto from Duplicate)" : ""}
            </span>
          </div>
          {!alreadyPaidPrimary && depositType === "MONTHLY" && (
            <div className="flex justify-between">
              <span className="text-slate-500">Required for {targetMonthStr}</span>
              <span className="font-semibold tabular-nums">
                {formatRs(breakdown.requiredTotal)}
              </span>
            </div>
          )}
          {breakdown.fineApplied > 0 && (
            <div className="flex justify-between text-rose-600 dark:text-rose-400">
              <span>Late Fee (Flat 1×)</span>
              <span className="font-semibold tabular-nums">
                +{formatRs(breakdown.fineApplied)}
              </span>
            </div>
          )}
          {breakdown.creditUsed > 0 && (
            <div className="flex justify-between text-indigo-600 dark:text-indigo-400">
              <span>Credit Applied</span>
              <span className="font-semibold tabular-nums">−{formatRs(breakdown.creditUsed)}</span>
            </div>
          )}
          {breakdown.advancedPayment > 0 && (
            <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
              <span>Added to Advance Wallet</span>
              <span className="font-semibold tabular-nums">
                +{formatRs(breakdown.advancedPayment)}
              </span>
            </div>
          )}
          {selectedExtraAccounts.length > 0 && (
            <div className="flex justify-between pt-2 mt-1 border-t border-slate-200 dark:border-slate-800 text-sm font-extrabold text-emerald-700 dark:text-emerald-300">
              <span>
                Combined Transfer Total (
                {(effectiveIncludePrimary ? 1 : 0) + selectedExtraAccounts.length} account
                {(effectiveIncludePrimary ? 1 : 0) + selectedExtraAccounts.length === 1 ? "" : "s"})
              </span>
              <span className="tabular-nums">{formatRs(grandTotalCash)}</span>
            </div>
          )}
        </div>

        {/* Cloudinary Receipt Upload */}
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
            Payment Receipt Screenshot (JPG / PNG / WebP)
          </label>
          <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 transition-colors cursor-pointer">
            {uploading ? (
              <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
            ) : proofUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={proofUrl}
                alt="Uploaded receipt"
                className="max-h-32 rounded-lg object-contain"
              />
            ) : (
              <>
                <Upload className="w-5 h-5 text-slate-400" />
                <span className="text-xs text-slate-500">
                  Click to attach receipt photo (max 5 MB)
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
                  if (f) handleFileUpload(f);
                }}
              />
          </label>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
            Remarks (optional)
          </label>
          <input
            type="text"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="e.g. eSewa / ConnectIPS Ref #"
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
            disabled={submitting || uploading}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {selectedExtraAccounts.length > 0
              ? `Submit ${(effectiveIncludePrimary ? 1 : 0) + selectedExtraAccounts.length} Deposit${
                  (effectiveIncludePrimary ? 1 : 0) + selectedExtraAccounts.length === 1 ? "" : "s"
                }`
              : "Submit Deposit"}
          </button>
        </div>
      </form>
    </AppModal>
  );
}

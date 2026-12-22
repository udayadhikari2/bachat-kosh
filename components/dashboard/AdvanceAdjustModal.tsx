"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { ShieldCheck, Loader2, Wallet, History } from "lucide-react";
import { AppModal } from "@/components/ui/Modal";
import { ConfirmPasswordModal } from "@/components/ui/ConfirmPasswordModal";
import { formatRs } from "@/components/ui/Primitives";
import { formatNepaliDate } from "@/lib/domain/nepali-date";
import {
  adjustMemberAdvanceBalance,
  getMemberAdvanceAudit,
} from "@/lib/actions/user";

export default function AdvanceAdjustModal({
  member,
  onClose,
  onSuccess,
}: {
  member: { _id: string; name: string; accountNumber?: string; advanceBalance?: number } | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [audit, setAudit] = useState<any | null>(null);
  const [newBalance, setNewBalance] = useState("");
  const [reason, setReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (!member?._id) return;
    setLoading(true);
    setNewBalance(String(member.advanceBalance ?? 0));
    setReason("");
    getMemberAdvanceAudit(member._id)
      .then((res) => {
        if (res.success && "data" in res && res.data) {
          setAudit(res.data);
          setNewBalance(String(res.data.member.storedBalance ?? 0));
        }
      })
      .finally(() => setLoading(false));
  }, [member]);

  if (!member) return null;

  const currentStored = audit?.member?.storedBalance ?? member.advanceBalance ?? 0;
  const parsedNew = Number(newBalance);
  const delta = Number.isFinite(parsedNew) ? parsedNew - currentStored : 0;

  const handleRequestConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(parsedNew) || parsedNew < 0) {
      toast.error("Enter a valid non-negative balance.");
      return;
    }
    if (reason.trim().length < 5) {
      toast.error("Provide an audit reason (minimum 5 characters).");
      return;
    }
    setConfirmOpen(true);
  };

  const handleApply = async () => {
    const res = await adjustMemberAdvanceBalance({
      targetUserId: member._id,
      newBalance: parsedNew,
      reason: reason.trim(),
    });
    if (!res.success) {
      toast.error(res.error || "Failed to adjust advance balance.");
      return;
    }
    toast.success("Member advance balance adjusted (organization accounts untouched).");
    onSuccess();
    onClose();
  };

  return (
    <>
      <AppModal
        open={Boolean(member)}
        onClose={onClose}
        title={`Adjust Advance Wallet — ${member.name}`}
        subtitle={`Account #${member.accountNumber || "N/A"}`}
        maxWidth="max-w-xl"
      >
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
            Loading wallet breakdown...
          </div>
        ) : (
          <div className="space-y-5">
            {/* Zero Account Impact Guarantee Banner */}
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <div>
                <p className="font-bold">Non-Ledger Correction (Zero Account Impact)</p>
                <p className="mt-0.5 opacity-90">
                  Editing this wallet modifies ONLY this member&apos;s advance balance and logs an
                  audit entry. Bank Ledger, Deposits, Loans, and Financial Statements are{" "}
                  <strong>NOT modified</strong>.
                </p>
              </div>
            </div>

            {/* Origin Breakdown */}
            {audit?.breakdown && (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 pb-1.5 border-b border-slate-200 dark:border-slate-800">
                  <Wallet className="w-3.5 h-3.5 text-indigo-600" />
                  Wallet Origin Breakdown
                </p>
                <div className="flex justify-between">
                  <span className="text-slate-500">Deposit Overpayments / Direct Advances</span>
                  <span className="tabular-nums font-medium">
                    +{formatRs(audit.breakdown.depositAdvanceInflow)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Loan Settlement Advance Surplus</span>
                  <span className="tabular-nums font-medium">
                    +{formatRs(audit.breakdown.loanAdvanceInflow)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Advance Credit Used in Deposits</span>
                  <span className="tabular-nums font-medium text-rose-600">
                    −{formatRs(audit.breakdown.depositCreditUsed)}
                  </span>
                </div>
                {audit.breakdown.priorAdjustmentsDelta !== 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Prior Non-Ledger Adjustments</span>
                    <span className="tabular-nums font-medium text-indigo-600">
                      {audit.breakdown.priorAdjustmentsDelta > 0 ? "+" : ""}
                      {formatRs(audit.breakdown.priorAdjustmentsDelta)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-800 font-bold">
                  <span>Stored Member Wallet</span>
                  <span className="tabular-nums text-slate-900 dark:text-white">
                    {formatRs(currentStored)}
                  </span>
                </div>
                {Math.abs(audit.breakdown.unexplainedDrift) > 0 && (
                  <div className="flex justify-between text-amber-700 dark:text-amber-300 font-semibold">
                    <span>Detected Historical Drift</span>
                    <span className="tabular-nums">
                      {audit.breakdown.unexplainedDrift > 0 ? "+" : ""}
                      {formatRs(audit.breakdown.unexplainedDrift)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Edit Form */}
            <form onSubmit={handleRequestConfirm} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    New Advance Balance (Rs.)
                  </label>
                  <div className="flex items-center gap-2 text-xs">
                    {audit?.breakdown &&
                      Math.abs(audit.breakdown.unexplainedDrift) > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setNewBalance(
                              String(Math.max(0, audit.breakdown.expectedWithAdjustments))
                            )
                          }
                          className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        >
                          Sync to Computed ({formatRs(Math.max(0, audit.breakdown.expectedWithAdjustments))})
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => setNewBalance("0")}
                      className="font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      Set to Rs. 0
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={newBalance}
                  onChange={(e) => setNewBalance(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-bold tabular-nums"
                />
                {delta !== 0 && (
                  <p
                    className={`mt-1 text-xs font-semibold tabular-nums ${
                      delta > 0 ? "text-emerald-600" : "text-rose-600"
                    }`}
                  >
                    Wallet Change: {delta > 0 ? "+" : ""}
                    {formatRs(delta)} (Bank Ledger change: Rs. 0)
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Audit Reason (Required)
                </label>
                <input
                  type="text"
                  required
                  minLength={5}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Cleared historical excess fine discrepancy — bank cash unchanged"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Apply Wallet Adjustment
                </button>
              </div>
            </form>

            {/* Prior Adjustment History */}
            {audit?.adjustments?.length > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <p className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" />
                  Previous Non-Ledger Adjustments
                </p>
                <div className="max-h-36 overflow-y-auto space-y-1.5">
                  {audit.adjustments.map((adj: any) => (
                    <div
                      key={adj._id}
                      className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          {formatRs(adj.previousBalance)} → {formatRs(adj.newBalance)}
                        </p>
                        <p className="text-slate-500 truncate">{adj.reason}</p>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {formatNepaliDate(adj.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </AppModal>

      <ConfirmPasswordModal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirmed={handleApply}
        title="Confirm Non-Ledger Wallet Adjustment"
        description={`Update ${member.name}'s advance wallet from ${formatRs(currentStored)} to ${formatRs(parsedNew)}. Bank Ledger and financial reports will remain unchanged.`}
        confirmLabel="Verify & Update Wallet"
        danger={false}
      />
    </>
  );
}

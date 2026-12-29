"use client";

import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Plus, Eye, Trash2, ArrowRightLeft, Loader2, Wallet } from "lucide-react";
import { StatusBadge, EmptyState, formatRs } from "@/components/ui/Primitives";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { ProofViewerModal } from "@/components/ui/ProofViewerModal";
import { AppModal } from "@/components/ui/Modal";
import { MemberSearchPicker } from "@/components/ui/MemberSearchPicker";
import { formatNepaliDate, getCurrentNepaliMonthStr } from "@/lib/domain/nepali-date";
import { cancelPendingDeposit } from "@/lib/actions/deposit";
import { transferMemberCreditDirect } from "@/lib/actions/aggregation";
import { useUsersQuery } from "@/hooks/queries/useDashboardQueries";

export default function MemberDepositTab({
  memberData,
  organization,
  onOpenDeposit,
  onRefresh,
}: {
  memberData: any;
  organization: any;
  onOpenDeposit: (month?: string) => void;
  onRefresh: () => void;
}) {
  const user = memberData?.user;
  const timeline = memberData?.timeline || [];
  const currentMonthStr = getCurrentNepaliMonthStr();

  const deposits = useMemo(
    () => timeline.filter((t: any) => t.type === "DEPOSIT"),
    [timeline]
  );

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const totalPages = Math.max(1, Math.ceil(deposits.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedDeposits = useMemo(
    () => deposits.slice((safePage - 1) * pageSize, safePage * pageSize),
    [deposits, safePage, pageSize]
  );

  const [proofTarget, setProofTarget] = useState<{ id: string | null; url?: string | null }>({
    id: null,
  });
  const [transferOpen, setTransferOpen] = useState(false);
  const [destMemberId, setDestMemberId] = useState("");
  const [transferAmount, setTransferAmount] = useState("");
  const [transferRemarks, setTransferRemarks] = useState("");
  const [transferring, setTransferring] = useState(false);

  const { data: orgMembers = [] } = useUsersQuery(
    organization?._id || user?.organizationId,
    transferOpen
  );

  const handleCancelPending = async (depositId: string) => {
    const res = await cancelPendingDeposit(depositId);
    if (!res.success) {
      toast.error(res.error || "Could not cancel deposit");
      return;
    }
    toast.success("Pending deposit cancelled.");
    onRefresh();
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!destMemberId) {
      toast.error("Select a recipient member.");
      return;
    }
    setTransferring(true);
    try {
      const res = await transferMemberCreditDirect({
        senderId: user._id,
        targetMemberId: destMemberId,
        amount: Number(transferAmount) || 0,
        remarks: transferRemarks,
      });
      if (!res.success) {
        toast.error(res.error || "Transfer failed");
        return;
      }
      toast.success("Advance credit transferred.");
      setTransferOpen(false);
      setDestMemberId("");
      setTransferAmount("");
      setTransferRemarks("");
      onRefresh();
    } finally {
      setTransferring(false);
    }
  };

  const advanceBalance = user?.advanceBalance || 0;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Monthly Deposit Card */}
        <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Current Period ({currentMonthStr})
            </p>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-1">
              {formatRs(organization?.config?.monthlyDepositAmount ?? 1000)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Flat late fee: {formatRs(organization?.config?.lateFee ?? 30)} after month-end
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenDeposit(currentMonthStr)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            Pay Now
          </button>
        </div>

        {/* Advance Credit Card */}
        <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5" />
              Advance Credit Wallet
            </p>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-1">
              {formatRs(advanceBalance)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Transferable to any active member in your Kosh
            </p>
          </div>
          <button
            type="button"
            disabled={advanceBalance <= 0}
            onClick={() => setTransferOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-sm font-semibold disabled:opacity-40 cursor-pointer shrink-0"
          >
            <ArrowRightLeft className="w-4 h-4" />
            Transfer
          </button>
        </div>
      </div>

      {/* Deposit History */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Deposit History ({deposits.length})
          </h2>
        </div>

        {deposits.length === 0 ? (
          <EmptyState
            title="No deposits recorded yet"
            description="Submit your first monthly savings deposit to begin tracking your history."
          />
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {paginatedDeposits.map((dep: any) => (
              <div
                key={dep.id}
                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {dep.month || dep.title}
                    </p>
                    <span className="text-xs px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                      {dep.depositType || "MONTHLY"}
                    </span>
                    <StatusBadge status={dep.status} />
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {formatNepaliDate(dep.date)}
                    {dep.details ? ` • ${dep.details}` : ""}
                  </p>
                  {dep.rejectionReason && (
                    <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">
                      Rejection reason: {dep.rejectionReason}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  <div className="text-right tabular-nums">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {formatRs(dep.amount || dep.advancedPayment)}
                    </p>
                    {dep.fineApplied > 0 && (
                      <p className="text-xs text-rose-600">Fine: +{formatRs(dep.fineApplied)}</p>
                    )}
                    {dep.creditUsed > 0 && (
                      <p className="text-xs text-indigo-600">Credit: −{formatRs(dep.creditUsed)}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {dep.hasProof && (
                      <button
                        type="button"
                        onClick={() => setProofTarget({ id: dep.id, url: dep.proof || null })}
                        aria-label="View receipt"
                        title="View Receipt"
                        className="p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-500/15 cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    )}
                    {dep.status === "PENDING" && (
                      <button
                        type="button"
                        onClick={() => handleCancelPending(dep.id)}
                        aria-label="Cancel pending deposit"
                        title="Cancel Pending Submission"
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        {deposits.length > 0 && (
          <PaginationBar
            currentPage={safePage}
            totalPages={totalPages}
            totalItems={deposits.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        )}
      </div>

      <ProofViewerModal
        depositId={proofTarget.id}
        directUrl={proofTarget.url}
        onClose={() => setProofTarget({ id: null })}
      />

      <AppModal
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="Transfer Advance Credit"
        subtitle={`Available balance: ${formatRs(advanceBalance)}`}
      >
        <form onSubmit={handleTransfer} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">Recipient Member</label>
            <MemberSearchPicker
              members={orgMembers.filter((m: any) => m._id !== user?._id)}
              selectedId={destMemberId}
              onSelect={(m) => setDestMemberId(m?._id || "")}
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Amount (Rs.)</label>
            <input
              type="number"
              min="1"
              max={advanceBalance}
              required
              value={transferAmount}
              onChange={(e) => setTransferAmount(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Note (optional)</label>
            <input
              type="text"
              value={transferRemarks}
              onChange={(e) => setTransferRemarks(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTransferOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={transferring}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {transferring && <Loader2 className="w-4 h-4 animate-spin" />}
              Send Credit
            </button>
          </div>
        </form>
      </AppModal>
    </div>
  );
}

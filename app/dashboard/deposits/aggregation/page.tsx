"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import {
  Plus,
  Download,
  Edit3,
  Trash2,
  ArrowRightLeft,
  Search,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from "lucide-react";
import PageHeader from "@/components/dashboard/PageHeader";
import { NepaliMonthPicker } from "@/components/ui/NepaliMonthPicker";
import { MemberSearchPicker } from "@/components/ui/MemberSearchPicker";
import { AppModal } from "@/components/ui/Modal";
import { ConfirmPasswordModal } from "@/components/ui/ConfirmPasswordModal";
import { EmptyState, TableSkeleton, formatRs } from "@/components/ui/Primitives";
import { formatNepaliDate, getCurrentNepaliDate } from "@/lib/domain/nepali-date";
import {
  useAggregationsQuery,
  useInvalidateFinance,
  useOverviewQuery,
  useUsersQuery,
} from "@/hooks/queries/useDashboardQueries";
import {
  createAggregation,
  deleteAggregation,
  transferAggregationCredit,
  updateAggregation,
} from "@/lib/actions/aggregation";

export default function AggregationsPage() {
  const { data: session } = useSession();
  const user = session?.user as { role?: string; organizationId?: string } | undefined;
  const isPrimaryAdmin = user?.role === "ADMIN";
  const orgId = user?.organizationId || "";

  const todayBs = getCurrentNepaliDate();
  const [month, setMonth] = useState("all");
  const [year, setYear] = useState(todayBs.year || 2083);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const monthStr = month === "all" ? "all" : `${month} ${year}`;
  const { data, isLoading } = useAggregationsQuery({
    month: monthStr,
    search: search.trim() || undefined,
    page,
    limit: 15,
  });
  const { data: overviewData } = useOverviewQuery("all");
  const { data: members = [] } = useUsersQuery(orgId, Boolean(orgId));
  const invalidateFinance = useInvalidateFinance();

  const items = data?.data || [];
  const pagination = data?.pagination;
  const baseline = overviewData?.baseline;

  // Create / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [type, setType] = useState<"NAV" | "MISCELLANEOUS" | "ADVANCE">("NAV");
  const [memberId, setMemberId] = useState("");
  const [amount, setAmount] = useState("");
  const [entryMonth, setEntryMonth] = useState(todayBs.monthName || "Baisakh");
  const [entryYear, setEntryYear] = useState(todayBs.year || 2083);
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);

  // Transfer modal
  const [transferTarget, setTransferTarget] = useState<any | null>(null);
  const [destMemberId, setDestMemberId] = useState("");
  const [transferAmount, setTransferAmount] = useState("");
  const [transferring, setTransferring] = useState(false);

  // Delete confirm
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const openCreate = () => {
    setEditingId(null);
    setType("NAV");
    setMemberId("");
    setAmount("");
    setEntryMonth(todayBs.monthName || "Baisakh");
    setEntryYear(todayBs.year || 2083);
    setRemarks("");
    setFormOpen(true);
  };

  const openEdit = (row: any) => {
    setEditingId(row._id);
    setType(row.type);
    // FIXED: Safely unwrap populated memberId._id!
    setMemberId(typeof row.memberId === "object" ? row.memberId?._id || "" : row.memberId || "");
    setAmount(String(row.amount || ""));
    const [mName, yStr] = String(row.month || "").split(" ");
    setEntryMonth(mName || todayBs.monthName || "Baisakh");
    setEntryYear(Number(yStr) || todayBs.year || 2083);
    setRemarks(row.remarks || "");
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      toast.error("Enter a valid amount greater than zero.");
      return;
    }
    if (type === "ADVANCE" && !memberId) {
      toast.error("Select a member for ADVANCE credit.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        organizationId: orgId,
        type,
        memberId: type === "ADVANCE" ? memberId : undefined,
        amount: num,
        month: `${entryMonth} ${entryYear}`,
        remarks,
      };

      const res = editingId
        ? await updateAggregation(editingId, payload)
        : await createAggregation(payload);

      if (!res.success) {
        toast.error(res.error || "Save failed");
        return;
      }
      toast.success(editingId ? "Aggregation updated." : "Aggregation recorded.");
      setFormOpen(false);
      invalidateFinance();
    } finally {
      setSaving(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget || !destMemberId) {
      toast.error("Select destination member.");
      return;
    }
    setTransferring(true);
    try {
      const res = await transferAggregationCredit({
        aggregationId: transferTarget._id,
        targetMemberId: destMemberId,
        amount: Number(transferAmount) || 0,
      });
      if (!res.success) {
        toast.error(res.error || "Transfer failed");
        return;
      }
      toast.success("Advance credit transferred.");
      setTransferTarget(null);
      setDestMemberId("");
      setTransferAmount("");
      invalidateFinance();
    } finally {
      setTransferring(false);
    }
  };

  // FIXED: Uses real Aggregation field names (date, type, memberId?.name) + dynamic xlsx import!
  const handleExportExcel = async () => {
    const XLSX = await import("xlsx");
    const rows = items.map((item: any) => ({
      Date: formatNepaliDate(item.date),
      Month: item.month,
      Type: item.type,
      Member: item.memberId?.name || "Institutional",
      "Account #": item.memberId?.accountNumber || "—",
      Amount: item.amount || 0,
      Remarks: item.remarks || "",
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Aggregations");
    XLSX.writeFile(wb, `aggregations-${monthStr.replace(/\s+/g, "-")}.xlsx`);
    toast.success("Excel exported.");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Revenue Aggregations"
        description="Record NAV contributions, miscellaneous institutional revenue, and direct member advance credits."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <NepaliMonthPicker
              month={month}
              year={year}
              allowAll
              baselineMonth={baseline?.month}
              baselineYear={baseline?.year}
              onChange={(m, y) => {
                setMonth(m);
                setYear(y);
                setPage(1);
              }}
            />
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={items.length === 0}
              className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              Export
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Entry
            </button>
          </div>
        }
      />

      <div className="relative w-full md:w-80">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search remarks..."
          className="w-full h-9 pl-9 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
        />
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
        {isLoading ? (
          <TableSkeleton rows={5} />
        ) : items.length === 0 ? (
          <EmptyState
            title="No aggregation entries found"
            description="Record NAV capital inflows, miscellaneous income, or advance member credits."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-3">Date / Month</th>
                  <th className="px-5 py-3">Category</th>
                  <th className="px-5 py-3">Member / Source</th>
                  <th className="px-5 py-3 text-right">Amount</th>
                  <th className="px-5 py-3">Remarks</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {items.map((row: any) => (
                  <tr
                    key={row._id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-900 dark:text-white">{row.month}</p>
                      <p className="text-xs text-slate-500">{formatNepaliDate(row.date)}</p>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                        {row.type}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      {row.memberId ? (
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {row.memberId.name}
                          </p>
                          <p className="text-xs text-slate-500">#{row.memberId.accountNumber}</p>
                        </div>
                      ) : (
                        <span className="text-slate-500">Institutional</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                      {formatRs(row.amount)}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-slate-400 max-w-xs truncate">
                      {row.remarks || "—"}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {row.type === "ADVANCE" && row.memberId && (
                          <button
                            type="button"
                            onClick={() => {
                              setTransferTarget(row);
                              setTransferAmount(String(row.amount));
                              setDestMemberId("");
                            }}
                            title="Transfer Credit"
                            className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 cursor-pointer"
                          >
                            <ArrowRightLeft className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(row)}
                          title="Edit Entry"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {isPrimaryAdmin && (
                          <button
                            type="button"
                            onClick={() => setDeleteId(row._id)}
                            title="Delete Entry"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pagination && pagination.pages > 1 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
            <span>
              Page {pagination.currentPage} of {pagination.pages}
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={page >= pagination.pages}
                onClick={() => setPage((p) => p + 1)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      <AppModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? "Edit Aggregation Entry" : "New Aggregation Entry"}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                Category
              </label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as typeof type)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="NAV">NAV / Capital</option>
                <option value="MISCELLANEOUS">Miscellaneous</option>
                <option value="ADVANCE">Member Advance Credit</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                Amount (Rs.)
              </label>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
              />
            </div>
          </div>

          {type === "ADVANCE" && (
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                Member
              </label>
              <MemberSearchPicker
                members={members}
                selectedId={memberId}
                onSelect={(m) => setMemberId(m?._id || "")}
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Target BS Month
            </label>
            <NepaliMonthPicker
              month={entryMonth}
              year={entryYear}
              baselineMonth={baseline?.month}
              baselineYear={baseline?.year}
              onChange={(m, y) => {
                setEntryMonth(m);
                setEntryYear(y);
              }}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Remarks
            </label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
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
              {editingId ? "Update Entry" : "Save Entry"}
            </button>
          </div>
        </form>
      </AppModal>

      {/* Transfer Credit Modal */}
      <AppModal
        open={Boolean(transferTarget)}
        onClose={() => setTransferTarget(null)}
        title="Transfer Advance Credit"
        subtitle={`From ${transferTarget?.memberId?.name || "Member"} (Max: ${formatRs(transferTarget?.amount)})`}
      >
        <form onSubmit={handleTransfer} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Destination Member
            </label>
            <MemberSearchPicker
              members={members.filter((m: any) => m._id !== transferTarget?.memberId?._id)}
              selectedId={destMemberId}
              onSelect={(m) => setDestMemberId(m?._id || "")}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Amount to Transfer (Rs.)
            </label>
            <input
              type="number"
              min="1"
              max={transferTarget?.amount || 0}
              required
              value={transferAmount}
              onChange={(e) => setTransferAmount(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTransferTarget(null)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={transferring}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {transferring && <Loader2 className="w-4 h-4 animate-spin" />}
              Transfer Credit
            </button>
          </div>
        </form>
      </AppModal>

      <ConfirmPasswordModal
        open={Boolean(deleteId)}
        onClose={() => setDeleteId(null)}
        onConfirmed={async () => {
          if (!deleteId) return;
          const res = await deleteAggregation(deleteId);
          if (!res.success) {
            toast.error(res.error || "Delete failed");
            return;
          }
          toast.success("Aggregation deleted and balances synced.");
          invalidateFinance();
        }}
        title="Delete Aggregation Entry"
        description="Deleting an ADVANCE aggregation will reverse the member's credit wallet and recalculate the Bank Ledger."
        confirmLabel="Verify & Delete"
      />
    </div>
  );
}

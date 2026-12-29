"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import {
  Check,
  X,
  Plus,
  Users,
  Eye,
  Trash2,
  Download,
  Search,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Edit3,
  SlidersHorizontal,
  Layers,
  FileSpreadsheet,
  Wallet,
  AlertTriangle,
  TrendingUp,
  Clock,
  RotateCcw,
} from "lucide-react";
import PageHeader from "@/components/dashboard/PageHeader";
import EditDepositModal from "@/components/dashboard/EditDepositModal";
import BatchDepositModal from "@/components/dashboard/BatchDepositModal";
import Member360Drawer from "@/components/dashboard/Member360Drawer";
import { MemberAvatar } from "@/components/ui/MemberAvatar";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { NepaliMonthPicker } from "@/components/ui/NepaliMonthPicker";
import { StatCard, StatusBadge, EmptyState, TableSkeleton, formatRs } from "@/components/ui/Primitives";
import { ProofViewerModal } from "@/components/ui/ProofViewerModal";
import { ConfirmPasswordModal } from "@/components/ui/ConfirmPasswordModal";
import { AppModal } from "@/components/ui/Modal";
import { MemberSearchPicker } from "@/components/ui/MemberSearchPicker";
import NepaliDatePicker from "@/components/dashboard/NepaliDatePicker";
import { formatNepaliDate, getCurrentNepaliDate } from "@/lib/domain/nepali-date";
import { calculateDepositBreakdown, type DepositType } from "@/lib/domain/deposit-math";
import {
  useDepositsQuery,
  useInvalidateFinance,
  useOverviewQuery,
  useUsersQuery,
} from "@/hooks/queries/useDashboardQueries";
import { createDeposit, deleteDeposits, processDeposits } from "@/lib/actions/deposit";

const STATUS_TABS = [
  { id: "PENDING", label: "Pending Review" },
  { id: "APPROVED", label: "Approved" },
  { id: "NOT_DEPOSITED", label: "Unpaid Members" },
  { id: "REJECTED", label: "Rejected" },
  { id: "all", label: "All Records" },
] as const;

export default function DepositsPage() {
  const { data: session } = useSession();
  const user = session?.user as
    | { id?: string; role?: string; organizationId?: string; isSecondaryAdmin?: boolean }
    | undefined;
  const isPrimaryAdmin = user?.role === "ADMIN";
  const orgId = user?.organizationId || "";

  const todayBs = getCurrentNepaliDate();
  const [month, setMonth] = useState(todayBs.monthName || "Baisakh");
  const [year, setYear] = useState(todayBs.year || 2083);
  const [statusTab, setStatusTab] = useState<string>("PENDING");
  const [filterPendingByMonth, setFilterPendingByMonth] = useState(false);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [showDateRange, setShowDateRange] = useState(false);
  const [fromDate, setFromDate] = useState<Date | null>(null);
  const [toDate, setToDate] = useState<Date | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);

  const monthStr = month === "all" ? "all" : `${month} ${year}`;
  // Admin sees ALL pending deposits across every month automatically without selecting a month!
  const effectiveQueryMonth =
    statusTab === "PENDING" && !filterPendingByMonth ? "all" : monthStr;
  const fromIso = fromDate
    ? new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate(), 0, 0, 0).toISOString()
    : undefined;
  const toIso = toDate
    ? new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate(), 23, 59, 59, 999).toISOString()
    : undefined;

  const { data, isLoading, isFetching } = useDepositsQuery({
    month: effectiveQueryMonth,
    status: statusTab,
    search: search.trim() || undefined,
    types: typeFilter === "ALL" ? undefined : typeFilter,
    fromDate: fromIso,
    toDate: toIso,
    page,
    limit: pageSize,
  });

  const hasActiveFilters =
    Boolean(search.trim()) || typeFilter !== "ALL" || Boolean(fromDate) || Boolean(toDate);

  const clearAllFilters = () => {
    setSearch("");
    setTypeFilter("ALL");
    setFromDate(null);
    setToDate(null);
    setPage(1);
  };

  const { data: overviewData } = useOverviewQuery(monthStr === "all" ? "all" : monthStr);
  const { data: members = [] } = useUsersQuery(orgId, Boolean(orgId));
  const invalidateFinance = useInvalidateFinance();

  const deposits = data?.data || [];
  const pagination = data?.pagination;
  const pendingCount = data?.pendingCount || 0;
  const orgConfig = overviewData?.organization?.config;
  const baseline = overviewData?.baseline;
  const monthStats = overviewData?.stats;

  // Row selection & modals (declared BEFORE derived selection helpers to avoid TDZ)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [proofTarget, setProofTarget] = useState<{ id: string | null; url?: string | null }>({
    id: null,
  });
  const [rejectModal, setRejectModal] = useState<{ ids: string[]; reason: string } | null>(null);
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const [editDepositTarget, setEditDepositTarget] = useState<any | null>(null);
  const [member360Id, setMember360Id] = useState<string | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Selectable real (non-virtual) deposits on current page & smart post-approval selection sets
  const selectableDeposits = deposits.filter((d: any) => !d.isVirtual);
  const allVisibleSelected =
    selectableDeposits.length > 0 &&
    selectableDeposits.every((d: any) => selectedIds.has(d._id));
  const selectedDepositDocs = deposits.filter((d: any) => selectedIds.has(d._id));
  const approvableSelectedIds = selectedDepositDocs
    .filter((d: any) => d.status !== "APPROVED")
    .map((d: any) => d._id);
  const approvedSelectedCount = selectedDepositDocs.filter(
    (d: any) => d.status === "APPROVED"
  ).length;

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectableDeposits.map((d: any) => d._id)));
    }
  };

  // Register deposit modal
  const [registerOpen, setRegisterOpen] = useState(false);
  const [regMemberId, setRegMemberId] = useState("");
  const [regType, setRegType] = useState<DepositType>("MONTHLY");
  const [regAmount, setRegAmount] = useState<string>("");
  const [regUseCredit, setRegUseCredit] = useState(false);
  const [regDate, setRegDate] = useState<Date>(new Date());
  const [regRemarks, setRegRemarks] = useState("");
  const [regSubmitting, setRegSubmitting] = useState(false);

  const selectedMember = members.find((m: any) => m._id === regMemberId);
  const liveBreakdown = calculateDepositBreakdown({
    depositType: regType,
    targetMonth: month === "all" ? `${todayBs.monthName} ${todayBs.year}` : monthStr,
    depositDate: regDate,
    monthlyDepositAmount: orgConfig?.monthlyDepositAmount ?? 1000,
    lateFee: orgConfig?.lateFee ?? 30,
    cashAmount: Number(regAmount) || 0,
    creditUsed: regUseCredit ? selectedMember?.advanceBalance || 0 : 0,
    availableCredit: selectedMember?.advanceBalance || 0,
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // FIXED: Passes explicit ids directly (eliminates stale closure bug!)
  const handleApprove = async (ids: string[]) => {
    if (ids.length === 0) return;
    setProcessingId(ids[0]);
    try {
      const res = await processDeposits(ids, "APPROVED", user?.id || "");
      if (!res.success) {
        toast.error(res.error || "Approval failed");
        return;
      }
      toast.success(`Approved ${ids.length} deposit${ids.length > 1 ? "s" : ""}.`);
      setSelectedIds(new Set());
      invalidateFinance();
    } finally {
      setProcessingId(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectModal || rejectModal.ids.length === 0) return;
    setProcessingId(rejectModal.ids[0]);
    try {
      const res = await processDeposits(
        rejectModal.ids,
        "REJECTED",
        user?.id || "",
        rejectModal.reason
      );
      if (!res.success) {
        toast.error(res.error || "Rejection failed");
        return;
      }
      toast.success(`Rejected ${rejectModal.ids.length} deposit(s).`);
      setRejectModal(null);
      setSelectedIds(new Set());
      invalidateFinance();
    } finally {
      setProcessingId(null);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regMemberId) {
      toast.error("Please select a member.");
      return;
    }
    const targetMonthForEntry =
      month === "all" ? `${todayBs.monthName} ${todayBs.year}` : monthStr;
    setRegSubmitting(true);
    try {
      const res = await createDeposit({
        userId: regMemberId,
        organizationId: orgId,
        amount: Number(regAmount) || 0,
        creditUsed: regUseCredit ? Math.min(selectedMember?.advanceBalance || 0, liveBreakdown.requiredTotal) : 0,
        month: targetMonthForEntry,
        depositDate: regDate,
        depositType: regType,
        remarks: regRemarks,
        status: "APPROVED",
      });
      if (!res.success) {
        toast.error(res.error || "Failed to record deposit");
        return;
      }
      if ("convertedToAdvance" in res && res.convertedToAdvance) {
        toast.success(
          `Monthly deposit for ${targetMonthForEntry} already existed — automatically credited as Advance!`
        );
      } else {
        toast.success("Deposit recorded and approved.");
      }
      setRegisterOpen(false);
      setRegMemberId("");
      setRegAmount("");
      setRegRemarks("");
      setRegUseCredit(false);
      invalidateFinance();
    } finally {
      setRegSubmitting(false);
    }
  };

  const handleExport = async (format: "xlsx" | "csv") => {
    setExporting(true);
    try {
      const sp = new URLSearchParams({
        resource: "deposits",
        month: effectiveQueryMonth,
        status: statusTab,
        page: "1",
        limit: "1000",
      });
      if (search.trim()) sp.set("search", search.trim());
      if (typeFilter !== "ALL") sp.set("types", typeFilter);
      if (fromIso) sp.set("fromDate", fromIso);
      if (toIso) sp.set("toDate", toIso);

      const res = await fetch(`/api/v1/data?${sp.toString()}`, { credentials: "same-origin" });
      const json = await res.json();
      const exportItems = json?.success && Array.isArray(json.data) ? json.data : deposits;

      if (exportItems.length === 0) {
        toast.error("No matching deposits to export.");
        return;
      }

      const XLSX = await import("xlsx");
      const rows = exportItems.map((d: any) => ({
        Member: d.userId?.name || "Unknown",
        "Account #": d.userId?.accountNumber || "N/A",
        Type: d.depositType || "MONTHLY",
        Month: d.month,
        "Date (BS)": d.isVirtual ? "Unpaid" : formatNepaliDate(d.depositDate),
        Principal: d.amount || 0,
        Fine: d.fineApplied || 0,
        Advance: d.advancedPayment || 0,
        "Credit Used": d.creditUsed || 0,
        Status: d.isVirtual ? "UNPAID" : d.status,
        Remarks: d.remarks || "",
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Deposits");
      const filename = `deposits-${monthStr.replace(/\s+/g, "-")}-${statusTab.toLowerCase()}.${format}`;
      XLSX.writeFile(wb, filename, { bookType: format });
      toast.success(`Exported ${rows.length} filtered record(s) as ${format.toUpperCase()}.`);
    } catch {
      toast.error("Export failed.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Deposits & Collections"
        description="Verify member deposit proofs, track unpaid members, and record direct collections."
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
              onClick={() => handleExport("xlsx")}
              disabled={exporting}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer disabled:opacity-50"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              )}
              Excel
            </button>
            <button
              type="button"
              onClick={() => handleExport("csv")}
              disabled={exporting}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => setBatchOpen(true)}
              className="h-9 px-3.5 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 inline-flex items-center gap-1.5 text-sm font-semibold cursor-pointer"
            >
              <Layers className="w-4 h-4" />
              Batch Collect
            </button>
            <button
              type="button"
              onClick={() => {
                setRegAmount(String(orgConfig?.monthlyDepositAmount ?? 1000));
                setRegisterOpen(true);
              }}
              className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Record Deposit
            </button>
          </div>
        }
      />

      {/* Monthly Deposit Collection Summary Cards (Deposit Fines Strictly Separated from Loan Penalties) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <StatCard
          label={month === "all" ? "Total Savings (All Time)" : `Savings (${monthStr})`}
          value={formatRs(monthStats?.totalApprovedAmount || 0)}
          subtext={
            month === "all"
              ? `Grand Collection: ${formatRs(monthStats?.grandTotalCollection || 0)}`
              : `This Month Deposit Cash: ${formatRs(
                  (monthStats?.totalApprovedAmount || 0) +
                    (monthStats?.depositFinePaid || 0) +
                    (monthStats?.totalAdvancedPayment || 0) -
                    (monthStats?.totalCreditUsed || 0)
                )} • Till Now: ${formatRs(monthStats?.upto?.totalApprovedAmount || 0)}`
          }
          icon={<Wallet className="w-5 h-5" />}
          tone="emerald"
        />
        <StatCard
          label={month === "all" ? "Deposit Fines (All Time)" : `Deposit Fine (${monthStr})`}
          value={formatRs(monthStats?.depositFinePaid || 0)}
          subtext={
            month === "all"
              ? `Loan Penalties: ${formatRs(monthStats?.loanPenaltyPaid || 0)} • Combined: ${formatRs(monthStats?.totalDelayedFinePaid || 0)}`
              : `Loan Penalty (${month}): ${formatRs(monthStats?.loanPenaltyPaid || 0)} • Deposit Fines Till Now: ${formatRs(monthStats?.upto?.depositFinePaid || 0)}`
          }
          icon={<AlertTriangle className="w-5 h-5" />}
          tone="rose"
        />
        <StatCard
          label={month === "all" ? "Advance Inflow (All Time)" : `Advance (${monthStr})`}
          value={formatRs(monthStats?.totalAdvancedPayment || 0)}
          subtext={`Credit Used (${month === "all" ? "All" : month}): −${formatRs(
            monthStats?.totalCreditUsed || 0
          )}`}
          icon={<TrendingUp className="w-5 h-5" />}
          tone="indigo"
        />
        <StatCard
          label="Pending Review Queue"
          value={String(pendingCount)}
          subtext={pendingCount > 0 ? "Awaiting admin verification" : "All submissions verified"}
          icon={<Clock className="w-5 h-5" />}
          tone="amber"
          onClick={() => {
            setStatusTab("PENDING");
            setPage(1);
          }}
        />
      </div>

      {/* Status Filter Tabs & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {STATUS_TABS.map((t) => {
            const active = statusTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setStatusTab(t.id);
                  setPage(1);
                  setSelectedIds(new Set());
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "bg-emerald-600 text-white"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {t.label}
                {t.id === "PENDING" && pendingCount > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[11px] font-bold tabular-nums ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                    }`}
                  >
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter deposit type"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer"
          >
            <option value="ALL">All Types</option>
            <option value="MONTHLY">Monthly Savings</option>
            <option value="ADVANCE">Advance Credit</option>
            <option value="SERVICE_CHARGE">Service Charge</option>
            <option value="LOAN_INTEREST">Loan Interest</option>
            <option value="NAV">NAV Contribution</option>
            <option value="MISCELLANEOUS">Miscellaneous</option>
          </select>

          <button
            type="button"
            onClick={() => setShowDateRange((v) => !v)}
            className={`h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              fromDate || toDate || showDateRange
                ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            BS Date Range
          </button>

          <div className="relative flex-1 min-w-[200px] sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search member, account #, remarks..."
              className="w-full h-9 pl-9 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
          </div>
        </div>
      </div>

      {/* Collapsible BS Date Range Picker & Active Filter Chips */}
      {(showDateRange || hasActiveFilters) && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          {showDateRange && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
              <NepaliDatePicker
                label="From Date (BS)"
                value={fromDate || new Date()}
                onChange={(d) => {
                  setFromDate(d);
                  setPage(1);
                }}
                disableFuture
              />
              <NepaliDatePicker
                label="To Date (BS)"
                value={toDate || new Date()}
                onChange={(d) => {
                  setToDate(d);
                  setPage(1);
                }}
                disableFuture
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFromDate(null);
                    setToDate(null);
                    setPage(1);
                  }}
                  className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Clear Dates
                </button>
              </div>
            </div>
          )}

          {hasActiveFilters && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500 font-medium">Active filters:</span>
              {typeFilter !== "ALL" && (
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold">
                  Type: {typeFilter.replace("_", " ")}
                </span>
              )}
              {fromDate && (
                <span className="px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 font-semibold">
                  From: {formatNepaliDate(fromDate)}
                </span>
              )}
              {toDate && (
                <span className="px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 font-semibold">
                  To: {formatNepaliDate(toDate)}
                </span>
              )}
              {search.trim() && (
                <span className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold">
                  Query: &ldquo;{search.trim()}&rdquo;
                </span>
              )}
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer ml-1"
              >
                Clear All
              </button>
            </div>
          )}
        </div>
      )}

      {/* All-Month Pending Queue Info Bar */}
      {statusTab === "PENDING" && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-900 dark:text-amber-200">
          <span>
            {filterPendingByMonth
              ? `Showing pending deposits filtered to ${monthStr}.`
              : "Showing ALL pending deposits across every month automatically (no month selection required)."}
          </span>
          <button
            type="button"
            onClick={() => {
              setFilterPendingByMonth((v) => !v);
              setPage(1);
            }}
            className="font-semibold text-amber-800 dark:text-amber-300 underline cursor-pointer shrink-0"
          >
            {filterPendingByMonth ? "Show All Months" : `Filter to ${monthStr} Only`}
          </button>
        </div>
      )}

      {/* Bulk Action Bar (Disables Approve when all selected are already APPROVED) */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
              {selectedIds.size} selected
            </span>
            {approvedSelectedCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                {approvedSelectedCount} already approved
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {approvableSelectedIds.length > 0 ? (
              <button
                type="button"
                onClick={() => handleApprove(approvableSelectedIds)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                Approve ({approvableSelectedIds.length})
              </button>
            ) : (
              <button
                type="button"
                disabled
                title="Selected deposits are already approved"
                className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-semibold cursor-not-allowed"
              >
                Already Approved ✓
              </button>
            )}
            <button
              type="button"
              onClick={() => setRejectModal({ ids: Array.from(selectedIds), reason: "" })}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
            >
              {approvableSelectedIds.length === 0 ? "Revert / Reject" : "Reject Selected"}
            </button>
            {isPrimaryAdmin && (
              <button
                type="button"
                onClick={() => setDeleteIds(Array.from(selectedIds))}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                Delete Selected
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900 cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Deposits Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
        {isLoading ? (
          <TableSkeleton rows={6} />
        ) : deposits.length === 0 ? (
          <EmptyState
            title="No deposit records found"
            description="Adjust the month or status filter, or record a new deposit."
          />
        ) : (
          <>
            {/* Mobile Select-All Bar */}
            {statusTab !== "NOT_DEPOSITED" && selectableDeposits.length > 0 && (
              <div className="md:hidden px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between text-xs">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  Select All ({selectableDeposits.length})
                </label>
                {selectedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="text-rose-600 font-semibold cursor-pointer"
                  >
                    Clear ({selectedIds.size})
                  </button>
                )}
              </div>
            )}

            {/* Mobile Responsive Deposit Cards */}
            <div className={`md:hidden divide-y divide-slate-200 dark:divide-slate-800 ${isFetching ? "opacity-75" : ""}`}>
              {deposits.map((dep: any) => {
                const isVirtual = Boolean(dep.isVirtual);
                const busy = processingId === dep._id;
                return (
                  <div key={dep._id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {!isVirtual && statusTab !== "NOT_DEPOSITED" && (
                          <input
                            type="checkbox"
                            checked={selectedIds.has(dep._id)}
                            onChange={() => toggleSelect(dep._id)}
                            aria-label={`Select ${dep.userId?.name || "deposit"}`}
                            className="rounded border-slate-300 text-emerald-600 shrink-0"
                          />
                        )}
                        <MemberAvatar
                          src={dep.userId?.profileImage}
                          name={dep.userId?.name}
                          accountNumber={dep.userId?.accountNumber}
                          size="md"
                        />
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => dep.userId?._id && setMember360Id(dep.userId._id)}
                            className="text-left font-semibold text-sm text-slate-900 dark:text-white hover:text-emerald-600 dark:hover:text-emerald-400 truncate block cursor-pointer"
                          >
                            {dep.userId?.name || "Unknown"}
                          </button>
                          <p className="text-xs text-slate-500 truncate">
                            #{dep.userId?.accountNumber || "N/A"} • {dep.month} •{" "}
                            {(dep.depositType || "MONTHLY").replace("_", " ")}
                          </p>
                        </div>
                      </div>
                      <StatusBadge status={isVirtual ? "UNPAID" : dep.status} />
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500">
                        {isVirtual ? "Not paid yet" : formatNepaliDate(dep.depositDate)}
                      </span>
                      <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                        {formatRs(dep.amount)}
                        {dep.fineApplied > 0 && (
                          <span className="text-xs text-rose-600 ml-1">
                            (+{formatRs(dep.fineApplied)} fine)
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                      {dep.hasProof && !isVirtual && (
                        <button
                          type="button"
                          onClick={() => setProofTarget({ id: dep._id, url: dep.proof || null })}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-blue-600 cursor-pointer"
                        >
                          Receipt
                        </button>
                      )}
                      {!isVirtual && (
                        <button
                          type="button"
                          onClick={() => setEditDepositTarget(dep)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          Edit
                        </button>
                      )}
                      {!isVirtual && dep.status === "APPROVED" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setRejectModal({ ids: [dep._id], reason: "" })}
                          className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 text-xs font-semibold cursor-pointer"
                        >
                          Revert / Reject
                        </button>
                      )}
                      {!isVirtual && dep.status === "REJECTED" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleApprove([dep._id])}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          Re-Approve
                        </button>
                      )}
                      {!isVirtual && dep.status === "PENDING" && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleApprove([dep._id])}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setRejectModal({ ids: [dep._id], reason: "" })}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {isVirtual && (
                        <button
                          type="button"
                          onClick={() => {
                            setRegMemberId(dep.userId?._id || "");
                            setRegAmount(String(orgConfig?.monthlyDepositAmount ?? 1000));
                            setRegisterOpen(true);
                          }}
                          className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          Record
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className={`hidden md:block overflow-x-auto ${isFetching ? "opacity-75 transition-opacity" : ""}`}>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {statusTab !== "NOT_DEPOSITED" && (
                    <th className="px-4 py-3 w-10">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        disabled={selectableDeposits.length === 0}
                        aria-label="Select all deposits on this page"
                        title="Select All"
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer disabled:opacity-40"
                      />
                    </th>
                  )}
                  <th className="px-4 py-3">Member</th>
                  <th className="px-4 py-3">Month / Date</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Principal</th>
                  <th className="px-4 py-3 text-right">Fine / Adv.</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {deposits.map((dep: any) => {
                  const isVirtual = Boolean(dep.isVirtual);
                  const busy = processingId === dep._id;
                  return (
                    <tr
                      key={dep._id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      {statusTab !== "NOT_DEPOSITED" && (
                        <td className="px-4 py-3">
                          {!isVirtual && (
                            <input
                              type="checkbox"
                              checked={selectedIds.has(dep._id)}
                              onChange={() => toggleSelect(dep._id)}
                              aria-label={`Select ${dep.userId?.name || "deposit"}`}
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                            />
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <MemberAvatar
                            src={dep.userId?.profileImage}
                            name={dep.userId?.name}
                            accountNumber={dep.userId?.accountNumber}
                            size="md"
                          />
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => dep.userId?._id && setMember360Id(dep.userId._id)}
                              title="View Member 360° Profile"
                              className="text-left font-semibold text-slate-900 dark:text-white hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors truncate block cursor-pointer"
                            >
                              {dep.userId?.name || "Unknown"}
                            </button>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              #{dep.userId?.accountNumber || "N/A"}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                          {dep.month}
                        </span>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {isVirtual ? "Not paid yet" : formatNepaliDate(dep.depositDate)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {(dep.depositType || "MONTHLY").replace("_", " ")}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white">
                        {formatRs(dep.amount)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-xs">
                        {dep.fineApplied > 0 && (
                          <span className="block text-rose-600 dark:text-rose-400 font-medium">
                            Fine: +{formatRs(dep.fineApplied)}
                          </span>
                        )}
                        {dep.advancedPayment !== 0 && (
                          <span className="block text-emerald-600 dark:text-emerald-400 font-medium">
                            Adv: {dep.advancedPayment > 0 ? "+" : ""}
                            {formatRs(dep.advancedPayment)}
                          </span>
                        )}
                        {dep.creditUsed > 0 && (
                          <span className="block text-indigo-600 dark:text-indigo-400 font-medium">
                            Credit: −{formatRs(dep.creditUsed)}
                          </span>
                        )}
                        {!dep.fineApplied && !dep.advancedPayment && !dep.creditUsed && (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={isVirtual ? "UNPAID" : dep.status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {dep.hasProof && !isVirtual && (
                            <button
                              type="button"
                              onClick={() =>
                                setProofTarget({ id: dep._id, url: dep.proof || null })
                              }
                              aria-label="View payment proof"
                              title="View Receipt"
                              className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-500/10 cursor-pointer"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                          )}
                          {!isVirtual && dep.status === "APPROVED" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setRejectModal({ ids: [dep._id], reason: "" })}
                              aria-label="Revert or reject approved deposit"
                              title="Already Approved — Click to Revert / Reject"
                              className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-500/15 cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </button>
                          )}
                          {!isVirtual && dep.status === "REJECTED" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleApprove([dep._id])}
                              aria-label="Re-approve rejected deposit"
                              title="Re-Approve"
                              className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 cursor-pointer disabled:opacity-50"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          )}
                          {!isVirtual && dep.status === "PENDING" && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleApprove([dep._id])}
                                aria-label="Approve deposit"
                                title="Approve"
                                className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 cursor-pointer disabled:opacity-50"
                              >
                                {busy ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <Check className="w-4 h-4" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setRejectModal({ ids: [dep._id], reason: "" })}
                                aria-label="Reject deposit"
                                title="Reject"
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer disabled:opacity-50"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          {isVirtual && (
                            <button
                              type="button"
                              onClick={() => {
                                setRegMemberId(dep.userId?._id || "");
                                setRegAmount(String(orgConfig?.monthlyDepositAmount ?? 1000));
                                setRegisterOpen(true);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-100 cursor-pointer"
                            >
                              Record
                            </button>
                          )}
                          {!isVirtual && (
                            <button
                              type="button"
                              onClick={() => setEditDepositTarget(dep)}
                              aria-label="Edit deposit"
                              title="Edit Deposit"
                              className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}
                          {!isVirtual && isPrimaryAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeleteIds([dep._id])}
                              aria-label="Delete deposit"
                              title="Delete (Primary Admin)"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}

        {/* Pagination */}
        {pagination && pagination.total > 0 && (
          <PaginationBar
            currentPage={pagination.currentPage}
            totalPages={pagination.pages}
            totalItems={pagination.total}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        )}
      </div>

      {/* Record Deposit Modal */}
      <AppModal
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        title="Record Direct Deposit"
        subtitle="Applies flat 1× late fee rule automatically based on payment date."
      >
        <form onSubmit={handleRegisterSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Member
            </label>
            <MemberSearchPicker
              members={members}
              selectedId={regMemberId}
              onSelect={(m) => setRegMemberId(m?._id || "")}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                Deposit Type
              </label>
              <select
                value={regType}
                onChange={(e) => setRegType(e.target.value as DepositType)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="MONTHLY">Monthly Savings</option>
                <option value="ADVANCE">Advance Credit</option>
                <option value="MISCELLANEOUS">Miscellaneous</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cash Amount (Rs.)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={regAmount}
                onChange={(e) => setRegAmount(e.target.value)}
                placeholder="1000"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
              />
            </div>
          </div>

          <NepaliDatePicker
            label="Payment Date (BS)"
            value={regDate}
            onChange={setRegDate}
            disableFuture
          />

          {selectedMember && (selectedMember.advanceBalance || 0) > 0 && regType === "MONTHLY" && (
            <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-500/10 cursor-pointer">
              <div className="flex items-center gap-2 text-sm">
                <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span className="font-medium text-slate-900 dark:text-white">
                  Use Advance Credit ({formatRs(selectedMember.advanceBalance)})
                </span>
              </div>
              <input
                type="checkbox"
                checked={regUseCredit}
                onChange={(e) => setRegUseCredit(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
            </label>
          )}

          {/* Live Plain-English Summary */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Recorded As</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {liveBreakdown.effectiveType}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Principal Savings</span>
              <span className="font-semibold tabular-nums">{formatRs(liveBreakdown.principalAmount)}</span>
            </div>
            {liveBreakdown.fineApplied > 0 && (
              <div className="flex justify-between text-rose-600 dark:text-rose-400">
                <span>Late Fee (Flat 1×)</span>
                <span className="font-semibold tabular-nums">{formatRs(liveBreakdown.fineApplied)}</span>
              </div>
            )}
            {liveBreakdown.advancedPayment > 0 && (
              <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                <span>Added to Member Advance</span>
                <span className="font-semibold tabular-nums">
                  +{formatRs(liveBreakdown.advancedPayment)}
                </span>
              </div>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Remarks (optional)
            </label>
            <input
              type="text"
              value={regRemarks}
              onChange={(e) => setRegRemarks(e.target.value)}
              placeholder="e.g. Cash collected at meeting"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRegisterOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={regSubmitting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {regSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Save &amp; Approve
            </button>
          </div>
        </form>
      </AppModal>

      {/* Reject Reason Modal */}
      <AppModal
        open={Boolean(rejectModal)}
        onClose={() => setRejectModal(null)}
        title="Reject Deposit"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Provide a clear reason so the member knows what to fix.
          </p>
          <textarea
            rows={3}
            value={rejectModal?.reason || ""}
            onChange={(e) =>
              setRejectModal((prev) => (prev ? { ...prev, reason: e.target.value } : null))
            }
            placeholder="e.g. Receipt unclear or amount mismatch"
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectModal(null)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmReject}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer"
            >
              Confirm Reject
            </button>
          </div>
        </div>
      </AppModal>

      {/* Edit Deposit Modal */}
      <EditDepositModal
        deposit={editDepositTarget}
        onClose={() => setEditDepositTarget(null)}
        onSuccess={invalidateFinance}
      />

      {/* Batch Monthly Collection Modal */}
      <BatchDepositModal
        open={batchOpen}
        organizationId={orgId}
        initialMonth={month}
        initialYear={year}
        monthlyDepositAmount={orgConfig?.monthlyDepositAmount ?? 1000}
        lateFee={orgConfig?.lateFee ?? 30}
        baselineMonth={baseline?.month}
        baselineYear={baseline?.year}
        onClose={() => setBatchOpen(false)}
        onSuccess={invalidateFinance}
      />

      {/* Lazy Proof Viewer */}
      <ProofViewerModal
        depositId={proofTarget.id}
        directUrl={proofTarget.url}
        onClose={() => setProofTarget({ id: null })}
      />

      {/* Primary Admin Delete Confirmation */}
      <ConfirmPasswordModal
        open={Boolean(deleteIds)}
        onClose={() => setDeleteIds(null)}
        onConfirmed={async () => {
          if (!deleteIds) return;
          const res = await deleteDeposits(deleteIds);
          if (!res.success) {
            toast.error(res.error || "Delete failed");
            return;
          }
          toast.success("Deposit(s) deleted and balances reconciled.");
          setSelectedIds(new Set());
          invalidateFinance();
        }}
        title="Delete Deposit Record(s)"
        description={`Deleting ${deleteIds?.length || 0} deposit(s) will reverse approved member credit balances and recalculate the Bank Ledger.`}
        confirmLabel="Verify & Delete"
      />
      <Member360Drawer
        userId={member360Id}
        allMembers={members}
        isPrimaryAdmin={isPrimaryAdmin}
        onClose={() => setMember360Id(null)}
        onSelectMember={(id) => setMember360Id(id)}
      />
    </div>
  );
}

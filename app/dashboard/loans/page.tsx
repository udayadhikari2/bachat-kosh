"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import {
  HandCoins,
  Plus,
  Search,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Archive,
  ChevronLeft,
  ChevronRight,
  Calculator,
  Loader2,
  Landmark,
  Clock,
  Eye,
  Receipt,
  UserCircle2,
  ArrowUpDown,
} from "lucide-react";
import PageHeader from "@/components/dashboard/PageHeader";
import LoanSettleModal from "@/components/dashboard/LoanSettleModal";
import Loan360Drawer from "@/components/dashboard/Loan360Drawer";
import Member360Drawer from "@/components/dashboard/Member360Drawer";
import { MemberAvatar } from "@/components/ui/MemberAvatar";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { ProofViewerModal } from "@/components/ui/ProofViewerModal";
import { StatCard, StatusBadge, EmptyState, TableSkeleton, formatRs } from "@/components/ui/Primitives";
import { AppModal } from "@/components/ui/Modal";
import { MemberSearchPicker } from "@/components/ui/MemberSearchPicker";
import { ConfirmPasswordModal } from "@/components/ui/ConfirmPasswordModal";
import NepaliDatePicker from "@/components/dashboard/NepaliDatePicker";
import { formatNepaliDate } from "@/lib/domain/nepali-date";
import {
  useAnalyticsQuery,
  useInvalidateFinance,
  useLoansQuery,
  useUsersQuery,
} from "@/hooks/queries/useDashboardQueries";
import { LiquidityAndLoanAgingCard } from "@/components/analytics/DashboardCharts";
import {
  approveLoan,
  clearLoanHistory,
  createLoanRequest,
  deleteLoans,
  rejectLoan,
  undoLastSettlement,
  verifyLoan,
} from "@/lib/actions/loan";

export default function LoansPage() {
  const { data: session } = useSession();
  const user = session?.user as { id?: string; role?: string; organizationId?: string } | undefined;
  const isPrimaryAdmin = user?.role === "ADMIN";
  const orgId = user?.organizationId || "";

  const [tab, setTab] = useState<"active" | "history">("active");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState<
    "renewal_soonest" | "outstanding_desc" | "disbursed_newest" | "borrower_asc"
  >("renewal_soonest");
  const [onlyPendingReceipts, setOnlyPendingReceipts] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);

  const { data, isLoading, isFetching } = useLoansQuery({
    tab,
    status: statusFilter,
    sortBy: tab === "active" ? sortBy : undefined,
    search: search.trim() || undefined,
    page,
    limit: pageSize,
  });
  const { data: members = [] } = useUsersQuery(orgId, Boolean(orgId));
  const { data: analytics } = useAnalyticsQuery();
  const invalidateFinance = useInvalidateFinance();

  const rawLoans = data?.data || [];
  const pendingReceiptLoans = rawLoans.filter(
    (l: any) => (l.stats?.pendingUnverifiedTotal || 0) > 0
  );
  const loans = onlyPendingReceipts ? pendingReceiptLoans : rawLoans;
  const pagination = data?.pagination;
  const health = data?.health;

  // 2-tier renewal urgency row highlighting (Light Red: overdue or <= 7d left; Slight Red: 8–30d left)
  const getRenewalRowTone = (loan: any) => {
    if (loan.status !== "ACTIVE" && loan.status !== "OVERDUE") return "normal" as const;
    const rem = loan.stats?.daysRemaining;
    if (typeof rem !== "number") return "normal" as const;
    if (rem <= 7) return "critical" as const; // Light red (overdue or <= 7 days to renewal)
    if (rem <= 30) return "warning" as const; // Slight red (8–30 days to renewal)
    return "normal" as const;
  };

  // Modals
  const [settleLoanTarget, setSettleLoanTarget] = useState<any | null>(null);
  const [loan360Id, setLoan360Id] = useState<string | null>(null);
  const [member360Id, setMember360Id] = useState<string | null>(null);
  const [quickProof, setQuickProof] = useState<{ url: string; title: string } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [activateTarget, setActivateTarget] = useState<any | null>(null);
  const [activateBankCharge, setActivateBankCharge] = useState("0");
  const [activateOutflow, setActivateOutflow] = useState(true);
  const [activateDate, setActivateDate] = useState<Date>(new Date());
  const [activateServiceFeePaid, setActivateServiceFeePaid] = useState(false);
  const [undoTarget, setUndoTarget] = useState<any | null>(null);
  const [archiveTargetIds, setArchiveTargetIds] = useState<string[] | null>(null);
  const [archiveAllOpen, setArchiveAllOpen] = useState(false);

  // Create Loan form (FIXED: starts empty instead of defaulting to Admin's own ID!)
  const [newMemberId, setNewMemberId] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [newReason, setNewReason] = useState("");
  const [newLoanMode, setNewLoanMode] = useState<"DIRECT" | "HISTORIC" | "QUEUE">("DIRECT");
  const [newActivatedDate, setNewActivatedDate] = useState<Date>(new Date());
  const [newBankCharge, setNewBankCharge] = useState("0");
  const [newServiceFeePaid, setNewServiceFeePaid] = useState(false);
  const [creating, setCreating] = useState(false);

  // Smart Calculator state (uses real org config rates!)
  const [calcPrincipal, setCalcPrincipal] = useState("50000");
  const [calcDays, setCalcDays] = useState("90");

  const interestRate = health?.config?.interestRate ?? 12;
  const penaltyRate = health?.config?.penaltyRate ?? 20;
  const renewalPeriod = health?.config?.renewalPeriod ?? 180;
  const serviceChargeRate = health?.config?.serviceChargeRate ?? 0.5;
  const renewalChargeRate = health?.config?.renewalChargeRate ?? 0.5;

  const newPrincipalNum = Math.max(0, Number(newAmount) || 0);
  const newEstimatedSc = Math.ceil((newPrincipalNum * serviceChargeRate) / 100);
  const newBankFeeNum =
    newLoanMode === "DIRECT" ? Math.max(0, Number(newBankCharge) || 0) : 0;
  const newComputedDueDate = new Date(
    newActivatedDate.getTime() + renewalPeriod * 24 * 60 * 60 * 1000
  );

  const calcP = Math.max(0, Number(calcPrincipal) || 0);
  const calcD = Math.max(0, Number(calcDays) || 0);
  const calcBaseDays = Math.min(calcD, renewalPeriod);
  const calcExceedDays = Math.max(0, calcD - renewalPeriod);
  const calcBaseInt = Math.ceil((calcP * interestRate * calcBaseDays) / 36500);
  const calcPenInt = Math.ceil((calcP * penaltyRate * calcExceedDays) / 36500);

  const handleCreateLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemberId) {
      toast.error("Please select a borrower member.");
      return;
    }
    setCreating(true);
    try {
      const isInstant = newLoanMode === "DIRECT" || newLoanMode === "HISTORIC";
      const isHistoric = newLoanMode === "HISTORIC";
      const res = await createLoanRequest({
        userId: newMemberId,
        organizationId: orgId,
        principalAmount: Number(newAmount) || 0,
        reason: newReason,
        activatedAt: isInstant ? newActivatedDate : undefined,
        isHistoricLoan: isHistoric,
        isOutflowRecorded: !isHistoric,
        serviceFeePaidUpfront: isInstant ? newServiceFeePaid : false,
        bankCharge: newLoanMode === "DIRECT" ? Number(newBankCharge) || 0 : 0,
      });
      if (!res.success) {
        toast.error(res.error || "Could not create loan");
        return;
      }
      toast.success(
        isHistoric
          ? "Historic pre-opening loan recorded (Bank Ledger unchanged)."
          : isInstant
            ? "Loan disbursed & activated."
            : "Loan application submitted to committee queue."
      );
      setCreateOpen(false);
      setNewMemberId("");
      setNewAmount("");
      setNewReason("");
      setNewBankCharge("0");
      setNewServiceFeePaid(false);
      setNewActivatedDate(new Date());
      setNewLoanMode("DIRECT");
      invalidateFinance();
    } finally {
      setCreating(false);
    }
  };

  const handleApprove = async (loanId: string) => {
    const res = await approveLoan(loanId);
    if (!res.success) {
      toast.error(res.error || "Approval failed");
      return;
    }
    toast.success("Committee approval recorded.");
    invalidateFinance();
  };

  const handleActivate = async () => {
    if (!activateTarget) return;
    const res = await verifyLoan(
      activateTarget._id,
      user?.id,
      activateOutflow,
      activateOutflow ? Number(activateBankCharge) || 0 : 0,
      {
        activatedAt: activateDate,
        serviceFeePaidUpfront: activateServiceFeePaid,
      }
    );
    if (!res.success) {
      toast.error(res.error || "Activation failed");
      return;
    }
    toast.success(
      activateOutflow
        ? "Loan disbursed & activated."
        : "Historic loan activated (Bank Ledger outflow skipped)."
    );
    setActivateTarget(null);
    invalidateFinance();
  };

  const handleReject = async (loanId: string) => {
    const res = await rejectLoan(loanId, user?.id || "", "Rejected by administrator");
    if (!res.success) {
      toast.error(res.error || "Rejection failed");
      return;
    }
    toast.success("Loan application rejected.");
    invalidateFinance();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Loans & Credit Portfolio"
        description="Manage loan applications, committee approvals, daily interest settlements, and archived history."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCalcOpen(true)}
              className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Calculator className="w-4 h-4" />
              Calculator
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New Loan
            </button>
          </div>
        }
      />

      {/* Portfolio KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Active Loan Principal"
          value={health ? formatRs(health.totalActiveLoans) : "—"}
          subtext={`Accrued Interest: ${formatRs(health?.totalAccruedInterestActive)}`}
          icon={<HandCoins className="w-5 h-5" />}
          tone="amber"
        />
        <StatCard
          label="Available Bank Cash"
          value={health ? formatRs(health.availableBalance) : "—"}
          subtext={`Interest Rate: ${interestRate}% / ${penaltyRate}%`}
          icon={<Landmark className="w-5 h-5" />}
          tone="emerald"
        />
        <StatCard
          label="Pending Approvals"
          value={health ? String(health.pendingApprovalsCount ?? 0) : "—"}
          subtext="Org-wide applications awaiting action"
          icon={<Clock className="w-5 h-5" />}
          tone="blue"
        />
        <StatCard
          label="Settled Interest & Fees"
          value={
            health
              ? formatRs(
                  (health.totalCollectedInterestSettled || 0) + (health.totalFeesPaidGlobal || 0)
                )
              : "—"
          }
          subtext="Lifetime verified loan revenue"
          icon={<CheckCircle2 className="w-5 h-5" />}
          tone="indigo"
        />
      </div>

      {/* Liquidity & Portfolio Health Bar */}
      {analytics?.loanAging && <LiquidityAndLoanAgingCard aging={analytics.loanAging} />}

      {/* Highlighted Pending Member Repayment Receipts Banner */}
      {tab === "active" && pendingReceiptLoans.length > 0 && (
        <div className="p-4 rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/75 dark:bg-amber-500/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-amber-950 dark:text-amber-100">
                {pendingReceiptLoans.length} Member Loan Repayment Receipt
                {pendingReceiptLoans.length === 1 ? "" : "s"} Awaiting Verification
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-300">
                Inspect submitted transaction screenshots and approve or reject directly below.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOnlyPendingReceipts((v) => !v)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
              onlyPendingReceipts
                ? "bg-amber-700 text-white"
                : "bg-amber-600 hover:bg-amber-700 text-white"
            }`}
          >
            {onlyPendingReceipts ? "Show All Active Loans" : "View Pending Receipts Only"}
          </button>
        </div>
      )}

      {/* Tabs + Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setTab("active");
                setOnlyPendingReceipts(false);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === "active"
                  ? "bg-emerald-600 text-white"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Active &amp; Pending
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("history");
                setOnlyPendingReceipts(false);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === "history"
                  ? "bg-emerald-600 text-white"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Completed &amp; History
            </button>
          </div>

          {tab === "active" && (
            <>
              <select
                aria-label="Filter loan status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer"
              >
                <option value="all">All Active/Pending</option>
                <option value="PENDING">Pending Approval</option>
                <option value="APPROVED">Approved (Disburse)</option>
                <option value="ACTIVE">Active</option>
                <option value="OVERDUE">Overdue</option>
              </select>

              <div className="relative inline-flex items-center">
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                <select
                  aria-label="Sort loans"
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as typeof sortBy);
                    setPage(1);
                  }}
                  className="h-9 pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer"
                >
                  <option value="renewal_soonest">Sort: Renewal Due Soonest (Least Days Left)</option>
                  <option value="outstanding_desc">Sort: Highest Outstanding Balance</option>
                  <option value="disbursed_newest">Sort: Newest Disbursed First</option>
                  <option value="borrower_asc">Sort: Borrower Name (A → Z)</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => setOnlyPendingReceipts((v) => !v)}
                className={`h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  onlyPendingReceipts
                    ? "border-amber-500 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300"
                    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                Pending Receipts
                {pendingReceiptLoans.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-amber-600 text-white text-[10px] font-bold tabular-nums">
                    {pendingReceiptLoans.length}
                  </span>
                )}
              </button>
            </>
          )}

          {tab === "history" && isPrimaryAdmin && loans.length > 0 && (
            <button
              type="button"
              onClick={() => setArchiveAllOpen(true)}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
              Archive All History
            </button>
          )}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search borrower or account #..."
            className="w-full h-9 pl-9 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          />
        </div>
      </div>

      {/* Loans Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
        {tab === "active" && loans.length > 0 && (
          <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="font-semibold">Renewal Priority Color Guide:</span>
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-rose-200 dark:bg-rose-500/40 border border-rose-400 inline-block" />
                <strong className="text-rose-700 dark:text-rose-300">Light Red:</strong> Overdue or ≤ 7 days left
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/40 inline-block" />
                <strong className="text-rose-600/90 dark:text-rose-300/80">Slight Red:</strong> 8–30 days left
              </span>
            </div>
          </div>
        )}
        {isLoading ? (
          <TableSkeleton rows={6} />
        ) : loans.length === 0 ? (
          <EmptyState
            title={tab === "active" ? "No active or pending loans" : "No loan history records"}
            description="Create a new loan application or switch tabs to view completed loans."
          />
        ) : (
          <>
            {/* Mobile Responsive Loan Cards */}
            <div className={`md:hidden divide-y divide-slate-200 dark:divide-slate-800 ${isFetching ? "opacity-75" : ""}`}>
              {loans.map((loan: any) => {
                const st = loan.stats;
                const tone = getRenewalRowTone(loan);
                const cardToneCls =
                  tone === "critical"
                    ? "bg-rose-100/75 dark:bg-rose-500/20 border-l-4 border-l-rose-500"
                    : tone === "warning"
                      ? "bg-rose-50/75 dark:bg-rose-500/10 border-l-4 border-l-rose-300 dark:border-l-rose-400/60"
                      : "";
                return (
                  <div key={loan._id} className={`p-4 space-y-2.5 ${cardToneCls}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <MemberAvatar
                          src={loan.userId?.profileImage}
                          name={loan.userId?.name}
                          accountNumber={loan.userId?.accountNumber}
                          size="md"
                        />
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => setLoan360Id(loan._id)}
                            className="text-left block w-full cursor-pointer"
                          >
                            <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                              {loan.userId?.name || "Unknown"}
                            </p>
                          </button>
                          <div className="flex items-center gap-1.5 text-xs text-slate-500">
                            <span className="truncate">
                              #{loan.userId?.accountNumber || "N/A"} • {loan.reason}
                            </span>
                            {loan.userId?._id && (
                              <button
                                type="button"
                                onClick={() => setMember360Id(loan.userId._id)}
                                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline shrink-0 cursor-pointer"
                              >
                                <UserCircle2 className="w-3 h-3" />
                                Profile
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                      <StatusBadge status={st?.isOverdue ? "OVERDUE" : loan.status} />
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <span className="text-slate-500 block">Principal</span>
                        <strong className="tabular-nums">{formatRs(loan.principalAmount)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Int./Fees</span>
                        <strong className="tabular-nums text-blue-600 dark:text-blue-400">
                          {formatRs((st?.unpaidBaseInterest || 0) + (st?.unpaidPenaltyInterest || 0))}
                        </strong>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-500 block">Outstanding</span>
                        <strong className="tabular-nums text-slate-900 dark:text-white">
                          {formatRs(st?.outstandingAmount ?? loan.balanceAmount)}
                        </strong>
                      </div>
                    </div>
                    {(loan.status === "ACTIVE" || loan.status === "OVERDUE") && st && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-bold tabular-nums">
                          {st.daysSinceLastRenewal !== null
                            ? `${st.daysSinceLastRenewal}d since renewal`
                            : `${st.daysSinceActivation}d since activation`}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md font-semibold tabular-nums ${
                            st.isOverdue
                              ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {st.daysRemaining < 0
                            ? `${Math.abs(st.daysRemaining)}d overdue`
                            : `${st.daysRemaining}d left`}
                        </span>
                      </div>
                    )}
                    <div className="flex flex-wrap justify-end gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setLoan360Id(loan._id)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        360° Details
                      </button>
                      {loan.status === "PENDING" && (
                        <button
                          type="button"
                          onClick={() => handleApprove(loan._id)}
                          className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          Approve ({loan.approvedByIds?.length || 0}/2)
                        </button>
                      )}
                      {loan.status === "APPROVED" && (
                        <button
                          type="button"
                          onClick={() => {
                            setActivateTarget(loan);
                            setActivateBankCharge("0");
                            setActivateOutflow(true);
                            setActivateDate(new Date());
                            setActivateServiceFeePaid(false);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          Disburse
                        </button>
                      )}
                      {(loan.status === "ACTIVE" || loan.status === "OVERDUE") && (
                        <>
                          {(loan.payments || []).find((p: any) => !p.verified && p.proof) && (
                            <button
                              type="button"
                              onClick={() => {
                                const p = (loan.payments || []).find(
                                  (x: any) => !x.verified && x.proof
                                );
                                if (p?.proof) {
                                  setQuickProof({
                                    url: p.proof,
                                    title: `${loan.userId?.name || "Member"} — Pending Receipt (${formatRs(p.amount)})`,
                                  });
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer"
                            >
                              Receipt
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSettleLoanTarget(loan)}
                            className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            {st?.pendingUnverifiedTotal > 0 ? "Review & Settle" : "Settle"}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className={`hidden md:block overflow-x-auto ${isFetching ? "opacity-75" : ""}`}>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="px-3 py-3 w-[195px]">Borrower</th>
                  <th className="px-3 py-3">Days / Dates</th>
                  <th className="px-3 py-3 text-right">Principal</th>
                  <th className="px-3 py-3 text-right">Int. &amp; Fees</th>
                  <th className="px-3 py-3 text-right">Outstanding</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {loans.map((loan: any) => {
                  const st = loan.stats;
                  const tone = getRenewalRowTone(loan);
                  const rowToneCls =
                    tone === "critical"
                      ? "bg-rose-100/75 hover:bg-rose-100 dark:bg-rose-500/20 dark:hover:bg-rose-500/25 border-l-4 border-l-rose-500"
                      : tone === "warning"
                        ? "bg-rose-50/70 hover:bg-rose-50 dark:bg-rose-500/10 dark:hover:bg-rose-500/15 border-l-4 border-l-rose-300 dark:border-l-rose-400/60"
                        : "hover:bg-slate-50/80 dark:hover:bg-slate-800/40";
                  return (
                    <tr
                      key={loan._id}
                      className={`${rowToneCls} transition-colors`}
                    >
                      <td className="px-3 py-3 w-[195px] max-w-[195px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <MemberAvatar
                            src={loan.userId?.profileImage}
                            name={loan.userId?.name}
                            accountNumber={loan.userId?.accountNumber}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1 min-w-0">
                              <button
                                type="button"
                                onClick={() => setLoan360Id(loan._id)}
                                title={loan.userId?.name || "Unknown"}
                                className="text-left text-xs font-bold text-slate-900 dark:text-white hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors truncate cursor-pointer"
                              >
                                {loan.userId?.name || "Unknown"}
                              </button>
                              {loan.userId?._id && (
                                <button
                                  type="button"
                                  onClick={() => setMember360Id(loan.userId._id)}
                                  title="Open Member 360° Profile"
                                  className="inline-flex items-center px-1 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 text-[9px] font-bold shrink-0 cursor-pointer"
                                >
                                  <UserCircle2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            <p
                              title={`#${loan.userId?.accountNumber || "N/A"} • ${loan.reason || ""}`}
                              className="text-[11px] text-slate-500 truncate"
                            >
                              #{loan.userId?.accountNumber || "N/A"}
                              {loan.reason ? ` • ${loan.reason}` : ""}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {(loan.status === "ACTIVE" || loan.status === "OVERDUE") && st && (
                          <div className="flex flex-wrap items-center gap-1 mb-1">
                            <span
                              title={
                                st.daysSinceLastRenewal !== null
                                  ? `Renewed ${formatNepaliDate(st.lastRenewalDate)} (${st.daysSinceActivation} total days since activation)`
                                  : `Activated ${formatNepaliDate(loan.activatedAt)}`
                              }
                              className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold tabular-nums"
                            >
                              {st.daysSinceLastRenewal !== null
                                ? `${st.daysSinceLastRenewal}d since renewal`
                                : `${st.daysSinceActivation}d since activation`}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums ${
                                st.isOverdue
                                  ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                              }`}
                            >
                              {st.daysRemaining < 0
                                ? `${Math.abs(st.daysRemaining)}d overdue`
                                : `${st.daysRemaining}d left`}
                            </span>
                          </div>
                        )}
                        <p
                          title={loan.activatedAt ? formatNepaliDate(loan.activatedAt) : ""}
                          className="text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap"
                        >
                          {st?.lastRenewalDate
                            ? `Ren: ${formatNepaliDate(st.lastRenewalDate, { includeAd: false })}`
                            : loan.activatedAt
                              ? `Act: ${formatNepaliDate(loan.activatedAt, { includeAd: false })}`
                              : "Not active"}
                          {st?.renewalCount > 0 && (
                            <span className="ml-1 text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold">
                              ({st.renewalCount}× • {st.daysSinceActivation}d total)
                            </span>
                          )}
                        </p>
                        {loan.dueDate && (
                          <p
                            title={formatNepaliDate(loan.dueDate)}
                            className={`text-[11px] whitespace-nowrap ${
                              st?.isOverdue
                                ? "text-rose-600 dark:text-rose-400 font-semibold"
                                : "text-slate-500"
                            }`}
                          >
                            Due: {formatNepaliDate(loan.dueDate, { includeAd: false })}
                          </p>
                        )}
                        {(loan.status === "ACTIVE" || loan.status === "OVERDUE") &&
                          st?.hasInterestPaidWithoutRenewal && (
                            <span
                              title="Interest paid without renewal fee — original duration unchanged"
                              className="inline-block mt-0.5 px-1.5 py-0.2 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
                            >
                              Int. Paid • No Renewal
                            </span>
                          )}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums font-semibold whitespace-nowrap text-xs sm:text-sm">
                        {formatRs(loan.principalAmount)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-xs whitespace-nowrap">
                        <p className="font-semibold text-blue-600 dark:text-blue-400">
                          {formatRs((st?.unpaidBaseInterest || 0) + (st?.unpaidPenaltyInterest || 0))}
                        </p>
                        <p className="text-[11px] text-slate-500">{st?.totalDays || 0}d accrued</p>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap text-xs sm:text-sm">
                        {formatRs(st?.outstandingAmount ?? loan.balanceAmount)}
                        {st?.pendingUnverifiedTotal > 0 && (
                          <span className="block text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                            +{formatRs(st.pendingUnverifiedTotal)} pending
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={st?.isOverdue ? "OVERDUE" : loan.status} />
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setLoan360Id(loan._id)}
                            title="View 360° Loan Dossier & PDF Statement"
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {loan.status === "PENDING" && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleApprove(loan._id)}
                                className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 text-xs font-semibold hover:bg-blue-100 cursor-pointer"
                              >
                                Approve ({loan.approvedByIds?.length || 0}/2)
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReject(loan._id)}
                                title="Reject"
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                              >
                                <XCircle className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          {loan.status === "APPROVED" && (
                            <button
                              type="button"
                              onClick={() => {
                                setActivateTarget(loan);
                                setActivateBankCharge("0");
                                setActivateOutflow(true);
                                setActivateDate(new Date());
                                setActivateServiceFeePaid(false);
                              }}
                              className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              Disburse
                            </button>
                          )}
                          {(loan.status === "ACTIVE" || loan.status === "OVERDUE") && (
                            <>
                              {(loan.payments || []).find((p: any) => !p.verified && p.proof) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const p = (loan.payments || []).find(
                                      (x: any) => !x.verified && x.proof
                                    );
                                    if (p?.proof) {
                                      setQuickProof({
                                        url: p.proof,
                                        title: `${loan.userId?.name || "Member"} — Submitted Receipt (${formatRs(p.amount)})`,
                                      });
                                    }
                                  }}
                                  title="View Member Submitted Payment Screenshot"
                                  className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Receipt className="w-3.5 h-3.5" />
                                  Receipt
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setSettleLoanTarget(loan)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                              >
                                {st?.pendingUnverifiedTotal > 0 ? "Review & Settle" : "Settle"}
                              </button>
                            </>
                          )}
                          {isPrimaryAdmin &&
                            (loan.payments || []).some((p: any) => p.verified) &&
                            (loan.status === "ACTIVE" ||
                              loan.status === "OVERDUE" ||
                              loan.status === "COMPLETED") && (
                              <button
                                type="button"
                                onClick={() => setUndoTarget(loan)}
                                title="Undo Last Settlement"
                                className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-500/15 cursor-pointer"
                              >
                                <RotateCcw className="w-4 h-4" />
                              </button>
                            )}
                          {isPrimaryAdmin && loan.status === "COMPLETED" && (
                            <button
                              type="button"
                              onClick={() => setArchiveTargetIds([loan._id])}
                              title="Archive Completed Loan (Preserves Bank Ledger)"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Archive className="w-4 h-4" />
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

      {/* Quick Proof Viewer for Pending Member Loan Receipts */}
      <ProofViewerModal
        depositId={null}
        directUrl={quickProof?.url || null}
        title={quickProof?.title || "Loan Repayment Receipt"}
        onClose={() => setQuickProof(null)}
      />

      {/* Loan 360° Dossier Drawer */}
      <Loan360Drawer
        loanId={loan360Id}
        onClose={() => setLoan360Id(null)}
        onSettle={(l) => setSettleLoanTarget(l)}
      />

      {/* Settlement Modal */}
      {settleLoanTarget && (
        <LoanSettleModal
          loan={settleLoanTarget}
          renewalPeriod={renewalPeriod}
          renewalChargeRate={renewalChargeRate}
          rateHistory={health?.rateHistory || []}
          onClose={() => setSettleLoanTarget(null)}
          onSuccess={invalidateFinance}
        />
      )}

      {/* New Loan Modal */}
      <AppModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Record / Create Cooperative Loan"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleCreateLoan} className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Borrower Member
            </label>
            <MemberSearchPicker
              members={members}
              selectedId={newMemberId}
              onSelect={(m) => setNewMemberId(m?._id || "")}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Principal Amount (Rs.)
              </label>
              <input
                type="number"
                min="1"
                required
                value={newAmount}
                onChange={(e) => setNewAmount(e.target.value)}
                placeholder="e.g. 100000"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Purpose / Reason
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={newReason}
                onChange={(e) => setNewReason(e.target.value)}
                placeholder="e.g. Home / Business / Personal"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          {/* 3-Mode Loan Recording Selector */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Loan Entry Mode
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  ["DIRECT", "Active Disbursement", "Deducts from Bank Ledger"],
                  ["HISTORIC", "Historic (Opening Fund)", "Already deducted at opening"],
                  ["QUEUE", "Committee Queue", "Needs 2 approvals first"],
                ] as const
              ).map(([mode, title, sub]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setNewLoanMode(mode)}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    newLoanMode === mode
                      ? mode === "HISTORIC"
                        ? "border-amber-500 bg-amber-50/70 dark:bg-amber-500/15 ring-1 ring-amber-500/30"
                        : "border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/15 ring-1 ring-emerald-500/30"
                      : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-950"
                  }`}
                >
                  <p className="text-xs font-bold text-slate-900 dark:text-white">{title}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{sub}</p>
                </button>
              ))}
            </div>
          </div>

          {newLoanMode === "HISTORIC" && (
            <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              <strong>Historic Pre-Opening Loan:</strong> This loan principal was already deducted
              before/during initial fund setup. Recording it here will{" "}
              <strong>NOT deduct from the Bank Ledger again</strong>, while still tracking daily
              interest, renewal countdown, and all future repayments normally.
            </div>
          )}

          {(newLoanMode === "DIRECT" || newLoanMode === "HISTORIC") && (
            <div className="space-y-3.5 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <NepaliDatePicker
                  label="Loan Taken / Disbursement Date (BS ⇄ AD)"
                  value={newActivatedDate}
                  onChange={setNewActivatedDate}
                  disableFuture
                />

                {newLoanMode === "DIRECT" ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Bank Transfer Fee (Rs.) — Org Expense
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={newBankCharge}
                      onChange={(e) => setNewBankCharge(e.target.value)}
                      placeholder="0.00 (e.g. 10 or 11.30)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Deducted from Organization Bank Ledger as bank charge.
                    </p>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 flex items-center">
                    Bank transfer fee is skipped for historic opening-fund loans.
                  </div>
                )}
              </div>

              {/* Service Fee Upfront vs Repayment Selector */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Service Fee ({serviceChargeRate}% = {formatRs(newEstimatedSc)})
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewServiceFeePaid(false)}
                    className={`p-2.5 rounded-xl border text-left text-xs cursor-pointer ${
                      !newServiceFeePaid
                        ? "border-indigo-500 bg-indigo-50/70 dark:bg-indigo-500/15 font-semibold"
                        : "border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    <p className="text-slate-900 dark:text-white font-bold">Pay During Repayment</p>
                    <p className="text-[11px] text-slate-500">Keep due on loan balance</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewServiceFeePaid(true)}
                    className={`p-2.5 rounded-xl border text-left text-xs cursor-pointer ${
                      newServiceFeePaid
                        ? "border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/15 font-semibold"
                        : "border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    <p className="text-slate-900 dark:text-white font-bold">Already Paid Upfront</p>
                    <p className="text-[11px] text-slate-500">
                      Mark {formatRs(newEstimatedSc)} paid on disbursement
                    </p>
                  </button>
                </div>
              </div>

              {/* Live Accounting Preview */}
              {newPrincipalNum > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Due Date ({renewalPeriod}d term)</span>
                    <strong className="text-slate-900 dark:text-white">
                      {formatNepaliDate(newComputedDueDate)}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Service Fee ({serviceChargeRate}%)</span>
                    <strong
                      className={
                        newServiceFeePaid
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-amber-600 dark:text-amber-400"
                      }
                    >
                      {formatRs(newEstimatedSc)} ({newServiceFeePaid ? "Paid Upfront" : "Due at Repayment"})
                    </strong>
                  </div>
                  {newLoanMode === "DIRECT" && newBankFeeNum > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Bank Transfer Fee (Org Deducted)</span>
                      <strong className="text-rose-600 tabular-nums">
                        - {formatRs(newBankFeeNum, { alwaysDecimals: true })}
                      </strong>
                    </div>
                  )}
                  <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-800">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      Net Bank Ledger Impact
                    </span>
                    <strong className="tabular-nums text-slate-900 dark:text-white">
                      {newLoanMode === "HISTORIC"
                        ? "Rs. 0 (Historic Pre-Opening)"
                        : `- ${formatRs(
                            newPrincipalNum + newBankFeeNum - (newServiceFeePaid ? newEstimatedSc : 0),
                            { alwaysDecimals: newBankFeeNum % 1 !== 0 }
                          )}`}
                    </strong>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {creating && <Loader2 className="w-4 h-4 animate-spin" />}
              {newLoanMode === "HISTORIC"
                ? "Save Historic Loan"
                : newLoanMode === "DIRECT"
                  ? "Disburse & Activate Loan"
                  : "Submit to Committee"}
            </button>
          </div>
        </form>
      </AppModal>

      {/* Disburse / Activate Modal */}
      <AppModal
        open={Boolean(activateTarget)}
        onClose={() => setActivateTarget(null)}
        title="Disburse & Activate Loan"
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          {activateTarget && (
            <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <MemberAvatar
                src={activateTarget.userId?.profileImage}
                name={activateTarget.userId?.name}
                accountNumber={activateTarget.userId?.accountNumber}
                size="md"
              />
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {activateTarget.userId?.name}
                </p>
                <p className="text-xs text-slate-500">
                  #{activateTarget.userId?.accountNumber || "N/A"} • Principal{" "}
                  <strong className="text-slate-900 dark:text-white">
                    {formatRs(activateTarget.principalAmount)}
                  </strong>
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <NepaliDatePicker
              label="Actual Loan Taken Date (BS ⇄ AD)"
              value={activateDate}
              onChange={setActivateDate}
              disableFuture
            />
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Bank Transfer Fee (Rs.) — Org Expense
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                disabled={!activateOutflow}
                value={activateOutflow ? activateBankCharge : "0"}
                onChange={(e) => setActivateBankCharge(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums disabled:opacity-50"
              />
            </div>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={activateServiceFeePaid}
              onChange={(e) => setActivateServiceFeePaid(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 mt-0.5"
            />
            <span>
              <strong className="block text-slate-900 dark:text-white">
                Service Fee Paid Upfront (
                {formatRs(
                  Math.ceil(((Number(activateTarget?.principalAmount) || 0) * serviceChargeRate) / 100)
                )}
                )
              </strong>
              Leave unchecked if the member will pay the service fee during loan repayment.
            </span>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={activateOutflow}
              onChange={(e) => setActivateOutflow(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 mt-0.5"
            />
            <span>
              <strong className="block text-slate-900 dark:text-white">
                Record disbursement outflow in Bank Ledger
              </strong>
              Uncheck only if this is a historic pre-opening loan already deducted in initial fund
              setup.
            </span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setActivateTarget(null)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleActivate}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
            >
              Confirm Disbursement
            </button>
          </div>
        </div>
      </AppModal>

      {/* Smart Interest Calculator (Uses real Org rates!) */}
      <AppModal
        open={calcOpen}
        onClose={() => setCalcOpen(false)}
        title="Loan Interest Estimator"
        subtitle={`Org Policy: ${interestRate}% base (≤${renewalPeriod}d), ${penaltyRate}% overdue`}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Principal (Rs.)
              </label>
              <input
                type="number"
                min="0"
                value={calcPrincipal}
                onChange={(e) => setCalcPrincipal(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Days</label>
              <input
                type="number"
                min="0"
                value={calcDays}
                onChange={(e) => setCalcDays(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
              />
            </div>
          </div>
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">Base Interest ({calcBaseDays}d)</span>
              <span className="font-semibold tabular-nums">{formatRs(calcBaseInt)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Penalty Interest ({calcExceedDays}d)</span>
              <span className="font-semibold tabular-nums text-rose-600">{formatRs(calcPenInt)}</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 font-bold">
              <span>Total Payable</span>
              <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatRs(calcP + calcBaseInt + calcPenInt)}
              </span>
            </div>
          </div>
        </div>
      </AppModal>

      {/* Undo Settlement Confirm */}
      <ConfirmPasswordModal
        open={Boolean(undoTarget)}
        onClose={() => setUndoTarget(null)}
        onConfirmed={async () => {
          if (!undoTarget) return;
          const res = await undoLastSettlement({ loanId: undoTarget._id });
          if (!res.success) {
            toast.error(res.error || "Undo failed");
            return;
          }
          toast.success("Last settlement reversed and ledger synced.");
          invalidateFinance();
        }}
        title="Undo Last Settlement"
        description="This reverses the latest verified payment batch, restores balances, and recalculates the Bank Ledger."
        confirmLabel="Verify & Undo"
      />

      {/* Archive Single Completed Loan */}
      <ConfirmPasswordModal
        open={Boolean(archiveTargetIds)}
        onClose={() => setArchiveTargetIds(null)}
        onConfirmed={async () => {
          if (!archiveTargetIds) return;
          const res = await deleteLoans({ loanIds: archiveTargetIds });
          if (!res.success) {
            toast.error(res.error || "Archive failed");
            return;
          }
          toast.success("Completed loan archived safely (Bank Ledger preserved).");
          invalidateFinance();
        }}
        title="Archive Completed Loan"
        description="Archiving hides this completed loan from the active history list while keeping all historical Bank Ledger balances intact."
        confirmLabel="Archive Loan"
        danger={false}
      />

      {/* Archive All History */}
      <ConfirmPasswordModal
        open={archiveAllOpen}
        onClose={() => setArchiveAllOpen(false)}
        onConfirmed={async () => {
          const res = await clearLoanHistory(orgId);
          if (!res.success) {
            toast.error(res.error || "Archive failed");
            return;
          }
          toast.success("Loan history archived safely (historical Bank Ledger preserved).");
          invalidateFinance();
        }}
        title="Archive All Completed History"
        description="Completed loans will be archived from view without modifying any historical Bank Ledger closing balances."
        confirmLabel="Archive All"
        danger={false}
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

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
} from "lucide-react";
import PageHeader from "@/components/dashboard/PageHeader";
import LoanSettleModal from "@/components/dashboard/LoanSettleModal";
import Loan360Drawer from "@/components/dashboard/Loan360Drawer";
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
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const { data, isLoading, isFetching } = useLoansQuery({
    tab,
    status: statusFilter,
    search: search.trim() || undefined,
    page,
    limit: 20,
  });
  const { data: members = [] } = useUsersQuery(orgId, Boolean(orgId));
  const { data: analytics } = useAnalyticsQuery();
  const invalidateFinance = useInvalidateFinance();

  const loans = data?.data || [];
  const pagination = data?.pagination;
  const health = data?.health;

  // Modals
  const [settleLoanTarget, setSettleLoanTarget] = useState<any | null>(null);
  const [loan360Id, setLoan360Id] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [activateTarget, setActivateTarget] = useState<any | null>(null);
  const [activateBankCharge, setActivateBankCharge] = useState("0");
  const [activateOutflow, setActivateOutflow] = useState(true);
  const [undoTarget, setUndoTarget] = useState<any | null>(null);
  const [archiveTargetIds, setArchiveTargetIds] = useState<string[] | null>(null);
  const [archiveAllOpen, setArchiveAllOpen] = useState(false);

  // Create Loan form (FIXED: starts empty instead of defaulting to Admin's own ID!)
  const [newMemberId, setNewMemberId] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [newReason, setNewReason] = useState("");
  const [newDirectActive, setNewDirectActive] = useState(false);
  const [newActivatedDate, setNewActivatedDate] = useState<Date>(new Date());
  const [newBankCharge, setNewBankCharge] = useState("0");
  const [creating, setCreating] = useState(false);

  // Smart Calculator state (uses real org config rates!)
  const [calcPrincipal, setCalcPrincipal] = useState("50000");
  const [calcDays, setCalcDays] = useState("90");

  const interestRate = health?.config?.interestRate ?? 12;
  const penaltyRate = health?.config?.penaltyRate ?? 20;
  const renewalPeriod = health?.config?.renewalPeriod ?? 180;
  const renewalChargeRate = health?.config?.renewalChargeRate ?? 0.5;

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
      const res = await createLoanRequest({
        userId: newMemberId,
        organizationId: orgId,
        principalAmount: Number(newAmount) || 0,
        reason: newReason,
        activatedAt: newDirectActive ? newActivatedDate : undefined,
        bankCharge: Number(newBankCharge) || 0,
      });
      if (!res.success) {
        toast.error(res.error || "Could not create loan");
        return;
      }
      toast.success(newDirectActive ? "Loan created & activated." : "Loan request submitted.");
      setCreateOpen(false);
      setNewMemberId("");
      setNewAmount("");
      setNewReason("");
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
      Number(activateBankCharge) || 0
    );
    if (!res.success) {
      toast.error(res.error || "Activation failed");
      return;
    }
    toast.success("Loan disbursed & activated.");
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

      {/* Tabs + Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setTab("active");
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
                return (
                  <div key={loan._id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setLoan360Id(loan._id)}
                        className="text-left min-w-0 cursor-pointer"
                      >
                        <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                          {loan.userId?.name || "Unknown"}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          #{loan.userId?.accountNumber || "N/A"} • {loan.reason}
                        </p>
                      </button>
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
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          Disburse
                        </button>
                      )}
                      {(loan.status === "ACTIVE" || loan.status === "OVERDUE") && (
                        <button
                          type="button"
                          onClick={() => setSettleLoanTarget(loan)}
                          className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          Settle
                        </button>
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
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3">Borrower</th>
                  <th className="px-4 py-3">Activated / Due</th>
                  <th className="px-4 py-3 text-right">Principal</th>
                  <th className="px-4 py-3 text-right">Accrued Int. &amp; Fees</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {loans.map((loan: any) => {
                  const st = loan.stats;
                  return (
                    <tr
                      key={loan._id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => setLoan360Id(loan._id)}
                          className="text-left group cursor-pointer"
                        >
                          <p className="font-semibold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                            {loan.userId?.name || "Unknown"}
                          </p>
                          <p className="text-xs text-slate-500">
                            #{loan.userId?.accountNumber || "N/A"} • {loan.reason}
                          </p>
                        </button>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <p className="font-medium text-slate-800 dark:text-slate-200">
                          {loan.activatedAt ? formatNepaliDate(loan.activatedAt) : "Not active"}
                        </p>
                        {loan.dueDate && (
                          <p className="text-slate-500">Due: {formatNepaliDate(loan.dueDate)}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-semibold">
                        {formatRs(loan.principalAmount)}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-xs">
                        <p className="font-semibold text-blue-600 dark:text-blue-400">
                          {formatRs((st?.unpaidBaseInterest || 0) + (st?.unpaidPenaltyInterest || 0))}
                        </p>
                        <p className="text-slate-500">{st?.totalDays || 0}d elapsed</p>
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-bold text-slate-900 dark:text-white">
                        {formatRs(st?.outstandingAmount ?? loan.balanceAmount)}
                        {st?.pendingUnverifiedTotal > 0 && (
                          <span className="block text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                            +{formatRs(st.pendingUnverifiedTotal)} pending
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={st?.isOverdue ? "OVERDUE" : loan.status} />
                      </td>
                      <td className="px-4 py-3.5 text-right">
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
                              }}
                              className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              Disburse
                            </button>
                          )}
                          {(loan.status === "ACTIVE" || loan.status === "OVERDUE") && (
                            <button
                              type="button"
                              onClick={() => setSettleLoanTarget(loan)}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              Settle
                            </button>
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

        {pagination && pagination.pages > 1 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
            <span>
              Page {pagination.currentPage} of {pagination.pages} ({pagination.total} loans)
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                aria-label="Previous page"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={page >= pagination.pages}
                onClick={() => setPage((p) => p + 1)}
                aria-label="Next page"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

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
      <AppModal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Loan Request">
        <form onSubmit={handleCreateLoan} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Borrower Member
            </label>
            <MemberSearchPicker
              members={members}
              selectedId={newMemberId}
              onSelect={(m) => setNewMemberId(m?._id || "")}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Principal Amount (Rs.)
            </label>
            <input
              type="number"
              min="1"
              required
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Purpose / Reason
            </label>
            <textarea
              rows={2}
              required
              minLength={3}
              value={newReason}
              onChange={(e) => setNewReason(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={newDirectActive}
              onChange={(e) => setNewDirectActive(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600"
            />
            <span>Direct disbursement (skip committee queue)</span>
          </label>
          {newDirectActive && (
            <div className="grid grid-cols-2 gap-3">
              <NepaliDatePicker
                label="Activation Date (BS)"
                value={newActivatedDate}
                onChange={setNewActivatedDate}
                disableFuture
              />
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Bank Transfer Fee (Rs.)
                </label>
                <input
                  type="number"
                  min="0"
                  value={newBankCharge}
                  onChange={(e) => setNewBankCharge(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                />
              </div>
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
              Submit Loan
            </button>
          </div>
        </form>
      </AppModal>

      {/* Disburse / Activate Modal */}
      <AppModal
        open={Boolean(activateTarget)}
        onClose={() => setActivateTarget(null)}
        title="Disburse & Activate Loan"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Activate loan of <strong>{formatRs(activateTarget?.principalAmount)}</strong> for{" "}
            <strong>{activateTarget?.userId?.name}</strong>?
          </p>
          <div>
            <label className="block text-sm font-medium mb-1">Bank Transfer Charge (Rs.)</label>
            <input
              type="number"
              min="0"
              value={activateBankCharge}
              onChange={(e) => setActivateBankCharge(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
            />
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={activateOutflow}
              onChange={(e) => setActivateOutflow(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600"
            />
            <span>Record disbursement outflow in Bank Ledger</span>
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
    </div>
  );
}

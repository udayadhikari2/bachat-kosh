"use client";

import { memo, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Wallet,
  Landmark,
  HandCoins,
  TrendingUp,
  AlertTriangle,
  Plus,
  Clock,
  ArrowRight,
  FileBarChart,
  FileText,
  CheckCircle2,
} from "lucide-react";
import { StatCard, StatusBadge, formatRs } from "@/components/ui/Primitives";
import { MemberSavingsChart } from "@/components/analytics/DashboardCharts";
import Loan360Drawer from "@/components/dashboard/Loan360Drawer";
import {
  formatNepaliDate,
  getCurrentNepaliMonthStr,
  getUnpaidNepaliMonths,
} from "@/lib/domain/nepali-date";
import { calculateLoanStats } from "@/lib/domain/loan-math";

const LoanCountdownBadge = memo(function LoanCountdownBadge({ dueDate }: { dueDate: string }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const diffMs = new Date(dueDate).getTime() - now;
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (days < 0) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
        <Clock className="w-3.5 h-3.5" />
        Overdue by {Math.abs(days)}d
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
      <Clock className="w-3.5 h-3.5" />
      {days}d left
    </span>
  );
});

export default function MemberHomeTab({
  memberData,
  organization,
  onOpenDeposit,
}: {
  memberData: any;
  organization: any;
  onOpenDeposit: (month?: string) => void;
}) {
  const user = memberData?.user;
  const stats = memberData?.stats;
  const orgStats = memberData?.orgStats;
  const timeline = memberData?.timeline || [];
  const loans = memberData?.loans || [];

  const [loan360Id, setLoan360Id] = useState<string | null>(null);
  const currentMonthStr = useMemo(() => getCurrentNepaliMonthStr(), []);

  const unpaidMonths = useMemo(() => {
    const paidOrPending = timeline
      .filter(
        (t: any) =>
          t.type === "DEPOSIT" &&
          t.depositType === "MONTHLY" &&
          (t.status === "APPROVED" || t.status === "PENDING")
      )
      .map((t: any) => t.month);

    return getUnpaidNepaliMonths(
      organization?.financials?.initialOpeningMonth,
      organization?.financials?.initialOpeningYear,
      paidOrPending,
      currentMonthStr
    );
  }, [timeline, organization, currentMonthStr]);

  const activeLoan = useMemo(
    () => loans.find((l: any) => l.status === "ACTIVE" || l.status === "OVERDUE") || null,
    [loans]
  );

  const activeLoanStats = useMemo(
    () =>
      activeLoan
        ? calculateLoanStats(activeLoan, undefined, {
            defaultRenewalPeriod: organization?.config?.renewalPeriod || 180,
            rateHistory: organization?.rateHistory || [],
          })
        : null,
    [activeLoan, organization?.config?.renewalPeriod, organization?.rateHistory]
  );

  return (
    <div className="space-y-6">
      {/* Professional Member Hero Banner */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-14 h-14 rounded-2xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-extrabold text-xl flex items-center justify-center overflow-hidden shrink-0 border border-emerald-200 dark:border-emerald-500/30">
            {user?.profileImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.profileImage} alt={user.name} className="w-full h-full object-cover" />
            ) : (
              (user?.name || "M").charAt(0).toUpperCase()
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 truncate">
              {organization?.name || "Member Account"} • #{user?.accountNumber || "—"}
            </p>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-0.5 truncate">
              Welcome, {user?.nickname || user?.name?.split(" ")[0] || "Member"}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Current Nepali Period: <strong className="text-slate-700 dark:text-slate-200">{currentMonthStr}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href="/dashboard?tab=reports"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold transition-colors"
          >
            <FileBarChart className="w-4 h-4 text-emerald-600" />
            Audited Report
          </Link>
          <button
            type="button"
            onClick={() => onOpenDeposit(unpaidMonths[0] || currentMonthStr)}
            className="inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Upload Monthly Deposit
          </button>
        </div>
      </div>

      {/* Interactive Unpaid Months Quick-Pay Strip OR Up-To-Date Badge */}
      {unpaidMonths.length > 0 ? (
        <div className="p-4 rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {unpaidMonths.length} Monthly Deposit{unpaidMonths.length > 1 ? "s" : ""} Due
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Tap any month below to upload your deposit slip immediately (you can also bundle
                linked family accounts in the same receipt).
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {unpaidMonths.slice(0, 6).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onOpenDeposit(m)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-2xs cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Pay {m}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="px-4 py-3 rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/10 flex items-center justify-between gap-3 text-xs">
          <span className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            All monthly deposits up to {currentMonthStr} are submitted or verified!
          </span>
          <button
            type="button"
            onClick={() => onOpenDeposit(currentMonthStr)}
            className="text-emerald-700 dark:text-emerald-300 font-semibold hover:underline cursor-pointer shrink-0"
          >
            Top Up Advance
          </button>
        </div>
      )}

      {/* Personal & Cooperative KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="My Total Savings"
          value={formatRs(stats?.totalDeposits)}
          subtext="Verified monthly deposits"
          icon={<Wallet className="w-5 h-5" />}
          tone="emerald"
        />
        <StatCard
          label="Advance Credit Wallet"
          value={formatRs(stats?.currentAdvanceBalance)}
          subtext="Available for deposits or loans"
          icon={<TrendingUp className="w-5 h-5" />}
          tone="indigo"
        />
        <StatCard
          label="My Share Value (NAV)"
          value={formatRs(orgStats?.perMemberNetAssets)}
          subtext="Estimated per-member equity"
          icon={<Landmark className="w-5 h-5" />}
          tone="blue"
        />
        <StatCard
          label="Cooperative Fund Size"
          value={formatRs(orgStats?.totalCollection)}
          subtext={`Bank Cash: ${formatRs(orgStats?.closingBalance)}`}
          icon={<HandCoins className="w-5 h-5" />}
          tone="amber"
        />
      </div>

      {/* Active Loan Tracker with Direct 360° Statement Access */}
      {activeLoan && activeLoanStats && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <HandCoins className="w-4 h-4 text-emerald-600" />
                Active Loan Summary
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Activated {formatNepaliDate(activeLoan.activatedAt)} • Due{" "}
                {formatNepaliDate(activeLoan.dueDate)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeLoan.dueDate && <LoanCountdownBadge dueDate={activeLoan.dueDate} />}
              <button
                type="button"
                onClick={() => setLoan360Id(activeLoan._id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-emerald-600" />
                360° Statement
              </button>
              <Link
                href="/dashboard?tab=loans"
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                Manage <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Principal Remaining</p>
              <p className="text-base font-bold tabular-nums mt-0.5">
                {formatRs(activeLoanStats.principalOutstanding)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Accrued Interest</p>
              <p className="text-base font-bold tabular-nums mt-0.5 text-blue-600 dark:text-blue-400">
                {formatRs(activeLoanStats.unpaidBaseInterest)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Penalty &amp; Fees</p>
              <p className="text-base font-bold tabular-nums mt-0.5 text-rose-600 dark:text-rose-400">
                {formatRs(
                  activeLoanStats.unpaidPenaltyInterest +
                    activeLoanStats.unpaidSC +
                    activeLoanStats.unpaidRenewal
                )}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                Total Payoff Today
              </p>
              <p className="text-base font-extrabold tabular-nums mt-0.5 text-emerald-800 dark:text-emerald-200">
                {formatRs(activeLoanStats.outstandingAmount)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Principal Repaid</span>
                <span className="font-semibold tabular-nums">
                  {activeLoanStats.principalPaidPercent}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${activeLoanStats.principalPaidPercent}%` }}
                />
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  Term Elapsed ({activeLoanStats.termElapsedDays}/{activeLoanStats.termTotalDays}d)
                </span>
                <span className="font-semibold tabular-nums">
                  {activeLoanStats.termProgressPercent}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    activeLoanStats.isOverdue ? "bg-rose-500" : "bg-blue-500"
                  }`}
                  style={{ width: `${activeLoanStats.termProgressPercent}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Savings Trend + Recent Activity 2-Column Responsive Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-2">
          <MemberSavingsChart timeline={timeline} />
        </div>

        <div className="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Recent Activity</h2>
            <Link
              href="/dashboard?tab=deposit"
              className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              View All Deposits
            </Link>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {timeline.length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-slate-500">
                No recent transactions yet.
              </p>
            ) : (
              timeline.slice(0, 6).map((item: any) => (
                <div
                  key={`${item.type}-${item.id}`}
                  className="px-5 py-3 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white truncate text-xs sm:text-sm">
                      {item.title}
                      {item.month ? ` • ${item.month}` : ""}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {formatNepaliDate(item.date)}
                      {item.details ? ` — ${item.details}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {item.amount > 0 && (
                      <span className="font-bold tabular-nums text-xs sm:text-sm text-slate-900 dark:text-white">
                        {formatRs(item.amount)}
                      </span>
                    )}
                    <StatusBadge status={item.status} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <Loan360Drawer loanId={loan360Id} onClose={() => setLoan360Id(null)} />
    </div>
  );
}

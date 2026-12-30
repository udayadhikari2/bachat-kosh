"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Wallet,
  Landmark,
  HandCoins,
  TrendingUp,
  AlertTriangle,
  Plus,
  FileBarChart,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  History,
} from "lucide-react";
import { StatusBadge, formatRs } from "@/components/ui/Primitives";
import { MemberPortfolioChart, MemberSavingsChart } from "@/components/analytics/DashboardCharts";
import MemberDashboardSlides from "@/components/dashboard/member/MemberDashboardSlides";
import MemberLoan360Summary from "@/components/dashboard/member/MemberLoan360Summary";
import Loan360Drawer from "@/components/dashboard/Loan360Drawer";
import {
  formatNepaliDate,
  getCurrentNepaliMonthStr,
  getUnpaidNepaliMonths,
} from "@/lib/domain/nepali-date";
import { calculateLoanStats } from "@/lib/domain/loan-math";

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
  const [chartSlide, setChartSlide] = useState<0 | 1>(0);
  const [chartTouchStartX, setChartTouchStartX] = useState<number | null>(null);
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

    const excludeBaselineMonth = Boolean(
      organization?.financials?.isFrameworkLocked ||
        Number(organization?.financials?.initialOpeningBalance || 0) > 0
    );

    return getUnpaidNepaliMonths(
      organization?.financials?.initialOpeningMonth,
      organization?.financials?.initialOpeningYear,
      paidOrPending,
      currentMonthStr,
      user?.joinedMonth,
      { excludeBaselineMonth }
    );
  }, [timeline, organization, currentMonthStr, user?.joinedMonth]);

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
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Member Welcome Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-extrabold text-lg flex items-center justify-center overflow-hidden shrink-0 border border-emerald-200 dark:border-emerald-500/30">
            {user?.profileImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.profileImage} alt={user.name} className="w-full h-full object-cover" />
            ) : (
              (user?.name || "M").charAt(0).toUpperCase()
            )}
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 truncate">
              {organization?.name || "Member Account"} • #{user?.accountNumber || "—"}
            </p>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white leading-tight truncate">
              Welcome, {user?.nickname || user?.name?.split(" ")[0] || "Member"}
            </h1>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Period: <strong className="text-slate-700 dark:text-slate-200">{currentMonthStr}</strong>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
          <Link
            href="/dashboard?tab=reports"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold transition-colors"
          >
            <FileBarChart className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            Audited PDF
          </Link>
          <button
            type="button"
            onClick={() => onOpenDeposit(unpaidMonths[0] || currentMonthStr)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            Deposit Now
          </button>
        </div>
      </div>

      {/* Primary Swipeable 4-Slide Deck (Replaces Bulky Stacked KPI Cards on Mobile!) */}
      <MemberDashboardSlides
        stats={stats}
        orgStats={orgStats}
        activeLoan={activeLoan}
        activeLoanStats={activeLoanStats}
        unpaidCount={unpaidMonths.length}
        currentMonthStr={currentMonthStr}
        onOpenDeposit={() => onOpenDeposit(unpaidMonths[0] || currentMonthStr)}
        onOpenLoan360={(id) => setLoan360Id(id)}
      />

      {/* Slim Unpaid Months Quick-Pay Bar OR Up-To-Date Pill */}
      {unpaidMonths.length > 0 ? (
        <div className="px-3.5 py-3 rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
              {unpaidMonths.length} Monthly Deposit{unpaidMonths.length > 1 ? "s" : ""} Due
            </p>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {unpaidMonths.slice(0, 6).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onOpenDeposit(m)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold whitespace-nowrap shadow-2xs cursor-pointer transition-colors shrink-0"
              >
                <Plus className="w-3 h-3" />
                {m}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="px-3.5 py-2.5 rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/10 flex items-center justify-between gap-2 text-xs">
          <span className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-200 truncate">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="truncate">Deposits up to {currentMonthStr} are up to date</span>
          </span>
          <button
            type="button"
            onClick={() => onOpenDeposit(currentMonthStr)}
            className="text-emerald-700 dark:text-emerald-300 font-semibold hover:underline cursor-pointer shrink-0 text-[11px]"
          >
            Top Up
          </button>
        </div>
      )}

      {/* Desktop-Only Compact KPI Bar (Hidden on Mobile to Keep Mobile Clutter-Free) */}
      <div className="hidden lg:grid lg:grid-cols-4 gap-3.5">
        <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Wallet className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 truncate">My Total Savings</p>
            <p className="text-base font-extrabold tabular-nums text-slate-900 dark:text-white truncate">
              {formatRs(stats?.totalDeposits)}
            </p>
          </div>
        </div>
        <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <TrendingUp className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 truncate">Advance Wallet</p>
            <p className="text-base font-extrabold tabular-nums text-slate-900 dark:text-white truncate">
              {formatRs(stats?.currentAdvanceBalance)}
            </p>
          </div>
        </div>
        <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Landmark className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 truncate">My Share (NAV)</p>
            <p className="text-base font-extrabold tabular-nums text-slate-900 dark:text-white truncate">
              {formatRs(orgStats?.perMemberNetAssets)}
            </p>
          </div>
        </div>
        <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <HandCoins className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 truncate">Cooperative Fund</p>
            <p className="text-base font-extrabold tabular-nums text-slate-900 dark:text-white truncate">
              {formatRs(orgStats?.totalCollection)}
            </p>
          </div>
        </div>
      </div>

      {/* Active Loan Full 360° Summary with Live Renewal Countdown OR Past Loans Shortcut */}
      {activeLoan && activeLoanStats ? (
        <MemberLoan360Summary
          loan={activeLoan}
          stats={activeLoanStats}
          allLoans={loans}
          organization={organization}
          onOpenLoan360={(id) => setLoan360Id(id)}
        />
      ) : loans.length > 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <History className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                Past Loan History ({loans.length})
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                Latest: {formatRs(loans[0].principalAmount)} ({loans[0].status})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLoan360Id(loans[0]._id)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 shrink-0 cursor-pointer"
          >
            View 360°
          </button>
        </div>
      ) : null}

      {/* Visual Analytics: Single Swipeable Slide Card on Mobile, 2-Col Grid on Desktop */}
      <div
        className="lg:hidden space-y-2"
        onTouchStart={(e) => setChartTouchStartX(e.touches[0]?.clientX ?? null)}
        onTouchEnd={(e) => {
          if (chartTouchStartX === null) return;
          const delta = (e.changedTouches[0]?.clientX ?? chartTouchStartX) - chartTouchStartX;
          if (Math.abs(delta) > 45) setChartSlide((s) => (s === 0 ? 1 : 0));
          setChartTouchStartX(null);
        }}
      >
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setChartSlide(0)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                chartSlide === 0
                  ? "bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Savings Trend
            </button>
            <button
              type="button"
              onClick={() => setChartSlide(1)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                chartSlide === 1
                  ? "bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Portfolio Mix
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous chart"
              onClick={() => setChartSlide((s) => (s === 0 ? 1 : 0))}
              className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Next chart"
              onClick={() => setChartSlide((s) => (s === 0 ? 1 : 0))}
              className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {chartSlide === 0 ? (
          <MemberSavingsChart timeline={timeline} />
        ) : (
          <MemberPortfolioChart
            totalSavings={stats?.totalDeposits || 0}
            advanceBalance={stats?.currentAdvanceBalance || 0}
            shareNav={orgStats?.perMemberNetAssets || 0}
            activeLoanOutstanding={activeLoanStats?.outstandingAmount || 0}
          />
        )}
      </div>

      <div className="hidden lg:grid lg:grid-cols-2 gap-5">
        <MemberSavingsChart timeline={timeline} />
        <MemberPortfolioChart
          totalSavings={stats?.totalDeposits || 0}
          advanceBalance={stats?.currentAdvanceBalance || 0}
          shareNav={orgStats?.perMemberNetAssets || 0}
          activeLoanOutstanding={activeLoanStats?.outstandingAmount || 0}
        />
      </div>

      {/* Compact Recent Activity */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
            Recent Activity
          </h2>
          <Link
            href="/dashboard?tab=deposit"
            className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
          >
            View All
          </Link>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {timeline.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-slate-500">
              No recent transactions yet.
            </p>
          ) : (
            timeline.slice(0, 5).map((item: any) => (
              <div
                key={`${item.type}-${item.id}`}
                className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white truncate text-xs">
                    {item.title}
                    {item.month ? ` • ${item.month}` : ""}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {formatNepaliDate(item.date)}
                    {item.details ? ` — ${item.details}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {item.amount > 0 && (
                    <span className="font-bold tabular-nums text-xs text-slate-900 dark:text-white">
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

      <Loan360Drawer loanId={loan360Id} onClose={() => setLoan360Id(null)} />
    </div>
  );
}

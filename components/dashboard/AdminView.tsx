"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Landmark,
  Users,
  Wallet,
  HandCoins,
  AlertCircle,
  RefreshCw,
  ArrowRight,
  Scale,
  Calculator,
} from "lucide-react";
import PageHeader from "./PageHeader";
import { SyncAllButton } from "./SyncAllModal";
import { NepaliMonthPicker } from "@/components/ui/NepaliMonthPicker";
import { StatCard, TableSkeleton, EmptyState, formatRs } from "@/components/ui/Primitives";
import {
  compareNepaliMonths,
  getCurrentNepaliDate,
  getPreviousNepaliMonth,
} from "@/lib/domain/nepali-date";
import { useAnalyticsQuery, useOverviewQuery } from "@/hooks/queries/useDashboardQueries";
import {
  CashflowTrendChart,
  RevenueMixChart,
  CollectionProgressCard,
  LiquidityAndLoanAgingCard,
} from "@/components/analytics/DashboardCharts";

export default function AdminView() {
  const todayBs = getCurrentNepaliDate();
  const [selectedMonth, setSelectedMonth] = useState<string>(todayBs.monthName || "Baisakh");
  const [selectedYear, setSelectedYear] = useState<number>(todayBs.year || 2083);

  const monthQuery = selectedMonth === "all" ? "all" : `${selectedMonth} ${selectedYear}`;
  const { data, isLoading, isFetching, isError, refetch } = useOverviewQuery(monthQuery);
  const { data: analytics } = useAnalyticsQuery(
    selectedMonth === "all" ? undefined : monthQuery
  );

  const stats = data?.stats;
  const health = data?.health;
  const ledgerSummary = data?.ledgerSummary;
  const nav = data?.nav;
  const baseline = data?.baseline;
  const publishedAudit = data?.organization?.publishedAudit;
  const latestPublishedStr =
    publishedAudit?.latestPublishedMonth && publishedAudit?.latestPublishedYear
      ? `${publishedAudit.latestPublishedMonth} ${publishedAudit.latestPublishedYear}`
      : "";
  const prevCompletedMonthStr = getPreviousNepaliMonth(
    `${todayBs.monthName || "Baisakh"} ${todayBs.year || 2083}`
  );
  const auditPublishOverdue =
    Boolean(prevCompletedMonthStr) &&
    (!latestPublishedStr || compareNepaliMonths(latestPublishedStr, prevCompletedMonthStr) < 0);

  const isAll = selectedMonth === "all";
  const prevMonthLabel = isAll
    ? "Baseline Opening"
    : `Up to ${getPreviousNepaliMonth(`${selectedMonth} ${selectedYear}`)}`;
  const periodLabel = isAll ? "All Time" : `${selectedMonth} ${selectedYear}`;

  const collectionRows = [
    {
      label: "Monthly Savings Collection",
      prev: stats?.prev?.totalApprovedAmount || 0,
      curr: stats?.totalApprovedAmount || 0,
      upto: stats?.upto?.totalApprovedAmount || 0,
    },
    {
      label: "Delayed Fines & Loan Penalties",
      prev: stats?.prev?.totalDelayedFinePaid || 0,
      curr: stats?.totalDelayedFinePaid || 0,
      upto: stats?.upto?.totalDelayedFinePaid || 0,
    },
    {
      label: "Service & Renewal Charges",
      prev: stats?.prev?.totalServiceChargePaid || 0,
      curr: stats?.totalServiceChargePaid || 0,
      upto: stats?.upto?.totalServiceChargePaid || 0,
    },
    {
      label: "Loan Interest Collected",
      prev: stats?.prev?.totalLoanInterestPaid || 0,
      curr: stats?.totalLoanInterestPaid || 0,
      upto: stats?.upto?.totalLoanInterestPaid || 0,
    },
    {
      label: "Bank Interest",
      prev: stats?.prev?.bankInterest || 0,
      curr: stats?.bankInterest || 0,
      upto: stats?.upto?.bankInterest || 0,
    },
    {
      label: "NAV / Capital Contributions",
      prev: stats?.prev?.navCollection || 0,
      curr: stats?.navCollection || 0,
      upto: stats?.upto?.navCollection || 0,
    },
    {
      label: "Miscellaneous Revenue",
      prev: stats?.prev?.miscellaneous || 0,
      curr: stats?.miscellaneous || 0,
      upto: stats?.upto?.miscellaneous || 0,
    },
    {
      label: "Advance Credit Inflow",
      prev: stats?.prev?.totalAdvancedPayment || 0,
      curr: stats?.totalAdvancedPayment || 0,
      upto: stats?.upto?.totalAdvancedPayment || 0,
    },
    {
      label: "Less: Advance Credit Used",
      prev: -(stats?.prev?.totalCreditUsed || 0),
      curr: -(stats?.totalCreditUsed || 0),
      upto: -(stats?.upto?.totalCreditUsed || 0),
      isDeduction: true,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financial Overview"
        description="Real-time cash position, collection audit, and cooperative net asset valuation."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <NepaliMonthPicker
              month={selectedMonth}
              year={selectedYear}
              allowAll
              baselineMonth={baseline?.month}
              baselineYear={baseline?.year}
              onChange={(m, y) => {
                setSelectedMonth(m);
                setSelectedYear(y);
              }}
            />
            <Link
              href="/dashboard?view=nav-entry"
              className="h-9 px-3 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <Calculator className="w-4 h-4" />
              Entry NAV
            </Link>
            <SyncAllButton />
            <button
              type="button"
              onClick={() => refetch()}
              disabled={isFetching}
              aria-label="Refresh overview"
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isFetching ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        }
      />

      {/* Gentle Late-Audit Reminder Banner for Admin */}
      {!isLoading && auditPublishOverdue && (
        <Link
          href="/dashboard?view=reports"
          className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-500/10 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 transition-colors"
        >
          <div>
            <p className="text-sm font-bold text-indigo-950 dark:text-indigo-100">
              Pending Monthly Audit Publication ({prevCompletedMonthStr})
            </p>
            <p className="text-xs text-indigo-800 dark:text-indigo-300 mt-0.5">
              {latestPublishedStr
                ? `Members can currently view audited reports up to ${latestPublishedStr}. Open Reports to publish ${prevCompletedMonthStr} when ready.`
                : `No monthly audit report has been published to members yet. Open Reports to publish ${prevCompletedMonthStr}.`}
            </p>
          </div>
          <ArrowRight className="w-4 h-4 text-indigo-700 dark:text-indigo-300 shrink-0" />
        </Link>
      )}

      {/* Actionable Pending Alerts */}
      {((data?.pendingDepositsCount || 0) > 0 || (data?.pendingLoansCount || 0) > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(data?.pendingDepositsCount || 0) > 0 && (
            <Link
              href="/dashboard?view=deposits"
              className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 hover:bg-amber-50 dark:hover:bg-amber-500/15 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {data.pendingDepositsCount} Pending Deposit
                    {data.pendingDepositsCount === 1 ? "" : "s"}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Review and approve submitted member receipts
                  </p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />
            </Link>
          )}

          {(data?.pendingLoansCount || 0) > 0 && (
            <Link
              href="/dashboard?view=loans"
              className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-blue-200 dark:border-blue-500/30 bg-blue-50/70 dark:bg-blue-500/10 hover:bg-blue-50 dark:hover:bg-blue-500/15 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
                  <HandCoins className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {data.pendingLoansCount} Loan Application
                    {data.pendingLoansCount === 1 ? "" : "s"} Awaiting Action
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Committee approval or disbursement required
                  </p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-blue-700 dark:text-blue-300 shrink-0" />
            </Link>
          )}
        </div>
      )}

      {/* Bank Cashflow KPIs (Guaranteed: Opening + Inflow - Outflow = Closing) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Opening Balance"
          value={isLoading ? "—" : formatRs(ledgerSummary?.openingBalance)}
          subtext={isAll ? "Current month opening" : `${periodLabel} opening`}
          icon={<Landmark className="w-5 h-5" />}
          tone="neutral"
        />
        <StatCard
          label="Total Cash Inflow"
          value={isLoading ? "—" : formatRs(ledgerSummary?.totalCashInflow)}
          subtext="Deposits + Loan Repaid + Bank Int."
          icon={<ArrowDownLeft className="w-5 h-5" />}
          tone="emerald"
        />
        <StatCard
          label="Total Cash Outflow"
          value={isLoading ? "—" : formatRs(ledgerSummary?.totalCashOutflow)}
          subtext="Loans Disbursed + Charges + Expenses"
          icon={<ArrowUpRight className="w-5 h-5" />}
          tone="rose"
        />
        <StatCard
          label="Closing Bank Balance"
          value={isLoading ? "—" : formatRs(ledgerSummary?.closingBalance)}
          subtext="Opening + Inflow − Outflow"
          icon={<Scale className="w-5 h-5" />}
          tone="blue"
        />
      </div>

      {/* Valuation & Active Portfolio KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Net Cooperative Assets"
          value={isLoading ? "—" : formatRs(nav?.netAssets)}
          subtext={`Total Valuation: ${formatRs(nav?.totalValuation)}`}
          icon={<Landmark className="w-5 h-5" />}
          tone="indigo"
        />
        <StatCard
          label="Per-Member NAV"
          value={isLoading ? "—" : formatRs(nav?.perMemberNetAssets)}
          subtext={`Across ${data?.activeMemberCount ?? 0} active members`}
          icon={<Users className="w-5 h-5" />}
          tone="emerald"
        />
        <StatCard
          label="Active Loan Principal"
          value={isLoading ? "—" : formatRs(health?.totalActiveLoans)}
          subtext={`Accrued Interest: ${formatRs(health?.totalAccruedInterestActive)}`}
          icon={<HandCoins className="w-5 h-5" />}
          tone="amber"
        />
        <StatCard
          label="Member Advance Pool"
          value={isLoading ? "—" : formatRs(health?.totalAdvancePaidActive)}
          subtext="Held member credit liability"
          icon={<Wallet className="w-5 h-5" />}
          tone="neutral"
        />
      </div>

      {/* Visual Financial Analytics */}
      {analytics && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <CashflowTrendChart data={analytics.monthlyTrend || []} />
            <RevenueMixChart data={analytics.revenueMix || []} />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {analytics.collectionProgress && (
              <CollectionProgressCard
                progress={analytics.collectionProgress}
                month={analytics.currentMonth}
              />
            )}
            {analytics.loanAging && <LiquidityAndLoanAgingCard aging={analytics.loanAging} />}
          </div>
        </div>
      )}

      {/* Collection Breakdown Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Collection &amp; Revenue Breakdown
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Verified receipts and institutional inflows ({periodLabel})
            </p>
          </div>
          <Link
            href="/dashboard?view=reports"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
          >
            Open Full Financial Statement
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {isLoading ? (
          <TableSkeleton rows={6} />
        ) : isError ? (
          <EmptyState
            title="Failed to load overview data"
            description="Check your connection and retry."
            action={
              <button
                type="button"
                onClick={() => refetch()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
              >
                <AlertCircle className="w-4 h-4" />
                Retry
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="px-6 py-3">Category</th>
                  {!isAll && <th className="px-6 py-3 text-right">{prevMonthLabel}</th>}
                  <th className="px-6 py-3 text-right">{periodLabel}</th>
                  {!isAll && <th className="px-6 py-3 text-right">Cumulative Up To</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {collectionRows.map((row) => (
                  <tr
                    key={row.label}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td
                      className={`px-6 py-3 font-medium ${
                        row.isDeduction
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-slate-800 dark:text-slate-200"
                      }`}
                    >
                      {row.label}
                    </td>
                    {!isAll && (
                      <td className="px-6 py-3 text-right tabular-nums text-slate-600 dark:text-slate-400">
                        {formatRs(row.prev)}
                      </td>
                    )}
                    <td
                      className={`px-6 py-3 text-right tabular-nums font-semibold ${
                        row.isDeduction
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-slate-900 dark:text-white"
                      }`}
                    >
                      {formatRs(row.curr)}
                    </td>
                    {!isAll && (
                      <td className="px-6 py-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white">
                        {formatRs(row.upto)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-emerald-50/60 dark:bg-emerald-500/10 border-t-2 border-emerald-200 dark:border-emerald-500/30 text-sm font-bold text-slate-900 dark:text-white">
                  <td className="px-6 py-3.5">Grand Total Net Collection</td>
                  {!isAll && (
                    <td className="px-6 py-3.5 text-right tabular-nums">
                      {formatRs(stats?.prev?.grandTotalCollection || 0)}
                    </td>
                  )}
                  <td className="px-6 py-3.5 text-right tabular-nums text-emerald-700 dark:text-emerald-300">
                    {formatRs(stats?.grandTotalCollection || 0)}
                  </td>
                  {!isAll && (
                    <td className="px-6 py-3.5 text-right tabular-nums text-emerald-700 dark:text-emerald-300">
                      {formatRs(stats?.upto?.grandTotalCollection || 0)}
                    </td>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

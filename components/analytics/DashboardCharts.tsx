"use client";

import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
} from "recharts";
import { formatRs } from "@/components/ui/Primitives";
import { TrendingUp, PieChart as PieIcon, Users, ShieldCheck } from "lucide-react";

function compactRs(val: number): string {
  if (Math.abs(val) >= 100000) return `${(val / 100000).toFixed(1)}L`;
  if (Math.abs(val) >= 1000) return `${(val / 1000).toFixed(0)}k`;
  return String(val);
}

export function CashflowTrendChart({
  data,
}: {
  data: Array<{
    month: string;
    shortLabel: string;
    inflow: number;
    outflow: number;
    closingBalance: number;
  }>;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-600" />
            Cashflow &amp; Bank Balance Trend
          </h3>
          <p className="text-xs text-slate-500">Monthly inflows, outflows &amp; closing bank balance</p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-medium text-slate-500">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Inflow
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" /> Outflow
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-indigo-500" /> Closing
          </span>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="h-60 flex items-center justify-center text-xs text-slate-400">
          Not enough monthly ledger data to display trend yet.
        </div>
      ) : (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
              <XAxis dataKey="shortLabel" tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={compactRs} tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
              <Tooltip
                formatter={(value: unknown, name: unknown) => [formatRs(Number(value)), String(name)]}
                contentStyle={{
                  borderRadius: "12px",
                  border: "1px solid rgba(148,163,184,0.25)",
                  fontSize: "12px",
                }}
              />
              <Bar dataKey="inflow" name="Cash Inflow" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={24} />
              <Bar dataKey="outflow" name="Cash Outflow" fill="#f43f5e" radius={[6, 6, 0, 0]} maxBarSize={24} />
              <Line
                type="monotone"
                dataKey="closingBalance"
                name="Closing Balance"
                stroke="#6366f1"
                strokeWidth={2.5}
                dot={{ r: 3, fill: "#6366f1" }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

export function RevenueMixChart({
  data,
}: {
  data: Array<{ name: string; value: number; color: string }>;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
      <div className="mb-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <PieIcon className="w-4 h-4 text-indigo-600" />
          Cooperative Revenue Mix
        </h3>
        <p className="text-xs text-slate-500">Cumulative share by collection source</p>
      </div>

      {data.length === 0 ? (
        <div className="h-60 flex items-center justify-center text-xs text-slate-400">
          No revenue records yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={52}
                  outerRadius={80}
                  paddingAngle={2}
                >
                  {data.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(value: unknown) => formatRs(Number(value))} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-2 text-xs">
            {data.map((item) => {
              const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
              return (
                <div key={item.name} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300 truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate">{item.name}</span>
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white shrink-0">
                    {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function CollectionProgressCard({
  progress,
  month,
}: {
  progress: {
    totalActiveMembers: number;
    paidCount: number;
    pendingCount: number;
    unpaidCount: number;
    completionPercent: number;
  };
  month: string;
}) {
  const total = Math.max(1, progress.totalActiveMembers);
  const paidPct = (progress.paidCount / total) * 100;
  const pendingPct = (progress.pendingCount / total) * 100;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-600" />
            Monthly Collection Rate — {month}
          </h3>
          <p className="text-xs text-slate-500">
            {progress.paidCount} of {progress.totalActiveMembers} active members verified
          </p>
        </div>
        <span className="text-xl font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
          {progress.completionPercent}%
        </span>
      </div>

      <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
        <div className="bg-emerald-500 h-full transition-all" style={{ width: `${paidPct}%` }} />
        <div className="bg-amber-400 h-full transition-all" style={{ width: `${pendingPct}%` }} />
      </div>

      <div className="grid grid-cols-3 gap-2 text-xs pt-1">
        <div className="p-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold">
          Paid: {progress.paidCount}
        </div>
        <div className="p-2 rounded-lg bg-amber-50/70 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 font-semibold">
          Pending: {progress.pendingCount}
        </div>
        <div className="p-2 rounded-lg bg-rose-50/70 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 font-semibold">
          Unpaid: {progress.unpaidCount}
        </div>
      </div>
    </div>
  );
}

export function LiquidityAndLoanAgingCard({
  aging,
}: {
  aging: {
    currentCount: number;
    dueSoonCount: number;
    overdueCount: number;
    completedCount: number;
    totalPrincipalActive: number;
    availableBankCash: number;
    liquidityRatioPercent: number;
    reserveTargetPercent: number;
  };
}) {
  const isHealthy = aging.liquidityRatioPercent >= aging.reserveTargetPercent;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-600" />
            Liquidity &amp; Loan Portfolio Health
          </h3>
          <p className="text-xs text-slate-500">
            Bank Cash Reserve Ratio (Target ≥ {aging.reserveTargetPercent}%)
          </p>
        </div>
        <span
          className={`text-xl font-extrabold tabular-nums ${
            isHealthy ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
          }`}
        >
          {aging.liquidityRatioPercent}%
        </span>
      </div>

      <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${
            isHealthy ? "bg-blue-500" : "bg-rose-500"
          }`}
          style={{ width: `${aging.liquidityRatioPercent}%` }}
        />
      </div>

      <div className="grid grid-cols-4 gap-2 text-xs pt-1">
        <div className="p-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold text-center">
          Current: {aging.currentCount}
        </div>
        <div className="p-2 rounded-lg bg-amber-50/70 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 font-semibold text-center">
          ≤30d: {aging.dueSoonCount}
        </div>
        <div className="p-2 rounded-lg bg-rose-50/70 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 font-semibold text-center">
          Overdue: {aging.overdueCount}
        </div>
        <div className="p-2 rounded-lg bg-blue-50/70 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 font-semibold text-center">
          Closed: {aging.completedCount}
        </div>
      </div>
    </div>
  );
}

export function MemberSavingsChart({
  timeline,
}: {
  timeline: Array<{ type: string; status: string; month?: string; amount: number }>;
}) {
  const byMonth = new Map<string, number>();
  for (const t of timeline) {
    if (t.type !== "DEPOSIT" || t.status !== "APPROVED" || !t.month) continue;
    byMonth.set(t.month, (byMonth.get(t.month) || 0) + (Number(t.amount) || 0));
  }
  const chartData = Array.from(byMonth.entries())
    .slice(0, 6)
    .reverse()
    .map(([month, amount]) => ({
      month: month.split(" ")[0]?.slice(0, 3) || month,
      fullMonth: month,
      amount,
    }));

  if (chartData.length === 0) return null;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
      <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
        My Recent Savings Trend
      </h3>
      <p className="text-xs text-slate-500 mb-3">Approved deposits by Nepali month</p>
      <div className="h-44 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
            <YAxis tickFormatter={compactRs} tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
            <Tooltip
              formatter={(value: unknown) => [formatRs(Number(value)), "Saved"]}
              labelFormatter={(_l, payload) => payload?.[0]?.payload?.fullMonth || ""}
            />
            <Bar dataKey="amount" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={32} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function MemberPortfolioChart({
  totalSavings,
  advanceBalance,
  shareNav,
  activeLoanOutstanding,
}: {
  totalSavings: number;
  advanceBalance: number;
  shareNav: number;
  activeLoanOutstanding: number;
}) {
  const slices = [
    { name: "My Savings", value: Math.max(0, Math.round(totalSavings)), color: "#059669" },
    { name: "Advance Wallet", value: Math.max(0, Math.round(advanceBalance)), color: "#6366f1" },
    { name: "Share NAV", value: Math.max(0, Math.round(shareNav)), color: "#2563eb" },
    { name: "Active Loan", value: Math.max(0, Math.round(activeLoanOutstanding)), color: "#f59e0b" },
  ].filter((s) => s.value > 0);

  if (slices.length === 0) return null;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
      <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
        <PieIcon className="w-4 h-4 text-indigo-600" />
        My Financial Snapshot
      </h3>
      <p className="text-xs text-slate-500 mb-3">Savings, advance credit, share NAV &amp; active loan</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={slices}
                dataKey="value"
                nameKey="name"
                innerRadius={44}
                outerRadius={70}
                paddingAngle={3}
              >
                {slices.map((s) => (
                  <Cell key={s.name} fill={s.color} />
                ))}
              </Pie>
              <Tooltip formatter={(value: unknown) => formatRs(Number(value))} />
            </PieChart>
          </ResponsiveContainer>
        </div>

        <div className="space-y-2 text-xs">
          {slices.map((s) => (
            <div key={s.name} className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300 truncate">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: s.color }}
                />
                <span className="truncate">{s.name}</span>
              </span>
              <span className="font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
                {formatRs(s.value)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

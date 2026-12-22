"use client";

import Link from "next/link";
import { Building2, Users, ShieldCheck, Landmark, ArrowRight, Plus } from "lucide-react";
import PageHeader from "./PageHeader";
import { StatCard, StatusBadge, TableSkeleton, EmptyState, formatRs } from "@/components/ui/Primitives";
import { useOrganizationsQuery } from "@/hooks/queries/useDashboardQueries";

export default function DeveloperView() {
  const { data, isLoading, isError, refetch } = useOrganizationsQuery();
  const orgs = data?.organizations || [];
  const stats = data?.stats;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform Overview"
        description="Manage cooperative organizations, administrators, and global platform health."
        actions={
          <Link
            href="/dashboard?view=organizations"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors"
          >
            <Plus className="w-4 h-4" />
            Manage Organizations
          </Link>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Organizations"
          value={isLoading ? "—" : String(stats?.totalOrganizations ?? 0)}
          subtext={stats ? `${stats.activeOrganizations} active` : undefined}
          icon={<Building2 className="w-5 h-5" />}
          tone="emerald"
        />
        <StatCard
          label="Total Members"
          value={isLoading ? "—" : String(stats?.totalUsers ?? 0)}
          subtext="Across all cooperatives"
          icon={<Users className="w-5 h-5" />}
          tone="blue"
        />
        <StatCard
          label="Active Admins"
          value={isLoading ? "—" : String(stats?.activeAdmins ?? 0)}
          subtext="Organization controllers"
          icon={<ShieldCheck className="w-5 h-5" />}
          tone="indigo"
        />
        <StatCard
          label="Global Liquidity"
          value={isLoading ? "—" : formatRs(stats?.globalLiquidity ?? 0)}
          subtext="Sum of latest ledger closings"
          icon={<Landmark className="w-5 h-5" />}
          tone="amber"
        />
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Registered Cooperatives
          </h2>
          <Link
            href="/dashboard?view=organizations"
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
          >
            View all
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {isLoading ? (
          <TableSkeleton rows={4} />
        ) : isError ? (
          <EmptyState
            title="Could not load organizations"
            action={
              <button
                type="button"
                onClick={() => refetch()}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
              >
                Retry
              </button>
            }
          />
        ) : orgs.length === 0 ? (
          <EmptyState
            title="No organizations yet"
            description="Create your first cooperative organization to begin onboarding members."
            action={
              <Link
                href="/dashboard?view=organizations"
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold"
              >
                Create Organization
              </Link>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="px-6 py-3">Organization</th>
                  <th className="px-6 py-3">Bank</th>
                  <th className="px-6 py-3">Monthly Deposit</th>
                  <th className="px-6 py-3">Interest / Penalty</th>
                  <th className="px-6 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {orgs.slice(0, 8).map((org: any) => (
                  <tr
                    key={org._id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-6 py-3.5 font-semibold text-slate-900 dark:text-white">
                      {org.name}
                    </td>
                    <td className="px-6 py-3.5 text-slate-600 dark:text-slate-300">
                      {org.bankDetails?.bankName || "—"}
                    </td>
                    <td className="px-6 py-3.5 tabular-nums font-medium">
                      {formatRs(org.config?.monthlyDepositAmount || 0)}
                    </td>
                    <td className="px-6 py-3.5 tabular-nums text-slate-600 dark:text-slate-300">
                      {org.config?.interestRate ?? 12}% / {org.config?.penaltyRate ?? 20}%
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusBadge status={org.isActive ? "ACTIVE" : "DELETED"} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

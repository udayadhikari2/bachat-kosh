"use client";

import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getCurrentNepaliMonthStr } from "@/lib/domain/nepali-date";

async function apiGet<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: "same-origin" });
  const json = await res.json();
  if (!res.ok || json?.success === false) {
    throw new Error(json?.error || `Request failed (${res.status})`);
  }
  return json as T;
}

export const queryKeys = {
  overview: (month: string, orgId?: string) => ["overview", month, orgId || "self"] as const,
  deposits: (params: Record<string, string | number | undefined>) => ["deposits", params] as const,
  depositProof: (id: string) => ["deposit-proof", id] as const,
  aggregations: (params: Record<string, string | number | undefined>) =>
    ["aggregations", params] as const,
  loans: (params: Record<string, string | number | boolean | undefined>) =>
    ["loans", params] as const,
  ledger: (month: string, orgId?: string) => ["ledger", month, orgId || "self"] as const,
  users: (orgId?: string) => ["users", orgId || "all"] as const,
  organizations: () => ["organizations"] as const,
  notifications: () => ["notifications"] as const,
  memberDashboard: (userId?: string) => ["member-dashboard", userId || "self"] as const,
  reports: (month: string, orgId?: string) => ["reports", month, orgId || "self"] as const,
  analytics: (month?: string, orgId?: string) => ["analytics", month || "current", orgId || "self"] as const,
  member360: (userId?: string) => ["member-360", userId || "none"] as const,
  loan360: (loanId?: string) => ["loan-360", loanId || "none"] as const,
  memberReport: (month: string, userId?: string) => ["member-report", month, userId || "self"] as const,
  familyRequests: () => ["family-requests"] as const,
  linkedMonthStatus: (month: string, userIds: string) =>
    ["linked-month-status", month, userIds] as const,
  navValuation: (month: string, orgId?: string) =>
    ["nav-valuation", month, orgId || "self"] as const,
  auditLogs: (params: Record<string, string | number | undefined>) =>
    ["audit-logs", params] as const,
  fiscalSummary: (fyStartYear: number, orgId?: string) =>
    ["fiscal-summary", fyStartYear, orgId || "self"] as const,
};

function dataUrl(
  resource: string,
  params: Record<string, string | number | boolean | undefined> = {}
) {
  const sp = new URLSearchParams({ resource });
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  });
  return `/api/v1/data?${sp.toString()}`;
}

export function useOverviewQuery(month: string, orgId?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.overview(month, orgId),
    queryFn: () =>
      apiGet<{ success: true; data: any }>(dataUrl("overview", { month, orgId })).then(
        (r) => r.data
      ),
    enabled,
    staleTime: 30 * 1000,
    refetchInterval: 45 * 1000,
    refetchOnWindowFocus: true,
  });
}

export function useDepositsQuery(
  params: {
    orgId?: string;
    month?: string;
    status?: string;
    sortBy?: "renewal_soonest" | "outstanding_desc" | "disbursed_newest" | "borrower_asc";
    search?: string;
    page?: number;
    limit?: number;
    fromDate?: string;
    toDate?: string;
    types?: string;
  },
  enabled = true
) {
  return useQuery({
    queryKey: queryKeys.deposits(params),
    queryFn: () =>
      apiGet<{ success: true; data: any[]; pagination: any; pendingCount: number }>(
        dataUrl("deposits", params)
      ),
    enabled,
    staleTime: 25 * 1000,
    refetchInterval: 30 * 1000,
    refetchOnWindowFocus: true,
    placeholderData: (prev) => prev,
  });
}

export function useDepositProofQuery(depositId: string | null) {
  return useQuery({
    queryKey: queryKeys.depositProof(depositId || ""),
    queryFn: () =>
      apiGet<{ success: true; proof: string }>(
        dataUrl("deposit-proof", { id: depositId || "" })
      ).then((r) => r.proof),
    enabled: Boolean(depositId),
    staleTime: 10 * 60 * 1000,
  });
}

export function useAggregationsQuery(
  params: { orgId?: string; month?: string; search?: string; page?: number; limit?: number },
  enabled = true
) {
  return useQuery({
    queryKey: queryKeys.aggregations(params),
    queryFn: () =>
      apiGet<{ success: true; data: any[]; pagination: any }>(dataUrl("aggregations", params)),
    enabled,
    staleTime: 60 * 1000,
    placeholderData: (prev) => prev,
  });
}

export function useLoansQuery(
  params: {
    orgId?: string;
    tab?: "active" | "history";
    status?: string;
    sortBy?: "renewal_soonest" | "outstanding_desc" | "disbursed_newest" | "borrower_asc";
    search?: string;
    page?: number;
    limit?: number;
    includeArchived?: boolean;
  },
  enabled = true
) {
  return useQuery({
    queryKey: queryKeys.loans(params),
    queryFn: () =>
      apiGet<{ success: true; data: any[]; pagination: any; health: any }>(
        dataUrl("loans", params)
      ),
    enabled,
    staleTime: 25 * 1000,
    refetchInterval: 30 * 1000,
    refetchOnWindowFocus: true,
    placeholderData: (prev) => prev,
  });
}

export function useLedgerQuery(month: string, orgId?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.ledger(month, orgId),
    queryFn: () =>
      apiGet<{ success: true; data: any }>(dataUrl("ledger", { month, orgId })).then(
        (r) => r.data
      ),
    enabled: enabled && Boolean(month),
    staleTime: 30 * 1000,
    refetchInterval: 45 * 1000,
    refetchOnWindowFocus: true,
  });
}

export function useUsersQuery(orgId?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.users(orgId),
    queryFn: () =>
      apiGet<{ success: true; data: any[] }>(dataUrl("users", { orgId })).then((r) => r.data),
    enabled,
    staleTime: 2 * 60 * 1000,
  });
}

export function useOrganizationsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.organizations(),
    queryFn: () =>
      apiGet<{ success: true; data: { organizations: any[]; stats: any } }>(
        dataUrl("organizations")
      ).then((r) => r.data),
    enabled,
    staleTime: 60 * 1000,
  });
}

export function useNotificationsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.notifications(),
    queryFn: () =>
      apiGet<{ success: true; data: any[]; unreadCount: number }>(
        dataUrl("notifications", { limit: 40 })
      ),
    enabled,
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });
}

export function useNotificationActions() {
  const qc = useQueryClient();

  const markRead = useMutation({
    mutationFn: async (id: string) => {
      await fetch("/api/v1/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
    },
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: queryKeys.notifications() });
      const prev = qc.getQueryData<{ data: any[]; unreadCount: number }>(queryKeys.notifications());
      if (prev) {
        const nextData = prev.data.map((n) => (n._id === id ? { ...n, isRead: true } : n));
        qc.setQueryData(queryKeys.notifications(), {
          ...prev,
          data: nextData,
          unreadCount: nextData.filter((n) => !n.isRead).length,
        });
      }
      return { prev };
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKeys.notifications(), ctx.prev);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.notifications() }),
  });

  const markAllRead = useMutation({
    mutationFn: async () => {
      await fetch("/api/v1/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAll: true }),
      });
    },
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: queryKeys.notifications() });
      const prev = qc.getQueryData<{ data: any[]; unreadCount: number }>(queryKeys.notifications());
      if (prev) {
        qc.setQueryData(queryKeys.notifications(), {
          ...prev,
          data: prev.data.map((n) => ({ ...n, isRead: true })),
          unreadCount: 0,
        });
      }
      return { prev };
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.notifications() }),
  });

  const dismiss = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/v1/notifications?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: queryKeys.notifications() });
      const prev = qc.getQueryData<{ data: any[]; unreadCount: number }>(queryKeys.notifications());
      if (prev) {
        const nextData = prev.data.filter((n) => n._id !== id);
        qc.setQueryData(queryKeys.notifications(), {
          ...prev,
          data: nextData,
          unreadCount: nextData.filter((n) => !n.isRead).length,
        });
      }
      return { prev };
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.notifications() }),
  });

  return { markRead, markAllRead, dismiss };
}

export function useMemberDashboardQuery(userId?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.memberDashboard(userId),
    queryFn: () =>
      apiGet<{ success: true; data: any }>(dataUrl("member", { userId })).then((r) => r.data),
    enabled,
    staleTime: 30 * 1000,
    refetchInterval: 45 * 1000,
    refetchOnWindowFocus: true,
  });
}

export function useReportsQuery(month: string, orgId?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.reports(month, orgId),
    queryFn: () =>
      apiGet<{ success: true; data: any }>(dataUrl("reports", { month, orgId })).then(
        (r) => r.data
      ),
    enabled: enabled && Boolean(month),
    staleTime: 60 * 1000,
  });
}

export function useAnalyticsQuery(month?: string, orgId?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.analytics(month, orgId),
    queryFn: () =>
      apiGet<{ success: true; data: any }>(dataUrl("analytics", { month, orgId })).then(
        (r) => r.data
      ),
    enabled,
    staleTime: 60 * 1000,
  });
}

export function useMember360Query(userId: string | null) {
  return useQuery({
    queryKey: queryKeys.member360(userId || undefined),
    queryFn: () =>
      apiGet<{ success: true; data: any }>(
        dataUrl("member-360", { userId: userId || "" })
      ).then((r) => r.data),
    enabled: Boolean(userId),
    staleTime: 30 * 1000,
  });
}

export function useLoan360Query(loanId: string | null) {
  return useQuery({
    queryKey: queryKeys.loan360(loanId || undefined),
    queryFn: () =>
      apiGet<{ success: true; data: any }>(
        dataUrl("loan-360", { loanId: loanId || "" })
      ).then((r) => r.data),
    enabled: Boolean(loanId),
    staleTime: 30 * 1000,
  });
}

export function useMemberReportQuery(month: string, userId?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.memberReport(month, userId),
    queryFn: () =>
      apiGet<{ success: true; data: any }>(
        dataUrl("member-report", { month, userId })
      ).then((r) => r.data),
    enabled: enabled && Boolean(month),
    staleTime: 60 * 1000,
  });
}

export function useFamilyRequestsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.familyRequests(),
    queryFn: () =>
      apiGet<{ success: true; data: { incoming: any[]; outgoing: any[] } }>(
        dataUrl("family-requests")
      ).then((r) => r.data),
    enabled,
    staleTime: 30 * 1000,
  });
}

export function useLinkedMonthStatusQuery(month: string, userIds: string[], enabled = true) {
  const joined = [...userIds].sort().join(",");
  return useQuery({
    queryKey: queryKeys.linkedMonthStatus(month, joined),
    queryFn: () =>
      apiGet<{
        success: true;
        data: Record<string, { status: "UNPAID" | "PENDING" | "APPROVED"; amount?: number }>;
      }>(dataUrl("linked-month-status", { month, userIds: joined })).then((r) => r.data),
    enabled: enabled && Boolean(month) && userIds.length > 0,
    staleTime: 15 * 1000,
  });
}

export function useNavValuationQuery(month: string, orgId?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.navValuation(month, orgId),
    queryFn: () =>
      apiGet<{ success: true; data: any }>(
        dataUrl("nav-valuation", { month, orgId })
      ).then((r) => r.data),
    enabled: enabled && Boolean(month),
    staleTime: 60 * 1000,
  });
}

export function useAuditLogsQuery(
  params: { action?: string; page?: number; limit?: number; orgId?: string },
  enabled = true
) {
  return useQuery({
    queryKey: queryKeys.auditLogs(params),
    queryFn: () =>
      apiGet<{ success: true; data: any[]; actions: string[]; pagination: any }>(
        dataUrl("audit-logs", params)
      ),
    enabled,
    staleTime: 30 * 1000,
    placeholderData: (prev) => prev,
  });
}

export function useFiscalSummaryQuery(fyStartYear: number, orgId?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.fiscalSummary(fyStartYear, orgId),
    queryFn: () =>
      apiGet<{ success: true; data: any }>(
        dataUrl("fiscal-summary", { fyStartYear, orgId })
      ).then((r) => r.data),
    enabled: enabled && fyStartYear > 2000,
    staleTime: 60 * 1000,
  });
}

/**
 * Background-warms the most-used admin tabs shortly after initial mount so
 * even the VERY FIRST click on Deposits, Loans, Ledger, or Members is 0ms instant!
 */
export function usePrefetchAdminWorkspace(orgId?: string, enabled = false) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled || !orgId) return;
    const monthStr = getCurrentNepaliMonthStr();
    const timer = setTimeout(() => {
      qc.prefetchQuery({
        queryKey: queryKeys.deposits({ month: monthStr, status: "PENDING", page: 1, limit: 30 }),
        queryFn: () =>
          apiGet(dataUrl("deposits", { month: monthStr, status: "PENDING", page: 1, limit: 30 })),
      });
      qc.prefetchQuery({
        queryKey: queryKeys.loans({ tab: "active", status: "all", page: 1, limit: 30 }),
        queryFn: () =>
          apiGet(dataUrl("loans", { tab: "active", status: "all", page: 1, limit: 30 })),
      });
      qc.prefetchQuery({
        queryKey: queryKeys.ledger(monthStr),
        queryFn: () => apiGet<{ data: any }>(dataUrl("ledger", { month: monthStr })).then((r) => r.data),
      });
      qc.prefetchQuery({
        queryKey: queryKeys.users(orgId),
        queryFn: () => apiGet<{ data: any[] }>(dataUrl("users", { orgId })).then((r) => r.data),
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [qc, orgId, enabled]);
}

export function useInvalidateFinance() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["overview"] });
    qc.invalidateQueries({ queryKey: ["deposits"] });
    qc.invalidateQueries({ queryKey: ["aggregations"] });
    qc.invalidateQueries({ queryKey: ["loans"] });
    qc.invalidateQueries({ queryKey: ["loan-360"] });
    qc.invalidateQueries({ queryKey: ["ledger"] });
    qc.invalidateQueries({ queryKey: ["reports"] });
    qc.invalidateQueries({ queryKey: ["analytics"] });
    qc.invalidateQueries({ queryKey: ["member-dashboard"] });
    qc.invalidateQueries({ queryKey: ["member-report"] });
    qc.invalidateQueries({ queryKey: ["family-requests"] });
    qc.invalidateQueries({ queryKey: ["linked-month-status"] });
    qc.invalidateQueries({ queryKey: ["member-360"] });
    qc.invalidateQueries({ queryKey: ["users"] });
    qc.invalidateQueries({ queryKey: ["notifications"] });
    qc.invalidateQueries({ queryKey: ["nav-valuation"] });
  };
}

"use client";

import { useState } from "react";
import { ShieldCheck, ChevronDown, ChevronUp, Filter } from "lucide-react";
import { StatusBadge, TableSkeleton, EmptyState } from "@/components/ui/Primitives";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { formatNepaliDate } from "@/lib/domain/nepali-date";
import { useAuditLogsQuery } from "@/hooks/queries/useDashboardQueries";

function formatActionLabel(action: string) {
  return action
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function summarizeValues(val: unknown): string {
  if (!val || typeof val !== "object") return "—";
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj).slice(0, 4);
  if (keys.length === 0) return "—";
  return keys
    .map((k) => {
      const v = obj[k];
      if (v === null || v === undefined) return `${k}: —`;
      if (typeof v === "object") return `${k}: {...}`;
      return `${k}: ${String(v).slice(0, 40)}`;
    })
    .join(" • ");
}

export default function AuditLogSection() {
  const [action, setAction] = useState("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data, isLoading, isFetching } = useAuditLogsQuery({
    action: action === "ALL" ? undefined : action,
    page,
    limit: pageSize,
  });

  const logs = data?.data || [];
  const actions: string[] = data?.actions || [];
  const pagination = data?.pagination;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Admin Audit Trail (Read-Only Security Log)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Immutable record of every financial &amp; governance change: rate revisions, Entry NAV
            enrollments, advance adjustments, audit publishes, and deletions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-slate-400" />
          <select
            aria-label="Filter by audit action"
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <option value="ALL">All Actions ({pagination?.total ?? 0})</option>
            {actions.map((a) => (
              <option key={a} value={a}>
                {formatActionLabel(a)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isLoading ? (
        <TableSkeleton rows={5} />
      ) : logs.length === 0 ? (
        <EmptyState
          title="No audit events found"
          description="Administrative actions will automatically appear here with BS & AD timestamps."
        />
      ) : (
        <div
          className={`rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden divide-y divide-slate-200 dark:divide-slate-800 ${
            isFetching ? "opacity-75" : ""
          }`}
        >
          {logs.map((log: any) => {
            const expanded = expandedId === log._id;
            return (
              <div key={log._id} className="bg-white dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : log._id)}
                  className="w-full px-4 py-3 text-left flex items-start justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {formatActionLabel(log.action)}
                      </span>
                      <StatusBadge status={log.status === "SUCCESS" ? "APPROVED" : log.status} />
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      By <strong className="text-slate-700 dark:text-slate-300">{log.adminName}</strong> •{" "}
                      {formatNepaliDate(log.createdAt)}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate max-w-xl">
                      {summarizeValues(log.newValues || log.previousValues)}
                    </p>
                  </div>
                  <span className="text-slate-400 shrink-0 mt-1">
                    {expanded ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </span>
                </button>

                {expanded && (
                  <div className="px-4 pb-4 pt-1 bg-slate-50/70 dark:bg-slate-950/60 grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                    {log.previousValues && (
                      <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        <p className="font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                          Previous Values
                        </p>
                        <pre className="overflow-x-auto text-[11px] text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-all max-h-48">
                          {JSON.stringify(log.previousValues, null, 2)}
                        </pre>
                      </div>
                    )}
                    {log.newValues && (
                      <div className="p-3 rounded-xl border border-emerald-200/70 dark:border-emerald-500/25 bg-white dark:bg-slate-900">
                        <p className="font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-1.5">
                          Recorded Values
                        </p>
                        <pre className="overflow-x-auto text-[11px] text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-all max-h-48">
                          {JSON.stringify(log.newValues, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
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
  );
}

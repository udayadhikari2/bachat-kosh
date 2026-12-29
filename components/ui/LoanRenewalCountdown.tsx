"use client";

import { memo, useEffect, useState } from "react";
import { Clock, AlertTriangle, CalendarClock } from "lucide-react";
import { formatNepaliDate } from "@/lib/domain/nepali-date";

interface CountdownParts {
  isOverdue: boolean;
  isDueSoon: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

function computeCountdownParts(dueDate: string | Date, nowMs: number): CountdownParts {
  const targetMs = new Date(dueDate).getTime();
  if (Number.isNaN(targetMs)) {
    return { isOverdue: false, isDueSoon: false, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const diffMs = targetMs - nowMs;
  const isOverdue = diffMs < 0;
  const absSeconds = Math.floor(Math.abs(diffMs) / 1000);
  const days = Math.floor(absSeconds / 86400);
  const hours = Math.floor((absSeconds % 86400) / 3600);
  const minutes = Math.floor((absSeconds % 3600) / 60);
  const seconds = absSeconds % 60;
  const isDueSoon = !isOverdue && days <= 15;
  return { isOverdue, isDueSoon, days, hours, minutes, seconds };
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

/**
 * Live ticking renewal/due-date countdown showing Days, Hours, Minutes, and Seconds
 * alongside the official Nepali (BS) renewal due date.
 */
export const LoanRenewalCountdown = memo(function LoanRenewalCountdown({
  dueDate,
  renewalCount = 0,
  variant = "full",
}: {
  dueDate: string | Date;
  renewalCount?: number;
  variant?: "compact" | "full";
}) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const parts = computeCountdownParts(dueDate, nowMs);
  const bsDue = formatNepaliDate(dueDate);

  if (variant === "compact") {
    const toneClass = parts.isOverdue
      ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30"
      : parts.isDueSoon
        ? "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
        : "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30";

    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold tabular-nums ${toneClass}`}
        title={`Renewal Due Date: ${bsDue}`}
      >
        {parts.isOverdue ? (
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <Clock className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>
          {parts.isOverdue ? "Overdue " : ""}
          {parts.days}d {pad2(parts.hours)}h {pad2(parts.minutes)}m {pad2(parts.seconds)}s
        </span>
      </span>
    );
  }

  const wrapperTone = parts.isOverdue
    ? "border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10"
    : parts.isDueSoon
      ? "border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10"
      : "border-emerald-200/80 dark:border-emerald-500/25 bg-emerald-50/50 dark:bg-emerald-500/10";

  const headingTone = parts.isOverdue
    ? "text-rose-700 dark:text-rose-300"
    : parts.isDueSoon
      ? "text-amber-800 dark:text-amber-300"
      : "text-emerald-700 dark:text-emerald-300";

  const boxTone = parts.isOverdue
    ? "bg-white dark:bg-slate-900 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300"
    : parts.isDueSoon
      ? "bg-white dark:bg-slate-900 border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300"
      : "bg-white dark:bg-slate-900 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300";

  const units = [
    { label: "Days", value: String(parts.days) },
    { label: "Hours", value: pad2(parts.hours) },
    { label: "Mins", value: pad2(parts.minutes) },
    { label: "Secs", value: pad2(parts.seconds) },
  ];

  return (
    <div
      className={`rounded-xl border p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${wrapperTone}`}
    >
      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-white/90 dark:bg-slate-900/80 border border-current/15 ${headingTone}`}
        >
          {parts.isOverdue ? (
            <AlertTriangle className="w-4 h-4" />
          ) : (
            <CalendarClock className="w-4 h-4" />
          )}
        </div>
        <div className="min-w-0">
          <p className={`text-[11px] font-bold uppercase tracking-wider ${headingTone}`}>
            {parts.isOverdue
              ? "Renewal / Due Date Passed (Overdue)"
              : parts.isDueSoon
                ? "Renewal Due Soon — Countdown"
                : "Next Renewal / Due Date Countdown"}
          </p>
          <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
            {bsDue}
            <span className="ml-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              • {renewalCount > 0 ? `Renewed ${renewalCount}×` : "Original Term"}
            </span>
          </p>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1.5 sm:gap-2 shrink-0">
        {units.map((u) => (
          <div
            key={u.label}
            className={`px-2 py-1.5 rounded-lg border text-center min-w-[48px] sm:min-w-[54px] shadow-2xs ${boxTone}`}
          >
            <p className="text-sm sm:text-base font-extrabold leading-none tabular-nums">
              {u.value}
            </p>
            <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mt-1">
              {u.label}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
});

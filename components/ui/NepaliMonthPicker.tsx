"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  getCurrentNepaliDate,
  getNepaliMonthAdSpan,
  getNepaliYearRange,
  getNextNepaliMonth,
  getPreviousNepaliMonth,
  isMonthBeforeBaseline,
  NEPALI_MONTHS,
  parseNepaliMonth,
} from "@/lib/domain/nepali-date";

export function NepaliMonthPicker({
  month,
  year,
  onChange,
  baselineMonth,
  baselineYear,
  allowAll = false,
  showAdSpan = true,
  className = "",
}: {
  month: string; // "" or "all" when allowAll
  year: number;
  onChange: (nextMonth: string, nextYear: number) => void;
  baselineMonth?: string;
  baselineYear?: number;
  allowAll?: boolean;
  showAdSpan?: boolean;
  className?: string;
}) {
  const current = getCurrentNepaliDate();
  const minYear =
    baselineYear && baselineYear > 2000 ? baselineYear : Math.max(2078, current.year - 3);
  const years = getNepaliYearRange(minYear, 1);
  const maxYear = years[years.length - 1] || current.year + 1;

  const isAllMode = allowAll && (month === "all" || month === "");
  const monthIdx = NEPALI_MONTHS.indexOf(month as (typeof NEPALI_MONTHS)[number]);
  const adSpan =
    showAdSpan && !isAllMode && monthIdx >= 0 && year >= 2000
      ? getNepaliMonthAdSpan(year, monthIdx + 1, true)
      : "";

  const prevMonthStr = !isAllMode && monthIdx >= 0 ? getPreviousNepaliMonth(`${month} ${year}`) : "";
  const prevParsed = prevMonthStr ? parseNepaliMonth(prevMonthStr) : null;
  const canGoPrev = isAllMode
    ? true
    : Boolean(
        prevParsed?.valid &&
          prevParsed.year >= minYear &&
          !isMonthBeforeBaseline(prevParsed.normalized, baselineMonth, baselineYear)
      );

  const nextMonthStr = !isAllMode && monthIdx >= 0 ? getNextNepaliMonth(`${month} ${year}`) : "";
  const nextParsed = nextMonthStr ? parseNepaliMonth(nextMonthStr) : null;
  const canGoNext = isAllMode ? true : Boolean(nextParsed?.valid && nextParsed.year <= maxYear);

  const handleStepPrev = () => {
    if (isAllMode) {
      onChange(current.monthName || "Baisakh", current.year || 2083);
      return;
    }
    if (canGoPrev && prevParsed?.valid) {
      onChange(prevParsed.monthName, prevParsed.year);
    }
  };

  const handleStepNext = () => {
    if (isAllMode) {
      onChange(current.monthName || "Baisakh", current.year || 2083);
      return;
    }
    if (canGoNext && nextParsed?.valid) {
      onChange(nextParsed.monthName, nextParsed.year);
    }
  };

  const handleYearChange = (nextYear: number) => {
    if (allowAll && (!month || month === "all")) {
      onChange(month, nextYear);
      return;
    }
    // Clamp month if switching to baselineYear makes selected month pre-baseline
    if (
      baselineMonth &&
      baselineYear &&
      nextYear === baselineYear &&
      isMonthBeforeBaseline(`${month} ${nextYear}`, baselineMonth, baselineYear)
    ) {
      onChange(baselineMonth, nextYear);
      return;
    }
    onChange(month, nextYear);
  };

  return (
    <div className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      <button
        type="button"
        onClick={handleStepPrev}
        disabled={!canGoPrev}
        aria-label="Previous Nepali month"
        title={prevParsed?.valid ? `Previous: ${prevParsed.normalized}` : "Previous month"}
        className="h-9 w-8 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0"
      >
        <ChevronLeft className="w-4 h-4" />
      </button>

      <select
        aria-label="Nepali Month"
        value={month}
        onChange={(e) => onChange(e.target.value, year)}
        className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/40 cursor-pointer"
      >
        {allowAll && <option value="all">All Months</option>}
        {NEPALI_MONTHS.map((m) => {
          const disabled = isMonthBeforeBaseline(`${m} ${year}`, baselineMonth, baselineYear);
          return (
            <option key={m} value={m} disabled={disabled}>
              {m}
            </option>
          );
        })}
      </select>

      <select
        aria-label="Nepali Year"
        value={year}
        onChange={(e) => handleYearChange(Number(e.target.value))}
        disabled={isAllMode}
        className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:opacity-50 cursor-pointer"
      >
        {years.map((y) => (
          <option key={y} value={y}>
            {y} BS
          </option>
        ))}
      </select>

      <button
        type="button"
        onClick={handleStepNext}
        disabled={!canGoNext}
        aria-label="Next Nepali month"
        title={nextParsed?.valid ? `Next: ${nextParsed.normalized}` : "Next month"}
        className="h-9 w-8 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0"
      >
        <ChevronRight className="w-4 h-4" />
      </button>

      {adSpan && (
        <span
          title={`Gregorian (AD) dates for ${month} ${year} BS`}
          className="hidden sm:inline-flex items-center px-2.5 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-[11px] font-medium text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap"
        >
          {adSpan} AD
        </span>
      )}
    </div>
  );
}

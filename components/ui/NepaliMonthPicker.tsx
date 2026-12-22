"use client";

import {
  getCurrentNepaliDate,
  getNepaliYearRange,
  isMonthBeforeBaseline,
  NEPALI_MONTHS,
} from "@/lib/domain/nepali-date";

export function NepaliMonthPicker({
  month,
  year,
  onChange,
  baselineMonth,
  baselineYear,
  allowAll = false,
  className = "",
}: {
  month: string; // "" or "all" when allowAll
  year: number;
  onChange: (nextMonth: string, nextYear: number) => void;
  baselineMonth?: string;
  baselineYear?: number;
  allowAll?: boolean;
  className?: string;
}) {
  const current = getCurrentNepaliDate();
  const minYear = baselineYear && baselineYear > 2000 ? baselineYear : Math.max(2078, current.year - 3);
  const years = getNepaliYearRange(minYear, 1);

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
    <div className={`inline-flex items-center gap-2 ${className}`}>
      <select
        aria-label="Nepali Month"
        value={month}
        onChange={(e) => onChange(e.target.value, year)}
        className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/40 cursor-pointer"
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
        disabled={allowAll && (month === "all" || month === "")}
        className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:opacity-50 cursor-pointer"
      >
        {years.map((y) => (
          <option key={y} value={y}>
            {y} BS
          </option>
        ))}
      </select>
    </div>
  );
}

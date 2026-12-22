"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";
import {
  adToBs,
  getCurrentNepaliDate,
  getDaysInMonth,
  getNepaliYearRange,
  getStartDayOfMonth,
  NEPALI_MONTHS,
  NEPALI_WEEKDAYS,
  safeBsToAd,
  toNptDateParts,
} from "@/lib/domain/nepali-date";

interface NepaliDatePickerProps {
  value: Date | string | null;
  onChange: (adDate: Date) => void;
  label?: string;
  placeholder?: string;
  minDate?: Date;
  maxDate?: Date;
  disableFuture?: boolean;
  startYear?: number;
  className?: string;
}

export default function NepaliDatePicker({
  value,
  onChange,
  label,
  placeholder = "Select Nepali Date",
  minDate,
  maxDate,
  disableFuture = false,
  startYear = 2075,
  className = "",
}: NepaliDatePickerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const todayBs = useMemo(() => getCurrentNepaliDate(), []);
  const selectedBs = useMemo(() => (value ? adToBs(value) : null), [value]);

  const [viewYear, setViewYear] = useState<number>(
    selectedBs?.year && selectedBs.year >= 2000 ? selectedBs.year : todayBs.year || 2083
  );
  const [viewMonth, setViewMonth] = useState<number>(
    selectedBs?.month && selectedBs.month >= 1 ? selectedBs.month : todayBs.month || 1
  );

  useEffect(() => {
    if (selectedBs?.year && selectedBs.year >= 2000) {
      setViewYear(selectedBs.year);
      setViewMonth(selectedBs.month);
    }
  }, [selectedBs?.year, selectedBs?.month]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const years = useMemo(() => getNepaliYearRange(startYear, 2), [startYear]);
  const startDay = useMemo(() => getStartDayOfMonth(viewYear, viewMonth), [viewYear, viewMonth]);
  const daysInMonth = useMemo(() => getDaysInMonth(viewYear, viewMonth), [viewYear, viewMonth]);

  const isDayDisabled = (day: number) => {
    const ad = safeBsToAd(viewYear, viewMonth, day);
    if (!ad) return true;
    const dayEndMs = ad.getTime() + 24 * 60 * 60 * 1000 - 1;
    if (minDate && dayEndMs < minDate.getTime()) return true;
    if (maxDate && ad.getTime() > maxDate.getTime()) return true;
    if (disableFuture && ad.getTime() > Date.now()) return true;
    return false;
  };

  const handleSelectDay = (day: number) => {
    const ad = safeBsToAd(viewYear, viewMonth, day);
    if (!ad) return;
    onChange(ad);
    setOpen(false);
  };

  const goPrevMonth = () => {
    if (viewMonth === 1) {
      if (viewYear > 2000) {
        setViewMonth(12);
        setViewYear((y) => y - 1);
      }
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 12) {
      if (viewYear < 2090) {
        setViewMonth(1);
        setViewYear((y) => y + 1);
      }
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const displayText =
    selectedBs && selectedBs.year > 0
      ? `${selectedBs.monthName} ${selectedBs.day}, ${selectedBs.year}`
      : placeholder;

  const selectedAdLabel = useMemo(() => {
    if (!value) return "";
    const parts = toNptDateParts(value);
    if (!parts) return "";
    return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")} AD`;
  }, [value]);

  const handleSelectToday = () => {
    const ad = safeBsToAd(todayBs.year, todayBs.month, todayBs.day);
    if (!ad) return;
    setViewYear(todayBs.year);
    setViewMonth(todayBs.month);
    onChange(ad);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {label && (
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
          {label}
        </label>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm font-medium hover:border-emerald-500 transition-colors cursor-pointer"
      >
        <span className={selectedBs?.year ? "" : "text-slate-400"}>{displayText}</span>
        <CalendarIcon className="w-4 h-4 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute z-50 mt-2 w-72 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-3.5">
          <div className="flex items-center justify-between gap-1 mb-3">
            <button
              type="button"
              onClick={goPrevMonth}
              aria-label="Previous month"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5">
              <select
                aria-label="Select month"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white rounded-lg px-2 py-1 focus:outline-none cursor-pointer"
              >
                {NEPALI_MONTHS.map((m, idx) => (
                  <option key={m} value={idx + 1}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                aria-label="Select year"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white rounded-lg px-2 py-1 focus:outline-none cursor-pointer"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={goNextMonth}
              aria-label="Next month"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 mb-1">
            {NEPALI_WEEKDAYS.map((wd, idx) => (
              <div
                key={wd}
                className={`text-center text-[11px] font-semibold py-1 ${
                  idx === 6 ? "text-rose-500 dark:text-rose-400" : "text-slate-400"
                }`}
              >
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: startDay }).map((_, idx) => (
              <div key={`empty-${idx}`} />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const disabled = isDayDisabled(day);
              const isSelected =
                selectedBs?.year === viewYear &&
                selectedBs?.month === viewMonth &&
                selectedBs?.day === day;
              const isToday =
                todayBs.year === viewYear && todayBs.month === viewMonth && todayBs.day === day;
              const isSaturday = (startDay + idx) % 7 === 6;

              return (
                <button
                  key={day}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleSelectDay(day)}
                  className={`h-8 rounded-lg text-xs font-medium transition-colors tabular-nums ${
                    isSelected
                      ? "bg-emerald-600 text-white font-bold"
                      : isToday
                        ? "border border-emerald-500 text-emerald-700 dark:text-emerald-300 font-semibold"
                        : isSaturday
                          ? "text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                          : "text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  } ${disabled ? "opacity-30 cursor-not-allowed" : "cursor-pointer"}`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px]">
            <span className="text-slate-500 dark:text-slate-400 tabular-nums">
              {selectedAdLabel || `${daysInMonth} days in ${NEPALI_MONTHS[viewMonth - 1]}`}
            </span>
            <button
              type="button"
              onClick={handleSelectToday}
              className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Today
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

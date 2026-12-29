"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";
import {
  AD_MONTHS,
  AD_MONTHS_SHORT,
  adPartsToNptDate,
  adToBs,
  formatAdDate,
  getAdMonthBsSpan,
  getCurrentNepaliDate,
  getDaysInMonth,
  getNepaliMonthAdSpan,
  getNepaliYearRange,
  getStartDayOfMonth,
  NEPALI_MONTHS,
  NEPALI_WEEKDAYS,
  safeBsToAd,
  toNptDateParts,
} from "@/lib/domain/nepali-date";
import { adPartsToBs, bsPartsToAd } from "@/lib/domain/nepali-calendar-data";

interface NepaliDatePickerProps {
  value: Date | string | null;
  onChange: (adDate: Date) => void;
  label?: string;
  placeholder?: string;
  minDate?: Date;
  maxDate?: Date;
  disableFuture?: boolean;
  startYear?: number;
  defaultCalendar?: "BS" | "AD";
  className?: string;
}

/**
 * Dual-Calendar Financial Date Picker (Bikram Sambat ⇄ Gregorian AD).
 * - Switch effortlessly between Nepali (BS) and English (AD) calendar grids.
 * - Every cell displays BOTH BS and AD day numbers simultaneously.
 * - Includes direct YYYY-MM-DD English date entry for fast bank-statement reconciliation.
 * - Strictly anchored to Nepal Time (UTC+05:45) using Official Nepal Panchanga tables.
 */
export default function NepaliDatePicker({
  value,
  onChange,
  label,
  placeholder = "Select Date (BS / AD)",
  minDate,
  maxDate,
  disableFuture = false,
  startYear = 2075,
  defaultCalendar = "BS",
  className = "",
}: NepaliDatePickerProps) {
  const [open, setOpen] = useState(false);
  const [calendarMode, setCalendarMode] = useState<"BS" | "AD">(defaultCalendar);
  const containerRef = useRef<HTMLDivElement>(null);

  const todayBs = useMemo(() => getCurrentNepaliDate(), []);
  const todayAd = useMemo(
    () => toNptDateParts(new Date()) || { year: 2026, month: 1, day: 1 },
    []
  );
  const selectedBs = useMemo(() => (value ? adToBs(value) : null), [value]);
  const selectedAd = useMemo(() => (value ? toNptDateParts(value) : null), [value]);

  const [bsViewYear, setBsViewYear] = useState<number>(
    selectedBs?.year && selectedBs.year >= 2000 ? selectedBs.year : todayBs.year || 2083
  );
  const [bsViewMonth, setBsViewMonth] = useState<number>(
    selectedBs?.month && selectedBs.month >= 1 ? selectedBs.month : todayBs.month || 1
  );

  const [adViewYear, setAdViewYear] = useState<number>(
    selectedAd?.year || todayAd.year
  );
  const [adViewMonth, setAdViewMonth] = useState<number>(
    selectedAd?.month || todayAd.month
  );

  useEffect(() => {
    if (selectedBs?.year && selectedBs.year >= 2000) {
      setBsViewYear(selectedBs.year);
      setBsViewMonth(selectedBs.month);
    }
    if (selectedAd?.year) {
      setAdViewYear(selectedAd.year);
      setAdViewMonth(selectedAd.month);
    }
  }, [selectedBs?.year, selectedBs?.month, selectedAd?.year, selectedAd?.month]);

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

  const bsYears = useMemo(() => getNepaliYearRange(startYear, 2), [startYear]);
  const adYears = useMemo(() => {
    const minAd = Math.max(1944, startYear - 57);
    const maxAd = Math.min(2033, todayAd.year + 2);
    const list: number[] = [];
    for (let y = minAd; y <= maxAd; y++) list.push(y);
    return list;
  }, [startYear, todayAd.year]);

  const bsStartDay = useMemo(
    () => getStartDayOfMonth(bsViewYear, bsViewMonth),
    [bsViewYear, bsViewMonth]
  );
  const bsDaysInMonth = useMemo(
    () => getDaysInMonth(bsViewYear, bsViewMonth),
    [bsViewYear, bsViewMonth]
  );
  const bsMonthAdSpan = useMemo(
    () => getNepaliMonthAdSpan(bsViewYear, bsViewMonth, true),
    [bsViewYear, bsViewMonth]
  );

  const adStartDay = useMemo(
    () => new Date(Date.UTC(adViewYear, adViewMonth - 1, 1)).getUTCDay(),
    [adViewYear, adViewMonth]
  );
  const adDaysInMonth = useMemo(
    () => new Date(Date.UTC(adViewYear, adViewMonth, 0)).getUTCDate(),
    [adViewYear, adViewMonth]
  );
  const adMonthBsSpan = useMemo(
    () => getAdMonthBsSpan(adViewYear, adViewMonth),
    [adViewYear, adViewMonth]
  );

  const isAdDateDisabled = (ad: Date | null) => {
    if (!ad) return true;
    const dayEndMs = ad.getTime() + 24 * 60 * 60 * 1000 - 1;
    if (minDate && dayEndMs < minDate.getTime()) return true;
    if (maxDate && ad.getTime() > maxDate.getTime()) return true;
    if (disableFuture && ad.getTime() > Date.now()) return true;
    return false;
  };

  const handleSelectBsDay = (day: number) => {
    const ad = safeBsToAd(bsViewYear, bsViewMonth, day);
    if (!ad || isAdDateDisabled(ad)) return;
    onChange(ad);
    setOpen(false);
  };

  const handleSelectAdDay = (day: number) => {
    const ad = adPartsToNptDate(adViewYear, adViewMonth, day);
    if (isAdDateDisabled(ad)) return;
    onChange(ad);
    setOpen(false);
  };

  const handleDirectAdInput = (iso: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!match) return;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (y < 1944 || y > 2033) return;
    const ad = adPartsToNptDate(y, m, d);
    if (isAdDateDisabled(ad)) return;
    setAdViewYear(y);
    setAdViewMonth(m);
    const bs = adToBs(ad);
    if (bs.year) {
      setBsViewYear(bs.year);
      setBsViewMonth(bs.month);
    }
    onChange(ad);
  };

  const switchMode = (nextMode: "BS" | "AD") => {
    if (nextMode === calendarMode) return;
    if (nextMode === "AD") {
      try {
        const midAd = bsPartsToAd(bsViewYear, bsViewMonth, Math.min(15, bsDaysInMonth));
        setAdViewYear(midAd.year);
        setAdViewMonth(midAd.month);
      } catch {
        // keep current AD view
      }
    } else {
      const midBs = adPartsToBs(adViewYear, adViewMonth, 15);
      if (midBs) {
        setBsViewYear(midBs.year);
        setBsViewMonth(midBs.month);
      }
    }
    setCalendarMode(nextMode);
  };

  const goPrevMonth = () => {
    if (calendarMode === "BS") {
      if (bsViewMonth === 1) {
        if (bsViewYear > 2000) {
          setBsViewMonth(12);
          setBsViewYear((y) => y - 1);
        }
      } else {
        setBsViewMonth((m) => m - 1);
      }
    } else {
      if (adViewMonth === 1) {
        if (adViewYear > 1944) {
          setAdViewMonth(12);
          setAdViewYear((y) => y - 1);
        }
      } else {
        setAdViewMonth((m) => m - 1);
      }
    }
  };

  const goNextMonth = () => {
    if (calendarMode === "BS") {
      if (bsViewMonth === 12) {
        if (bsViewYear < 2090) {
          setBsViewMonth(1);
          setBsViewYear((y) => y + 1);
        }
      } else {
        setBsViewMonth((m) => m + 1);
      }
    } else {
      if (adViewMonth === 12) {
        if (adViewYear < 2033) {
          setAdViewMonth(1);
          setAdViewYear((y) => y + 1);
        }
      } else {
        setAdViewMonth((m) => m + 1);
      }
    }
  };

  const handleSelectToday = () => {
    const ad = safeBsToAd(todayBs.year, todayBs.month, todayBs.day);
    if (!ad) return;
    setBsViewYear(todayBs.year);
    setBsViewMonth(todayBs.month);
    setAdViewYear(todayAd.year);
    setAdViewMonth(todayAd.month);
    onChange(ad);
    setOpen(false);
  };

  const bsDisplay =
    selectedBs && selectedBs.year > 0
      ? `${selectedBs.monthName} ${selectedBs.day}, ${selectedBs.year}`
      : "";
  const adShortDisplay = value ? formatAdDate(value, "short") : "";
  const adIsoDisplay = value ? formatAdDate(value, "iso") : "";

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
        className="w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm font-medium hover:border-emerald-500 transition-colors cursor-pointer text-left"
      >
        <div className="min-w-0">
          {bsDisplay ? (
            <>
              <span className="block text-sm font-semibold leading-tight truncate">
                {bsDisplay} <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">BS</span>
              </span>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-tight tabular-nums truncate">
                {adShortDisplay} AD
              </span>
            </>
          ) : (
            <span className="text-slate-400">{placeholder}</span>
          )}
        </div>
        <CalendarIcon className="w-4 h-4 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute z-50 mt-2 w-[312px] max-w-[92vw] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-3.5">
          {/* Dual Calendar Mode Switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 mb-3">
            <button
              type="button"
              onClick={() => switchMode("BS")}
              className={`py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                calendarMode === "BS"
                  ? "bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              Nepali (BS)
            </button>
            <button
              type="button"
              onClick={() => switchMode("AD")}
              className={`py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                calendarMode === "AD"
                  ? "bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              English (AD)
            </button>
          </div>

          {/* Direct English Bank-Statement Date Input in AD Mode */}
          {calendarMode === "AD" && (
            <div className="mb-2.5 flex items-center gap-2">
              <label className="text-[11px] font-semibold text-slate-500 shrink-0">
                Jump AD:
              </label>
              <input
                type="date"
                value={adIsoDisplay !== "—" ? adIsoDisplay : ""}
                onChange={(e) => handleDirectAdInput(e.target.value)}
                className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>
          )}

          {/* Month / Year Navigation */}
          <div className="flex items-center justify-between gap-1 mb-1">
            <button
              type="button"
              onClick={goPrevMonth}
              aria-label="Previous month"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {calendarMode === "BS" ? (
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Select Nepali month"
                  value={bsViewMonth}
                  onChange={(e) => setBsViewMonth(Number(e.target.value))}
                  className="text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white rounded-lg px-2 py-1 focus:outline-none cursor-pointer"
                >
                  {NEPALI_MONTHS.map((m, idx) => (
                    <option key={m} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Select Nepali year"
                  value={bsViewYear}
                  onChange={(e) => setBsViewYear(Number(e.target.value))}
                  className="text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white rounded-lg px-2 py-1 focus:outline-none cursor-pointer"
                >
                  {bsYears.map((y) => (
                    <option key={y} value={y}>
                      {y} BS
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Select English month"
                  value={adViewMonth}
                  onChange={(e) => setAdViewMonth(Number(e.target.value))}
                  className="text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white rounded-lg px-2 py-1 focus:outline-none cursor-pointer"
                >
                  {AD_MONTHS.map((m, idx) => (
                    <option key={m} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Select English year"
                  value={adViewYear}
                  onChange={(e) => setAdViewYear(Number(e.target.value))}
                  className="text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white rounded-lg px-2 py-1 focus:outline-none cursor-pointer"
                >
                  {adYears.map((y) => (
                    <option key={y} value={y}>
                      {y} AD
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={goNextMonth}
              aria-label="Next month"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Dual Calendar Equivalent Sub-header */}
          <p className="text-center text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-2">
            {calendarMode === "BS" ? bsMonthAdSpan : adMonthBsSpan}
          </p>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 mb-1">
            {NEPALI_WEEKDAYS.map((wd, idx) => (
              <div
                key={wd}
                className={`text-center text-[10px] font-semibold py-0.5 ${
                  idx === 6 ? "text-rose-500 dark:text-rose-400" : "text-slate-400"
                }`}
              >
                {wd}
              </div>
            ))}
          </div>

          {/* Dual Day Grid */}
          {calendarMode === "BS" ? (
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: bsStartDay }).map((_, idx) => (
                <div key={`bs-empty-${idx}`} />
              ))}
              {Array.from({ length: bsDaysInMonth }).map((_, idx) => {
                const day = idx + 1;
                const ad = safeBsToAd(bsViewYear, bsViewMonth, day);
                const disabled = isAdDateDisabled(ad);
                let adSub = "";
                try {
                  const adP = bsPartsToAd(bsViewYear, bsViewMonth, day);
                  adSub =
                    adP.day === 1 || day === 1
                      ? `${adP.day} ${AD_MONTHS_SHORT[adP.month - 1]}`
                      : String(adP.day);
                } catch {
                  adSub = "";
                }

                const isSelected =
                  selectedBs?.year === bsViewYear &&
                  selectedBs?.month === bsViewMonth &&
                  selectedBs?.day === day;
                const isToday =
                  todayBs.year === bsViewYear &&
                  todayBs.month === bsViewMonth &&
                  todayBs.day === day;
                const isSaturday = (bsStartDay + idx) % 7 === 6;

                return (
                  <button
                    key={day}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleSelectBsDay(day)}
                    className={`h-10 rounded-lg flex flex-col items-center justify-center leading-none transition-colors tabular-nums ${
                      isSelected
                        ? "bg-emerald-600 text-white font-bold shadow-xs"
                        : isToday
                          ? "border border-emerald-500 text-emerald-700 dark:text-emerald-300 font-semibold"
                          : isSaturday
                            ? "text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                            : "text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    } ${disabled ? "opacity-30 cursor-not-allowed" : "cursor-pointer"}`}
                  >
                    <span className="text-xs font-semibold">{day}</span>
                    {adSub && (
                      <span
                        className={`text-[8px] mt-0.5 leading-none ${
                          isSelected
                            ? "text-emerald-100"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                      >
                        {adSub}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: adStartDay }).map((_, idx) => (
                <div key={`ad-empty-${idx}`} />
              ))}
              {Array.from({ length: adDaysInMonth }).map((_, idx) => {
                const day = idx + 1;
                const ad = adPartsToNptDate(adViewYear, adViewMonth, day);
                const disabled = isAdDateDisabled(ad);
                const bsP = adPartsToBs(adViewYear, adViewMonth, day);
                const bsSub = bsP
                  ? bsP.day === 1 || day === 1
                    ? `${bsP.day} ${NEPALI_MONTHS[bsP.month - 1].slice(0, 3)}`
                    : String(bsP.day)
                  : "";

                const isSelected =
                  selectedAd?.year === adViewYear &&
                  selectedAd?.month === adViewMonth &&
                  selectedAd?.day === day;
                const isToday =
                  todayAd.year === adViewYear &&
                  todayAd.month === adViewMonth &&
                  todayAd.day === day;
                const isSaturday = (adStartDay + idx) % 7 === 6;

                return (
                  <button
                    key={day}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleSelectAdDay(day)}
                    className={`h-10 rounded-lg flex flex-col items-center justify-center leading-none transition-colors tabular-nums ${
                      isSelected
                        ? "bg-emerald-600 text-white font-bold shadow-xs"
                        : isToday
                          ? "border border-emerald-500 text-emerald-700 dark:text-emerald-300 font-semibold"
                          : isSaturday
                            ? "text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                            : "text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    } ${disabled ? "opacity-30 cursor-not-allowed" : "cursor-pointer"}`}
                  >
                    <span className="text-xs font-semibold">{day}</span>
                    {bsSub && (
                      <span
                        className={`text-[8px] mt-0.5 leading-none ${
                          isSelected
                            ? "text-emerald-100"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                      >
                        {bsSub}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Dual Footer */}
          <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {bsDisplay ? `${bsDisplay} • ${adIsoDisplay}` : "BS ⇄ AD Dual Calendar"}
            </span>
            <button
              type="button"
              onClick={handleSelectToday}
              className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline shrink-0 cursor-pointer"
            >
              Today
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

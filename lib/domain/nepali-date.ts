import {
  adPartsToBs,
  bsPartsToAd,
  getBsDaysInMonth,
  BS_START_YEAR,
  BS_END_YEAR,
} from "./nepali-calendar-data";

export const NPT_OFFSET_MINUTES = 5 * 60 + 45; // UTC+05:45
export const NPT_OFFSET_MS = NPT_OFFSET_MINUTES * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const NEPALI_MONTHS = [
  "Baisakh",
  "Jestha",
  "Ashadh",
  "Shrawan",
  "Bhadra",
  "Ashwin",
  "Kartik",
  "Mangsir",
  "Poush",
  "Magh",
  "Falgun",
  "Chaitra",
] as const;

export type NepaliMonthName = (typeof NEPALI_MONTHS)[number];

export const NEPALI_MONTHS_NE = [
  "बैशाख",
  "जेठ",
  "असार",
  "साउन",
  "भदौ",
  "असोज",
  "कार्तिक",
  "मंसिर",
  "पुष",
  "माघ",
  "फागुन",
  "चैत",
] as const;

export const NEPALI_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export const AD_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export const AD_MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const MONTH_ALIASES: Record<string, NepaliMonthName> = {
  baisakh: "Baisakh",
  baishakh: "Baisakh",
  baishak: "Baisakh",
  jestha: "Jestha",
  jeth: "Jestha",
  ashadh: "Ashadh",
  ashad: "Ashadh",
  asar: "Ashadh",
  ashar: "Ashadh",
  shrawan: "Shrawan",
  shravan: "Shrawan",
  saun: "Shrawan",
  sawan: "Shrawan",
  bhadra: "Bhadra",
  bhadau: "Bhadra",
  ashwin: "Ashwin",
  asoj: "Ashwin",
  kartik: "Kartik",
  mangsir: "Mangsir",
  mangshir: "Mangsir",
  poush: "Poush",
  paush: "Poush",
  push: "Poush",
  magh: "Magh",
  falgun: "Falgun",
  phalgun: "Falgun",
  chaitra: "Chaitra",
  chait: "Chaitra",
};

export interface BsDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-32
  monthName: string;
}

export interface ParsedNepaliMonth {
  month: number; // 1-12 (0 if invalid)
  year: number; // 0 if invalid
  monthName: string;
  normalized: string;
  valid: boolean;
}

/**
 * Extracts Gregorian calendar Y/M/D strictly in Nepal Time (UTC+05:45),
 * independent of server (UTC) or browser timezone.
 */
export function toNptDateParts(date: Date | string): { year: number; month: number; day: number } | null {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  const npt = new Date(d.getTime() + NPT_OFFSET_MS);
  return {
    year: npt.getUTCFullYear(),
    month: npt.getUTCMonth() + 1,
    day: npt.getUTCDate(),
  };
}

/**
 * Converts a Gregorian Date to Bikram Sambat using Nepal Time (UTC+05:45)
 * and our Official Nepal Panchanga verified lookup table.
 */
export function adToBs(date: Date | string): BsDate {
  const parts = toNptDateParts(date);
  if (!parts) {
    return { year: 0, month: 1, day: 1, monthName: "" };
  }
  const converted = adPartsToBs(parts.year, parts.month, parts.day);
  if (!converted) {
    return { year: 0, month: 1, day: 1, monthName: "" };
  }
  return {
    year: converted.year,
    month: converted.month,
    day: converted.day,
    monthName: NEPALI_MONTHS[converted.month - 1] || "",
  };
}

/**
 * Converts Bikram Sambat Y/M/D to the exact UTC Date representing 00:00:00.000 NPT.
 */
export function bsToAd(year: number, month: number, day: number): Date {
  const converted = bsPartsToAd(year, month, day);
  const utcMidnight = Date.UTC(converted.year, converted.month - 1, converted.day, 0, 0, 0, 0);
  return new Date(utcMidnight - NPT_OFFSET_MS);
}

export function safeBsToAd(year: number, month: number, day: number): Date | null {
  try {
    return bsToAd(year, month, day);
  } catch {
    return null;
  }
}

export function getCurrentNepaliDate(now: Date = new Date()): BsDate {
  return adToBs(now);
}

export function getCurrentNepaliMonthStr(now: Date = new Date()): string {
  const bs = adToBs(now);
  return bs.monthName && bs.year ? `${bs.monthName} ${bs.year}` : "";
}

export function getStartDayOfMonth(year: number, month: number): number {
  try {
    return bsPartsToAd(year, month, 1).dayOfWeek;
  } catch {
    return 0;
  }
}

export function getDaysInMonth(year: number, month: number): number {
  return getBsDaysInMonth(year, month);
}

export function parseNepaliMonth(monthStr: string | null | undefined): ParsedNepaliMonth {
  if (!monthStr || typeof monthStr !== "string") {
    return { month: 0, year: 0, monthName: "", normalized: "", valid: false };
  }
  const tokens = monthStr.trim().split(/\s+/);
  if (tokens.length < 2) {
    return { month: 0, year: 0, monthName: "", normalized: "", valid: false };
  }
  const canonicalName = MONTH_ALIASES[tokens[0].toLowerCase()];
  const year = Number.parseInt(tokens[1], 10);
  if (!canonicalName || !Number.isInteger(year) || year < BS_START_YEAR || year > BS_END_YEAR) {
    return { month: 0, year: 0, monthName: "", normalized: "", valid: false };
  }
  const monthIndex = NEPALI_MONTHS.indexOf(canonicalName);
  return {
    month: monthIndex + 1,
    year,
    monthName: canonicalName,
    normalized: `${canonicalName} ${year}`,
    valid: true,
  };
}

export function getPreviousNepaliMonth(monthStr: string): string {
  const parsed = parseNepaliMonth(monthStr);
  if (!parsed.valid) return "";
  let prevMonth = parsed.month - 1;
  let prevYear = parsed.year;
  if (prevMonth === 0) {
    prevMonth = 12;
    prevYear -= 1;
  }
  return `${NEPALI_MONTHS[prevMonth - 1]} ${prevYear}`;
}

export function getNextNepaliMonth(monthStr: string): string {
  const parsed = parseNepaliMonth(monthStr);
  if (!parsed.valid) return "";
  let nextMonth = parsed.month + 1;
  let nextYear = parsed.year;
  if (nextMonth > 12) {
    nextMonth = 1;
    nextYear += 1;
  }
  return `${NEPALI_MONTHS[nextMonth - 1]} ${nextYear}`;
}

/**
 * Generates an ascending range of Nepali years from startYear through (currentYear + endOffset).
 */
export function getNepaliYearRange(startYear: number, endOffset: number = 3): number[] {
  const current = getCurrentNepaliDate();
  const safeStart = Math.max(
    BS_START_YEAR,
    Math.min(startYear || current.year - 2, current.year + endOffset)
  );
  const endYear = Math.min(BS_END_YEAR, (current.year || 2083) + endOffset);

  const years: number[] = [];
  for (let y = safeStart; y <= endYear; y++) {
    years.push(y);
  }
  return years;
}

export function compareNepaliMonths(m1: string, m2: string): number {
  const p1 = parseNepaliMonth(m1);
  const p2 = parseNepaliMonth(m2);
  if (!p1.valid && !p2.valid) return 0;
  if (!p1.valid) return -1;
  if (!p2.valid) return 1;
  if (p1.year !== p2.year) return p1.year - p2.year;
  return p1.month - p2.month;
}

export function getNepaliMonthRange(
  startMonthStr: string,
  endMonthStr: string,
  maxMonths = 240
): string[] {
  const pStart = parseNepaliMonth(startMonthStr);
  const pEnd = parseNepaliMonth(endMonthStr);
  if (!pStart.valid || !pEnd.valid) return [];

  const months: string[] = [];
  let current = pStart.normalized;
  let count = 0;
  while (compareNepaliMonths(current, pEnd.normalized) <= 0 && count < maxMonths) {
    months.push(current);
    current = getNextNepaliMonth(current);
    count++;
  }
  return months;
}

export function getNepaliMonthStartAd(year: number, month: number): Date {
  return bsToAd(year, month, 1);
}

export function getNepaliMonthEndAd(year: number, month: number): Date {
  let nextM = month + 1;
  let nextY = year;
  if (nextM > 12) {
    nextM = 1;
    nextY += 1;
  }
  const nextMonthStart = getNepaliMonthStartAd(nextY, nextM);
  return new Date(nextMonthStart.getTime() - 1);
}

/**
 * Exact calendar days between two dates evaluated in Nepal Time (UTC+05:45).
 */
export function getNepaliCalendarDays(d1: Date | string, d2: Date | string): number {
  const p1 = toNptDateParts(d1);
  const p2 = toNptDateParts(d2);
  if (!p1 || !p2) return 0;
  const startUtc = Date.UTC(p1.year, p1.month - 1, p1.day);
  const endUtc = Date.UTC(p2.year, p2.month - 1, p2.day);
  return Math.round((endUtc - startUtc) / MS_PER_DAY);
}

export function formatAdDate(
  date: Date | string | null | undefined,
  style: "short" | "iso" = "short"
): string {
  if (!date) return "—";
  const parts = toNptDateParts(date);
  if (!parts) return "—";
  if (style === "iso") {
    return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
  }
  return `${AD_MONTHS_SHORT[parts.month - 1]} ${parts.day}, ${parts.year}`;
}

export function formatBsOnlyDate(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const bs = adToBs(date);
  if (!bs.year || !bs.monthName) return "—";
  return `${bs.monthName} ${bs.day}, ${bs.year}`;
}

/**
 * Dual-calendar display (BS + AD) strictly evaluated in Nepal Time (UTC+05:45), e.g.:
 *   "Poush 14, 2083 (Dec 29, 2026)"
 * Pass `{ includeAd: false }` when only BS output is desired.
 */
export function formatNepaliDate(
  date: Date | string | null | undefined,
  options: { includeAd?: boolean } = {}
): string {
  if (!date) return "—";
  const bs = adToBs(date);
  if (!bs.year || !bs.monthName) return "—";
  const bsStr = `${bs.monthName} ${bs.day}, ${bs.year}`;
  if (options.includeAd === false) return bsStr;
  const adStr = formatAdDate(date, "short");
  return adStr !== "—" ? `${bsStr} (${adStr})` : bsStr;
}

/**
 * Returns the exact Gregorian (AD) date range covered by a Bikram Sambat month.
 * Example: getNepaliMonthAdSpan(2083, 9) -> "Dec 16, 2026 – Jan 14, 2027"
 */
export function getNepaliMonthAdSpan(year: number, month: number, compact = false): string {
  const days = getBsDaysInMonth(year, month);
  try {
    const s = bsPartsToAd(year, month, 1);
    const e = bsPartsToAd(year, month, days);
    if (compact) {
      if (s.year === e.year) {
        return `${AD_MONTHS_SHORT[s.month - 1]} ${s.day}–${AD_MONTHS_SHORT[e.month - 1]} ${e.day}, ${e.year}`;
      }
      return `${AD_MONTHS_SHORT[s.month - 1]} ${s.day}, ${s.year}–${AD_MONTHS_SHORT[e.month - 1]} ${e.day}, ${e.year}`;
    }
    return `${AD_MONTHS_SHORT[s.month - 1]} ${s.day}, ${s.year} – ${AD_MONTHS_SHORT[e.month - 1]} ${e.day}, ${e.year}`;
  } catch {
    return "";
  }
}

/**
 * Converts a Gregorian calendar (year, month 1-12, day) to 00:00:00.000 NPT UTC Date.
 */
export function adPartsToNptDate(year: number, month: number, day: number): Date {
  const utcMidnight = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  return new Date(utcMidnight - NPT_OFFSET_MS);
}

/**
 * Returns the BS month(s) spanned by a given Gregorian (AD) month.
 */
export function getAdMonthBsSpan(adYear: number, adMonth: number): string {
  const lastDay = new Date(Date.UTC(adYear, adMonth, 0)).getUTCDate();
  const s = adPartsToBs(adYear, adMonth, 1);
  const e = adPartsToBs(adYear, adMonth, lastDay);
  if (!s || !e) return "";
  const sName = NEPALI_MONTHS[s.month - 1];
  const eName = NEPALI_MONTHS[e.month - 1];
  if (s.year === e.year) {
    return s.month === e.month ? `${sName} ${s.year} BS` : `${sName} – ${eName} ${s.year} BS`;
  }
  return `${sName} ${s.year} – ${eName} ${e.year} BS`;
}

export function isMonthBeforeBaseline(
  monthStr: string,
  baselineMonth?: string | null,
  baselineYear?: number | null
): boolean {
  if (!baselineMonth || !baselineYear) return false;
  const baselineStr = `${baselineMonth} ${baselineYear}`;
  return compareNepaliMonths(monthStr, baselineStr) < 0;
}

export function getUnpaidNepaliMonths(
  baselineMonth: string | undefined,
  baselineYear: number | undefined,
  paidOrPendingMonthStrings: string[],
  currentMonthStr: string = getCurrentNepaliMonthStr(),
  memberJoinedMonth?: string | null,
  options?: { excludeBaselineMonth?: boolean }
): string[] {
  if (!baselineMonth || !baselineYear || !currentMonthStr) return [];
  const rawBaseline = `${baselineMonth} ${baselineYear}`;
  let startStr = options?.excludeBaselineMonth ? getNextNepaliMonth(rawBaseline) : rawBaseline;
  if (!startStr) return [];
  if (memberJoinedMonth) {
    const parsedJoined = parseNepaliMonth(memberJoinedMonth);
    if (parsedJoined.valid && compareNepaliMonths(parsedJoined.normalized, startStr) > 0) {
      startStr = parsedJoined.normalized;
    }
  }
  if (compareNepaliMonths(startStr, currentMonthStr) > 0) {
    return [];
  }
  const allMonths = getNepaliMonthRange(startStr, currentMonthStr);
  const paidSet = new Set(
    paidOrPendingMonthStrings
      .map((m) => parseNepaliMonth(m).normalized.toLowerCase())
      .filter(Boolean)
  );
  return allMonths.filter((m) => !paidSet.has(m.toLowerCase()));
}

/**
 * Returns true if the given Nepali BS date falls within the final `windowDays`
 * of that BS month (e.g. for a 30-day month with windowDays=5 -> days 26, 27, 28, 29, 30).
 */
export function isInLastDaysOfBsMonth(
  bs: { year: number; month: number; day: number },
  windowDays: number = 5
): { inWindow: boolean; daysLeftInMonth: number; totalDaysInMonth: number } {
  const totalDaysInMonth = getDaysInMonth(bs.year, bs.month) || 30;
  const daysLeftInMonth = Math.max(0, totalDaysInMonth - bs.day);
  const inWindow = bs.day > totalDaysInMonth - windowDays;
  return { inWindow, daysLeftInMonth, totalDaysInMonth };
}

export function calculateAgeYears(dob: Date | string, asOf: Date = new Date()): number {
  const birth = toNptDateParts(dob);
  const today = toNptDateParts(asOf);
  if (!birth || !today) return 0;
  let age = today.year - birth.year;
  if (today.month < birth.month || (today.month === birth.month && today.day < birth.day)) {
    age -= 1;
  }
  return Math.max(0, age);
}

export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

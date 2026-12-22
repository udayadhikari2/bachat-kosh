/**
 * Deterministic Bikram Sambat (BS) Calendar Lookup Table (2000 BS – 2090 BS).
 *
 * Anchor: 2000 Baisakh 1 = 1943-04-14 AD (Wednesday, 00:00:00 NPT).
 *
 * Years 2081, 2082, 2083 BS are explicitly verified against the official
 * Nepal Panchanga Nirnayak Samiti / Hamro Patro published calendars:
 *   - 2081 BS (366d): Baisakh 1 = 2024-04-13 AD
 *   - 2082 BS (365d): Baisakh 1 = 2025-04-14 AD; Ashwin=31, Kartik=30, Mangsir=29, Poush=30, Magh=29
 *   - 2083 BS (365d): Baisakh 1 = 2026-04-14 AD; Ashwin=31, Kartik=30, Mangsir=29, Poush=30, Magh=29
 *   - 2084 BS (365d): Baisakh 1 = 2027-04-14 AD
 */

export const BS_START_YEAR = 2000;
export const BS_END_YEAR = 2090;

// 2000 Baisakh 1 in UTC midnight (Gregorian 1943-04-14)
export const BS_EPOCH_AD_UTC_MS = Date.UTC(1943, 3, 14);
export const MS_PER_CALENDAR_DAY = 24 * 60 * 60 * 1000;

export const BS_MONTH_DAYS: Record<number, readonly number[]> = {
  2000: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2001: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2002: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2003: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2004: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2005: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2006: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2007: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2008: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2009: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2010: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2011: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2012: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2013: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2014: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2015: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2016: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2017: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2018: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2019: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2020: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2021: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2022: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2023: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2024: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2025: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2026: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2027: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2028: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2029: [31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30],
  2030: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2031: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2032: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2033: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2034: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2035: [30, 32, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2036: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2037: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2038: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2039: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2040: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2041: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2042: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2043: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2044: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2045: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2046: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2047: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2048: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2049: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2050: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2051: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2052: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2053: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2054: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2055: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2056: [31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30],
  2057: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2058: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2059: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2060: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2061: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2062: [30, 32, 31, 32, 31, 31, 29, 30, 29, 30, 29, 31],
  2063: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2064: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2065: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2066: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2067: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2068: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2069: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2070: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2071: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2072: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2073: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2074: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2075: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2076: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2077: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2078: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2079: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2080: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  // Official Nepal Panchanga Nirnayak Samiti verified tables (2081-2084 BS)
  2081: [31, 31, 32, 32, 31, 30, 30, 30, 29, 30, 30, 30], // 366d (2024-04-13 .. 2025-04-13)
  2082: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30], // 365d (2025-04-14 .. 2026-04-13) — Mangsir=29, Poush=30
  2083: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30], // 365d (2026-04-14 .. 2027-04-13) — Ashwin=31, Kartik=30, Mangsir=29, Poush=30
  2084: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30], // 365d (2027-04-14 ..)
  2085: [31, 32, 31, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2086: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2087: [31, 31, 32, 31, 31, 31, 30, 30, 29, 30, 30, 30],
  2088: [30, 31, 32, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2089: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2090: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
};

// Precompute cumulative day offset from 2000 Baisakh 1 for O(1) lookups
const YEAR_START_OFFSET: Record<number, number> = {};
let runningDays = 0;
for (let y = BS_START_YEAR; y <= BS_END_YEAR; y++) {
  YEAR_START_OFFSET[y] = runningDays;
  const months = BS_MONTH_DAYS[y];
  for (let m = 0; m < 12; m++) {
    runningDays += months[m];
  }
}
export const BS_TOTAL_SUPPORTED_DAYS = runningDays;

export function getBsDaysInMonth(year: number, month: number): number {
  const row = BS_MONTH_DAYS[year];
  if (!row || month < 1 || month > 12) return 30;
  return row[month - 1];
}

/**
 * Converts a BS (year, month, day) into whole days elapsed since 2000 Baisakh 1.
 */
export function bsToDayIndex(year: number, month: number, day: number): number {
  const row = BS_MONTH_DAYS[year];
  if (!row) {
    throw new RangeError(`BS year ${year} out of supported range (${BS_START_YEAR}-${BS_END_YEAR})`);
  }
  if (month < 1 || month > 12) {
    throw new RangeError(`BS month ${month} out of range (1-12)`);
  }
  const maxDay = row[month - 1];
  if (day < 1 || day > maxDay) {
    throw new RangeError(`BS day ${day} out of range for ${year}/${month} (1-${maxDay})`);
  }
  let offset = YEAR_START_OFFSET[year];
  for (let m = 0; m < month - 1; m++) {
    offset += row[m];
  }
  return offset + (day - 1);
}

/**
 * Converts a Gregorian calendar Y/M/D (already extracted in NPT) to BS Y/M/D.
 */
export function adPartsToBs(adYear: number, adMonth: number, adDay: number): {
  year: number;
  month: number;
  day: number;
} | null {
  const targetUtc = Date.UTC(adYear, adMonth - 1, adDay);
  const diffDays = Math.round((targetUtc - BS_EPOCH_AD_UTC_MS) / MS_PER_CALENDAR_DAY);
  if (diffDays < 0 || diffDays >= BS_TOTAL_SUPPORTED_DAYS) return null;

  // Binary search BS year
  let lo = BS_START_YEAR;
  let hi = BS_END_YEAR;
  let bsYear = BS_START_YEAR;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (YEAR_START_OFFSET[mid] <= diffDays) {
      bsYear = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  let rem = diffDays - YEAR_START_OFFSET[bsYear];
  const row = BS_MONTH_DAYS[bsYear];
  for (let m = 0; m < 12; m++) {
    if (rem < row[m]) {
      return { year: bsYear, month: m + 1, day: rem + 1 };
    }
    rem -= row[m];
  }
  return null;
}

/**
 * Converts a BS Y/M/D to Gregorian calendar Y/M/D and weekday (0=Sun..6=Sat).
 */
export function bsPartsToAd(bsYear: number, bsMonth: number, bsDay: number): {
  year: number;
  month: number;
  day: number;
  dayOfWeek: number;
} {
  const dayIndex = bsToDayIndex(bsYear, bsMonth, bsDay);
  const adDate = new Date(BS_EPOCH_AD_UTC_MS + dayIndex * MS_PER_CALENDAR_DAY);
  return {
    year: adDate.getUTCFullYear(),
    month: adDate.getUTCMonth() + 1,
    day: adDate.getUTCDate(),
    dayOfWeek: adDate.getUTCDay(),
  };
}

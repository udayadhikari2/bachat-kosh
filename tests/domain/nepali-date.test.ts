import { describe, it, expect } from "vitest";
import {
  adPartsToNptDate,
  adToBs,
  bsToAd,
  formatAdDate,
  formatBsOnlyDate,
  formatNepaliDate,
  getAdMonthBsSpan,
  getDaysInMonth,
  getNepaliMonthAdSpan,
  getNepaliMonthStartAd,
  getNepaliMonthEndAd,
  getNepaliCalendarDays,
  parseNepaliMonth,
  getPreviousNepaliMonth,
  getNextNepaliMonth,
  compareNepaliMonths,
  getNepaliMonthRange,
  calculateAgeYears,
  getUnpaidNepaliMonths,
  isInLastDaysOfBsMonth,
} from "@/lib/domain/nepali-date";

describe("nepali-date (strict NPT UTC+05:45 & Official Nepal Panchanga)", () => {
  it("matches official Nepal Panchanga Kartik / Mangsir / Poush dates for 2082 & 2083 BS (zero 1-day drift)", () => {
    // 2082 BS: Mangsir has 29 days (Nov 17 – Dec 15, 2025), Poush has 30 days (Dec 16, 2025 – Jan 14, 2026)
    expect(getDaysInMonth(2082, 7)).toBe(30); // Kartik 2082
    expect(getDaysInMonth(2082, 8)).toBe(29); // Mangsir 2082
    expect(getDaysInMonth(2082, 9)).toBe(30); // Poush 2082
    expect(adToBs("2025-11-17T06:00:00.000Z")).toEqual({
      year: 2082,
      month: 8,
      day: 1,
      monthName: "Mangsir",
    });
    expect(adToBs("2025-12-15T06:00:00.000Z")).toEqual({
      year: 2082,
      month: 8,
      day: 29,
      monthName: "Mangsir",
    });
    expect(adToBs("2025-12-16T06:00:00.000Z")).toEqual({
      year: 2082,
      month: 9,
      day: 1,
      monthName: "Poush",
    });

    // 2083 BS: Ashwin=31 (Oct 17, 2026), Kartik 1 = Oct 18, 2026, Kartik 30 = Nov 16, 2026,
    // Mangsir 1 = Nov 17, 2026, Mangsir 29 = Dec 15, 2026, Poush 1 = Dec 16, 2026
    expect(getDaysInMonth(2083, 6)).toBe(31); // Ashwin 2083
    expect(getDaysInMonth(2083, 7)).toBe(30); // Kartik 2083
    expect(getDaysInMonth(2083, 8)).toBe(29); // Mangsir 2083
    expect(getDaysInMonth(2083, 9)).toBe(30); // Poush 2083
    expect(adToBs("2026-10-17T06:00:00.000Z")).toEqual({
      year: 2083,
      month: 6,
      day: 31,
      monthName: "Ashwin",
    });
    expect(adToBs("2026-10-18T06:00:00.000Z")).toEqual({
      year: 2083,
      month: 7,
      day: 1,
      monthName: "Kartik",
    });
    expect(adToBs("2026-11-16T06:00:00.000Z")).toEqual({
      year: 2083,
      month: 7,
      day: 30,
      monthName: "Kartik",
    });
    expect(adToBs("2026-11-17T06:00:00.000Z")).toEqual({
      year: 2083,
      month: 8,
      day: 1,
      monthName: "Mangsir",
    });
    expect(adToBs("2026-12-15T06:00:00.000Z")).toEqual({
      year: 2083,
      month: 8,
      day: 29,
      monthName: "Mangsir",
    });
    expect(adToBs("2026-12-16T06:00:00.000Z")).toEqual({
      year: 2083,
      month: 9,
      day: 1,
      monthName: "Poush",
    });
  });

  it("round-trips every single day of 2082 and 2083 BS cleanly without drift", () => {
    for (const year of [2082, 2083]) {
      let totalDays = 0;
      for (let month = 1; month <= 12; month++) {
        const dim = getDaysInMonth(year, month);
        for (let day = 1; day <= dim; day++) {
          const ad = bsToAd(year, month, day);
          const rt = adToBs(ad);
          expect(rt.year).toBe(year);
          expect(rt.month).toBe(month);
          expect(rt.day).toBe(day);
          totalDays++;
        }
      }
      expect(totalDays).toBe(365);
    }
  });
  it("resolves NPT boundary correctly even when UTC is still previous day (00:30 NPT = 18:45 UTC prev day)", () => {
    // 2026-04-14 00:30 NPT = 2026-04-13T18:45:00.000Z = Baisakh 1, 2083
    const nptEarlyMorning = new Date("2026-04-13T18:45:00.000Z");
    const bs = adToBs(nptEarlyMorning);
    expect(bs.year).toBe(2083);
    expect(bs.month).toBe(1);
    expect(bs.day).toBe(1);
    expect(bs.monthName).toBe("Baisakh");
  });

  it("round-trips bsToAd -> adToBs cleanly in NPT", () => {
    const ad = bsToAd(2083, 1, 1);
    const bs = adToBs(ad);
    expect(bs).toEqual({ year: 2083, month: 1, day: 1, monthName: "Baisakh" });
  });

  it("produces contiguous non-overlapping month AD bounds", () => {
    const startBaisakh = getNepaliMonthStartAd(2083, 1);
    const endBaisakh = getNepaliMonthEndAd(2083, 1);
    const startJestha = getNepaliMonthStartAd(2083, 2);
    expect(endBaisakh.getTime()).toBe(startJestha.getTime() - 1);
    expect(getNepaliCalendarDays(startBaisakh, startJestha)).toBeGreaterThanOrEqual(29);
    expect(getNepaliCalendarDays(startBaisakh, startJestha)).toBeLessThanOrEqual(32);
  });

  it("normalizes Nepali month aliases and rejects malformed strings safely", () => {
    expect(parseNepaliMonth("Baishak 2083")).toMatchObject({
      valid: true,
      month: 1,
      year: 2083,
      normalized: "Baisakh 2083",
    });
    expect(parseNepaliMonth("InvalidMonth 2083").valid).toBe(false);
    expect(parseNepaliMonth("").valid).toBe(false);
    expect(getPreviousNepaliMonth("Baisakh 2083")).toBe("Chaitra 2082");
    expect(getNextNepaliMonth("Chaitra 2082")).toBe("Baisakh 2083");
    expect(compareNepaliMonths("Chaitra 2082", "Baisakh 2083")).toBeLessThan(0);
    expect(getNepaliMonthRange("Poush 2082", "Baisakh 2083")).toEqual([
      "Poush 2082",
      "Magh 2082",
      "Falgun 2082",
      "Chaitra 2082",
      "Baisakh 2083",
    ]);
  });

  it("computes unpaid months accurately and supports excluding baseline opening month + last-5-days window", () => {
    const unpaid = getUnpaidNepaliMonths(
      "Poush",
      2082,
      ["Poush 2082", "Falgun 2082"],
      "Chaitra 2082"
    );
    expect(unpaid).toEqual(["Magh 2082", "Chaitra 2082"]);

    // When Poush 2082 is the opening balance snapshot month, Magh 2082 is the first regular deposit month
    const unpaidExclBaseline = getUnpaidNepaliMonths(
      "Poush",
      2082,
      ["Magh 2082", "Falgun 2082"],
      "Chaitra 2082",
      undefined,
      { excludeBaselineMonth: true }
    );
    expect(unpaidExclBaseline).toEqual(["Chaitra 2082"]);

    // Poush 2083 has 30 days -> last 5 days are days 26..30 only
    expect(isInLastDaysOfBsMonth({ year: 2083, month: 9, day: 15 }, 5).inWindow).toBe(false);
    expect(isInLastDaysOfBsMonth({ year: 2083, month: 9, day: 25 }, 5).inWindow).toBe(false);
    expect(isInLastDaysOfBsMonth({ year: 2083, month: 9, day: 26 }, 5).inWindow).toBe(true);
    expect(isInLastDaysOfBsMonth({ year: 2083, month: 9, day: 30 }, 5)).toEqual({
      inWindow: true,
      daysLeftInMonth: 0,
      totalDaysInMonth: 30,
    });
  });

  it("calculates exact age accounting for month and day", () => {
    const asOf = new Date("2026-06-15T12:00:00Z");
    expect(calculateAgeYears(new Date("2010-06-14T00:00:00Z"), asOf)).toBe(16);
    expect(calculateAgeYears(new Date("2010-06-16T00:00:00Z"), asOf)).toBe(15);
  });

  it("formats dual BS + AD dates accurately in NPT and round-trips AD picker dates across 2081-2084 BS", () => {
    const dec29 = adPartsToNptDate(2026, 12, 29);
    expect(formatAdDate(dec29, "iso")).toBe("2026-12-29");
    expect(formatAdDate(dec29, "short")).toBe("Dec 29, 2026");
    expect(formatBsOnlyDate(dec29)).toBe("Poush 14, 2083");
    expect(formatNepaliDate(dec29)).toBe("Poush 14, 2083 (Dec 29, 2026)");
    expect(formatNepaliDate(dec29, { includeAd: false })).toBe("Poush 14, 2083");

    // Month spans align seamlessly between BS and AD
    expect(getNepaliMonthAdSpan(2083, 9)).toBe("Dec 16, 2026 – Jan 14, 2027");
    expect(getAdMonthBsSpan(2026, 12)).toBe("Mangsir – Poush 2083 BS");

    // Round-trip every single day of 2081 (366d) and 2084 (365d) BS as well
    for (const [year, expectedDays] of [
      [2081, 366],
      [2084, 365],
    ] as const) {
      let count = 0;
      for (let m = 1; m <= 12; m++) {
        const dim = getDaysInMonth(year, m);
        for (let d = 1; d <= dim; d++) {
          const ad = bsToAd(year, m, d);
          const bs = adToBs(ad);
          expect(bs.year).toBe(year);
          expect(bs.month).toBe(m);
          expect(bs.day).toBe(d);
          count++;
        }
      }
      expect(count).toBe(expectedDays);
    }
  });
});

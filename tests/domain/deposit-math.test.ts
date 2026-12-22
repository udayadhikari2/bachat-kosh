import { describe, it, expect } from "vitest";
import {
  calculateDepositBreakdown,
  getDepositAdvanceDelta,
  getDepositCashInflow,
} from "@/lib/domain/deposit-math";
import { getNepaliMonthStartAd, getNepaliMonthEndAd } from "@/lib/domain/nepali-date";

describe("deposit-math (flat 1x lateFee single source of truth)", () => {
  it("charges 0 late fee when paid on or before last day of target month", () => {
    const endOfMonth = getNepaliMonthEndAd(2083, 1);
    const res = calculateDepositBreakdown({
      depositType: "MONTHLY",
      targetMonth: "Baisakh 2083",
      depositDate: endOfMonth,
      monthlyDepositAmount: 1000,
      lateFee: 30,
      cashAmount: 1000,
    });
    expect(res.isLate).toBe(false);
    expect(res.fineApplied).toBe(0);
    expect(res.effectiveType).toBe("MONTHLY");
    expect(res.principalAmount).toBe(1000);
    expect(res.advancedPayment).toBe(0);
    expect(res.netCashInflow).toBe(1000);
  });

  it("charges flat 1x lateFee even when 3 months overdue", () => {
    const threeMonthsLater = getNepaliMonthStartAd(2083, 4); // Shrawan 2083
    const res = calculateDepositBreakdown({
      depositType: "MONTHLY",
      targetMonth: "Baisakh 2083",
      depositDate: threeMonthsLater,
      monthlyDepositAmount: 1000,
      lateFee: 30,
      cashAmount: 1200,
    });
    expect(res.isLate).toBe(true);
    expect(res.fineApplied).toBe(30); // Flat 1x, NOT 90
    expect(res.principalAmount).toBe(1000);
    expect(res.advancedPayment).toBe(170);
    expect(res.netCashInflow).toBe(1200);
  });

  it("converts shortfall monthly deposit into ADVANCE credit", () => {
    const res = calculateDepositBreakdown({
      depositType: "MONTHLY",
      targetMonth: "Baisakh 2083",
      depositDate: getNepaliMonthStartAd(2083, 1),
      monthlyDepositAmount: 1000,
      lateFee: 30,
      cashAmount: 500,
      creditUsed: 200,
      availableCredit: 200,
    });
    expect(res.effectiveType).toBe("ADVANCE");
    expect(res.principalAmount).toBe(0);
    expect(res.advancedPayment).toBe(500);
    expect(res.creditUsed).toBe(0);
    expect(res.shortfall).toBe(300);
  });

  it("converts duplicate monthly deposit for an already-paid month into ADVANCE credit (0 fine)", () => {
    const res = calculateDepositBreakdown({
      depositType: "MONTHLY",
      targetMonth: "Baisakh 2083",
      depositDate: getNepaliMonthStartAd(2083, 4), // even if late
      monthlyDepositAmount: 1000,
      lateFee: 30,
      cashAmount: 1000,
      creditUsed: 200,
      availableCredit: 200,
      alreadyPaidForMonth: true,
    });
    expect(res.effectiveType).toBe("ADVANCE");
    expect(res.convertedFromDuplicate).toBe(true);
    expect(res.principalAmount).toBe(0);
    expect(res.fineApplied).toBe(0);
    expect(res.creditUsed).toBe(0);
    expect(res.advancedPayment).toBe(1000);
    expect(res.netCashInflow).toBe(1000);
  });

  it("handles negative advancedPayment on peer transfer deductions when computing deltas", () => {
    expect(getDepositAdvanceDelta({ advancedPayment: -500, creditUsed: 0 })).toBe(-500);
    expect(getDepositAdvanceDelta({ advancedPayment: 200, creditUsed: 1000 })).toBe(-800);
    expect(
      getDepositCashInflow({ amount: 1000, advancedPayment: 0, fineApplied: 30, creditUsed: 1030 })
    ).toBe(0);
  });
});

import { describe, it, expect } from "vitest";
import {
  calculateLoanStats,
  allocateSettlementFunds,
  isLoanSettledComplete,
  resolveEffectiveRates,
} from "@/lib/domain/loan-math";
import { bsToAd } from "@/lib/domain/nepali-date";

describe("loan-math (verified-only, piecewise cumulative rates & backdated full settlement)", () => {
  it("ignores unverified member repayment requests when computing principal & interest", () => {
    const activatedAt = new Date("2026-01-01T06:00:00Z");
    const dueDate = new Date(activatedAt.getTime() + 180 * 86400 * 1000);
    const checkDate = new Date("2026-02-01T06:00:00Z"); // 31 days

    const stats = calculateLoanStats(
      {
        principalAmount: 100000,
        interestRate: 12,
        penaltyRate: 20,
        serviceChargeAmount: 500,
        status: "ACTIVE",
        activatedAt,
        dueDate,
        payments: [
          {
            date: new Date("2026-01-10T06:00:00Z"),
            amount: 50000,
            type: "PRINCIPAL",
            verified: false,
          },
        ],
      },
      checkDate
    );

    expect(stats.principalOutstanding).toBe(100000);
    expect(stats.pendingUnverifiedTotal).toBe(50000);
    expect(stats.baseDays).toBe(31);
    expect(stats.baseInterest).toBe(Math.ceil((100000 * 12 * 31) / 36500));
    expect(stats.termTotalDays).toBe(180);
    expect(stats.termElapsedDays).toBe(31);
    expect(stats.termProgressPercent).toBe(17);
  });

  it("calculates piecewise cumulative interest across an effective-dated rate revision", () => {
    const activatedAt = bsToAd(2082, 12, 16); // Chaitra 16, 2082
    const effectiveFrom = bsToAd(2083, 1, 1); // Baisakh 1, 2083 (15 days later)
    const checkDate = bsToAd(2083, 2, 1); // Jestha 1, 2083 (31 days after Baisakh 1)
    const dueDate = new Date(activatedAt.getTime() + 180 * 86400 * 1000);

    const rateHistory = [
      {
        effectiveFrom,
        effectiveBsDate: "Baisakh 1, 2083",
        interestRate: 14,
        penaltyRate: 24,
        serviceChargeRate: 1,
        renewalChargeRate: 1,
      },
    ];

    const stats = calculateLoanStats(
      {
        principalAmount: 100000,
        interestRate: 12,
        penaltyRate: 20,
        serviceChargeAmount: 500,
        status: "ACTIVE",
        activatedAt,
        dueDate,
        payments: [],
      },
      checkDate,
      { rateHistory }
    );

    expect(stats.interestSegments.length).toBe(2);
    expect(stats.interestSegments[0].rate).toBe(12);
    expect(stats.interestSegments[1].rate).toBe(14);
    const expectedExact =
      (100000 * 12 * stats.interestSegments[0].days) / 36500 +
      (100000 * 14 * stats.interestSegments[1].days) / 36500;
    expect(stats.baseInterest).toBe(Math.ceil(expectedExact));
    expect(stats.effectiveInterestRate).toBe(14);
  });

  it("handles late system entry: loan taken AFTER effectiveFrom uses revised rate from day 1", () => {
    const effectiveFrom = bsToAd(2083, 1, 1); // Baisakh 1, 2083
    const loanTakenDate = bsToAd(2083, 1, 10); // Baisakh 10, 2083 (disbursed before admin entered revision on Baisakh 20)
    const checkDate = bsToAd(2083, 1, 25); // 15 days elapsed
    const dueDate = new Date(loanTakenDate.getTime() + 180 * 86400 * 1000);

    const rateHistory = [
      {
        effectiveFrom,
        effectiveBsDate: "Baisakh 1, 2083",
        interestRate: 15,
        penaltyRate: 25,
        serviceChargeRate: 1,
        renewalChargeRate: 1,
        createdAt: bsToAd(2083, 1, 20), // Entered late!
      },
    ];

    const stats = calculateLoanStats(
      {
        principalAmount: 50000,
        interestRate: 12, // Old stamped rate when disbursed on Baisakh 10
        penaltyRate: 20,
        serviceChargeAmount: 250,
        status: "ACTIVE",
        activatedAt: loanTakenDate,
        dueDate,
        payments: [],
      },
      checkDate,
      { rateHistory }
    );

    expect(stats.interestSegments.length).toBe(1);
    expect(stats.interestSegments[0].rate).toBe(15);
    expect(stats.baseInterest).toBe(Math.ceil((50000 * 15 * 15) / 36500));
  });

  it("chains multiple rate revisions AND partial principal repayment accurately", () => {
    const activatedAt = new Date("2026-01-01T00:00:00Z");
    const rev1 = new Date("2026-01-11T00:00:00Z"); // +10d -> 14%
    const partialPay = new Date("2026-01-21T00:00:00Z"); // +10d -> -40k principal (60k left)
    const rev2 = new Date("2026-01-31T00:00:00Z"); // +10d -> 13%
    const endDate = new Date("2026-02-10T00:00:00Z"); // +10d

    const stats = calculateLoanStats(
      {
        principalAmount: 100000,
        interestRate: 12,
        penaltyRate: 20,
        status: "ACTIVE",
        activatedAt,
        dueDate: new Date(activatedAt.getTime() + 180 * 86400 * 1000),
        payments: [{ date: partialPay, amount: 40000, type: "PRINCIPAL", verified: true }],
      },
      endDate,
      {
        rateHistory: [
          { effectiveFrom: rev1, interestRate: 14, penaltyRate: 22, serviceChargeRate: 0.5, renewalChargeRate: 0.5 },
          { effectiveFrom: rev2, interestRate: 13, penaltyRate: 21, serviceChargeRate: 0.5, renewalChargeRate: 0.5 },
        ],
      }
    );

    expect(stats.interestSegments.length).toBe(4);
    const expected =
      (100000 * 12 * 10) / 36500 +
      (100000 * 14 * 10) / 36500 +
      (60000 * 14 * 10) / 36500 +
      (60000 * 13 * 10) / 36500;
    expect(stats.baseInterest).toBe(Math.ceil(expected));
  });

  it("guarantees ZERO pending amount after backdated full settlement even on later report dates or late rate revisions", () => {
    const activatedAt = bsToAd(2082, 12, 1);
    const settledDate = bsToAd(2083, 1, 10); // Member settled fully on Baisakh 10
    const adminUpdateDate = bsToAd(2083, 1, 25); // Admin updated 15 days later
    const futureReportDate = bsToAd(2083, 3, 1); // Evaluated 50 days after settlement!

    const dueAtSettle = calculateLoanStats(
      {
        principalAmount: 50000,
        interestRate: 12,
        penaltyRate: 20,
        serviceChargeAmount: 250,
        status: "ACTIVE",
        activatedAt,
        dueDate: new Date(activatedAt.getTime() + 180 * 86400 * 1000),
        payments: [],
      },
      settledDate
    );

    const closedLoan = {
      principalAmount: 50000,
      balanceAmount: 0,
      interestRate: 12,
      penaltyRate: 20,
      serviceChargeAmount: 250,
      status: "COMPLETED",
      activatedAt,
      dueDate: new Date(activatedAt.getTime() + 180 * 86400 * 1000),
      completedAt: settledDate,
      settledSnapshot: {
        settledAt: settledDate,
        lockedAt: adminUpdateDate,
        finalBaseInterest: dueAtSettle.baseInterest,
        finalPenaltyInterest: 0,
        finalServiceCharge: 250,
        finalRenewal: 0,
        waivedAmount: 0,
      },
      payments: [
        { date: settledDate, amount: 250, type: "SERVICE_CHARGE" as const, verified: true },
        { date: settledDate, amount: dueAtSettle.baseInterest, type: "INTEREST" as const, verified: true },
        { date: settledDate, amount: 50000, type: "PRINCIPAL" as const, verified: true },
      ],
    };

    // Even if a rate revision is later entered backdated to Baisakh 1, closed loan stays Rs. 0!
    const lateRateHistory = [
      {
        effectiveFrom: bsToAd(2083, 1, 1),
        interestRate: 18,
        penaltyRate: 30,
        serviceChargeRate: 2,
        renewalChargeRate: 2,
        createdAt: bsToAd(2083, 2, 1), // Created after lockedAt!
      },
    ];

    const statsAfter = calculateLoanStats(closedLoan, futureReportDate, {
      rateHistory: lateRateHistory,
    });

    expect(statsAfter.outstandingAmount).toBe(0);
    expect(statsAfter.principalOutstanding).toBe(0);
    expect(statsAfter.unpaidBaseInterest).toBe(0);
    expect(statsAfter.unpaidPenaltyInterest).toBe(0);
    expect(statsAfter.unpaidSC).toBe(0);
    expect(statsAfter.isOverdue).toBe(false);
    expect(statsAfter.principalPaidPercent).toBe(100);
  });

  it("allocates BOTH cashDeposit and advanceToConsume properly (Payoff Net + optional waiver)", () => {
    const activatedAt = new Date("2026-01-01T06:00:00Z");
    const dueDate = new Date(activatedAt.getTime() + 180 * 86400 * 1000);
    const checkDate = new Date("2026-01-31T06:00:00Z");

    const stats = calculateLoanStats(
      {
        principalAmount: 10000,
        interestRate: 12,
        penaltyRate: 20,
        serviceChargeAmount: 50,
        status: "ACTIVE",
        activatedAt,
        dueDate,
        payments: [],
      },
      checkDate
    );

    const alloc = allocateSettlementFunds({
      cashDeposit: 0,
      advanceToConsume: stats.outstandingAmount - 5,
      stats,
      waivedAmount: 5,
    });

    expect(alloc.PRINCIPAL).toBe(10000);
    expect(isLoanSettledComplete(stats, alloc, 0, 5)).toBe(true);
    expect(isLoanSettledComplete(stats, alloc, 0, 0)).toBe(false);
  });

  it("resolves effective rates cleanly for dates before and after revisions", () => {
    const revDate = bsToAd(2083, 1, 1);
    const hist = [
      { effectiveFrom: revDate, interestRate: 15, penaltyRate: 24, serviceChargeRate: 1, renewalChargeRate: 1 },
    ];
    expect(resolveEffectiveRates(bsToAd(2082, 12, 20), hist, { interestRate: 12, penaltyRate: 20 }).interestRate).toBe(12);
    expect(resolveEffectiveRates(bsToAd(2083, 1, 1), hist, { interestRate: 12, penaltyRate: 20 }).interestRate).toBe(15);
  });

  it("keeps loan duration & dueDate unchanged when only interest is paid (no renewal fee)", () => {
    const activatedAt = new Date("2026-01-01T06:00:00Z");
    const originalDueDate = new Date(activatedAt.getTime() + 180 * 86400 * 1000);
    const interestPayDate = new Date(activatedAt.getTime() + 90 * 86400 * 1000);
    const interestAt90d = Math.ceil((50000 * 12 * 90) / 36500);

    // Dummy loan after member paid interest on day 90 without paying renewal fee
    const dummyLoan = {
      principalAmount: 50000,
      balanceAmount: 50000,
      interestRate: 12,
      penaltyRate: 20,
      serviceChargeAmount: 250,
      renewalCount: 0,
      status: "ACTIVE",
      activatedAt,
      dueDate: originalDueDate,
      payments: [
        { date: interestPayDate, amount: 250, type: "SERVICE_CHARGE" as const, verified: true },
        { date: interestPayDate, amount: interestAt90d, type: "INTEREST" as const, verified: true },
      ],
      renewalHistory: [],
    };

    // Evaluated on Day 120 (still within original 180-day duration)
    const day120 = new Date(activatedAt.getTime() + 120 * 86400 * 1000);
    const stats120 = calculateLoanStats(dummyLoan, day120);
    expect(stats120.termTotalDays).toBe(180);
    expect(stats120.termElapsedDays).toBe(120);
    expect(stats120.daysRemaining).toBe(60);
    expect(stats120.renewalCount).toBe(0);
    expect(stats120.hasInterestPaidWithoutRenewal).toBe(true);
    expect(stats120.activeDueDate).toBe(originalDueDate.toISOString());
    expect(stats120.originalDueDate).toBe(originalDueDate.toISOString());
    expect(stats120.isOverdue).toBe(false);

    // Evaluated on Day 200 (20 days past original dueDate — becomes OVERDUE and accrues penalty!)
    const day200 = new Date(activatedAt.getTime() + 200 * 86400 * 1000);
    const stats200 = calculateLoanStats(dummyLoan, day200);
    expect(stats200.termTotalDays).toBe(180);
    expect(stats200.daysRemaining).toBe(-20);
    expect(stats200.isOverdue).toBe(true);
    expect(stats200.exceedDays).toBe(20);
    expect(stats200.unpaidPenaltyInterest).toBe(Math.ceil((50000 * 20 * 20) / 36500));
  });

  it("extends loan duration & clears overdue ONLY after renewal fee + interest are paid", () => {
    const activatedAt = new Date("2026-01-01T06:00:00Z");
    const originalDueDate = new Date(activatedAt.getTime() + 180 * 86400 * 1000);
    const renewDate = originalDueDate;
    const extendedDueDate = new Date(renewDate.getTime() + 180 * 86400 * 1000);
    const baseInterest180d = Math.ceil((50000 * 12 * 180) / 36500);
    const renewalFee = Math.ceil((50000 * 0.5) / 100); // Rs. 250

    const renewedDummyLoan = {
      principalAmount: 50000,
      balanceAmount: 50000,
      interestRate: 12,
      penaltyRate: 20,
      serviceChargeAmount: 250,
      renewalAmount: renewalFee,
      renewalCount: 1,
      status: "ACTIVE",
      activatedAt,
      dueDate: extendedDueDate,
      payments: [
        { date: renewDate, amount: 250, type: "SERVICE_CHARGE" as const, verified: true },
        { date: renewDate, amount: renewalFee, type: "RENEWAL" as const, verified: true },
        { date: renewDate, amount: baseInterest180d, type: "INTEREST" as const, verified: true },
      ],
      renewalHistory: [
        {
          date: renewDate,
          renewalAmount: renewalFee,
          extensionDays: 180,
          prevDueDate: originalDueDate,
          newDueDate: extendedDueDate,
        },
      ],
    };

    const day200 = new Date(activatedAt.getTime() + 200 * 86400 * 1000);
    const stats200 = calculateLoanStats(renewedDummyLoan, day200);
    expect(stats200.renewalCount).toBe(1);
    expect(stats200.daysSinceActivation).toBe(200);
    expect(stats200.daysSinceLastRenewal).toBe(20);
    expect(stats200.daysInCurrentCycle).toBe(20);
    expect(stats200.hasInterestPaidWithoutRenewal).toBe(false);
    expect(stats200.isOverdue).toBe(false);
    expect(stats200.daysRemaining).toBe(160);
    expect(stats200.exceedDays).toBe(0);
    expect(stats200.unpaidPenaltyInterest).toBe(0);
    expect(stats200.activeDueDate).toBe(extendedDueDate.toISOString());
    expect(stats200.originalDueDate).toBe(originalDueDate.toISOString());
  });

  it("never flags a loan OVERDUE on its actual due date (strict NPT calendar-day grace until 23:59 NPT)", () => {
    // Loan activated Baisakh 1, 2083 at 09:00 NPT (03:15 UTC)
    const activatedAt = new Date(bsToAd(2083, 1, 1).getTime() + 9 * 3600 * 1000);
    const dueDate = new Date(activatedAt.getTime() + 180 * 86400 * 1000);

    const loan = {
      principalAmount: 100000,
      balanceAmount: 100000,
      interestRate: 12,
      penaltyRate: 20,
      serviceChargeAmount: 500,
      status: "ACTIVE",
      activatedAt,
      dueDate,
      payments: [{ date: activatedAt, amount: 500, type: "SERVICE_CHARGE" as const, verified: true }],
    };

    // Checked at 22:00 NPT on the exact due date (13 hours after dueDate timestamp, still same NPT calendar day!)
    const sameDueDateEvening = new Date(dueDate.getTime() + 13 * 3600 * 1000);
    const statsOnDueDay = calculateLoanStats(loan, sameDueDateEvening);
    expect(statsOnDueDay.daysRemaining).toBe(0);
    expect(statsOnDueDay.exceedDays).toBe(0);
    expect(statsOnDueDay.isOverdue).toBe(false);

    // Checked at 00:05 NPT the VERY NEXT morning (strictly 1 NPT calendar day past dueDate)
    const nextMorningNpt = new Date(dueDate.getTime() + 15 * 3600 * 1000 + 5 * 60 * 1000);
    const statsNextDay = calculateLoanStats(loan, nextMorningNpt);
    expect(statsNextDay.daysRemaining).toBe(-1);
    expect(statsNextDay.exceedDays).toBe(1);
    expect(statsNextDay.isOverdue).toBe(true);
    expect(statsNextDay.unpaidPenaltyInterest).toBe(Math.ceil((100000 * 20 * 1) / 36500));
  });
});

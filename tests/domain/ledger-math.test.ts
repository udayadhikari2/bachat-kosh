import { describe, it, expect } from "vitest";
import {
  calculateBankLedgerClosing,
  calculateMemberExitSettlement,
  calculateNewMemberEntryNav,
  calculateOrgValuationAndNav,
} from "@/lib/domain/ledger-math";
import { getUnpaidNepaliMonths } from "@/lib/domain/nepali-date";

describe("ledger-math (unified inflow/outflow/closing/NAV)", () => {
  it("maintains strict identity Opening + Inflow - Outflow = Closing on normal month", () => {
    const res = calculateBankLedgerClosing({
      openingBalance: 100000,
      totalDeposits: 25000,
      totalLoanRepaid: 15000,
      bankInterest: 500,
      totalLoanDisbursed: 50000,
      bankCharges: 200,
      totalExpenditure: 1300,
    });
    expect(res.totalCashInflow).toBe(40500);
    expect(res.totalCashOutflow).toBe(51500);
    expect(res.closingBalance).toBe(89000);
    expect(res.openingBalance + res.totalCashInflow - res.totalCashOutflow).toBe(res.closingBalance);
  });

  it("does not double-subtract initial baseline charges/expenditure on baseline month", () => {
    const res = calculateBankLedgerClosing({
      openingBalance: 500000,
      totalDeposits: 25000,
      totalLoanRepaid: 0,
      bankInterest: 0,
      totalLoanDisbursed: 0,
      bankCharges: 1500, // 1000 initial + 500 new loan bank charge
      totalExpenditure: 2000, // 2000 initial
      isBaselineMonth: true,
      initialBankCharges: 1000,
      initialExpenditure: 2000,
    });
    expect(res.chargesSubtracted).toBe(500);
    expect(res.expenditureSubtracted).toBe(0);
    expect(res.closingBalance).toBe(524500);
  });

  it("calculates org valuation and per-member NAV cleanly", () => {
    const nav = calculateOrgValuationAndNav({
      grandTotalCollection: 1000000,
      accruedInterestActive: 50000,
      outstandingFeesActive: 5000,
      advancePaidActive: 20000,
      bankChargesUpto: 3000,
      expenditureUpto: 7000,
      activeMemberCount: 25,
    });
    expect(nav.totalValuation).toBe(1055000);
    expect(nav.totalDeductions).toBe(30000);
    expect(nav.netAssets).toBe(1025000);
    expect(nav.perMemberNetAssets).toBe(41000);
  });

  it("guarantees strictly 0% dilution in Fair-Market Entry NAV mode for 1 or multiple new members", () => {
    // Non-divisible net assets (1,025,007 / 25 = 41,000.28 -> ceil = 41,001)
    const singleJoin = calculateNewMemberEntryNav({
      grandTotalCollection: 1000007,
      accruedInterestActive: 50000,
      outstandingFeesActive: 5000,
      advancePaidActive: 20000,
      bankChargesUpto: 3000,
      expenditureUpto: 7000,
      activeMemberCount: 25,
      baseSavingsUpto: 750000,
      mode: "FAIR_MARKET",
      newMembersCount: 1,
      includeCurrentMonthDeposit: true,
      monthlyDepositAmount: 1000,
      admissionFee: 500,
    });

    expect(singleJoin.fairMarketNetAssets).toBe(1025007);
    expect(singleJoin.fairMarketEntryNav).toBe(41001);
    expect(singleJoin.perMemberBaseSavingsShare).toBe(30000);
    expect(singleJoin.perMemberEarningsPremium).toBe(11001);
    expect(singleJoin.totalRequiredDeposit).toBe(42501); // 41001 + 1000 + 500
    expect(singleJoin.afterJoin.newTotalMembers).toBe(26);
    expect(singleJoin.afterJoin.newPerMemberNav).toBe(41001);
    expect(singleJoin.afterJoin.dilutionDelta).toBe(0);
    expect(singleJoin.afterJoin.fairMarketDilutionDelta).toBe(0);

    // Multi-member simultaneous buy-in (+3 new members)
    const multiJoin = calculateNewMemberEntryNav({
      grandTotalCollection: 1000007,
      accruedInterestActive: 50000,
      outstandingFeesActive: 5000,
      advancePaidActive: 20000,
      bankChargesUpto: 3000,
      expenditureUpto: 7000,
      activeMemberCount: 25,
      mode: "FAIR_MARKET",
      newMembersCount: 3,
    });
    expect(multiJoin.afterJoin.newTotalMembers).toBe(28);
    expect(multiJoin.afterJoin.newPerMemberNav).toBe(41001);
    expect(multiJoin.afterJoin.dilutionDelta).toBe(0);
  });

  it("excludes accrued loan interest & unpaid fees in Realized Cash-Only NAV mode", () => {
    const cashMode = calculateNewMemberEntryNav({
      grandTotalCollection: 1000000,
      accruedInterestActive: 50000,
      outstandingFeesActive: 5000,
      advancePaidActive: 20000,
      bankChargesUpto: 3000,
      expenditureUpto: 7000,
      activeMemberCount: 25,
      mode: "REALIZED_CASH",
    });

    // Net realized cash assets = 1,000,000 - 30,000 = 970,000 -> 970,000 / 25 = 38,800
    expect(cashMode.realizedCashNetAssets).toBe(970000);
    expect(cashMode.realizedCashEntryNav).toBe(38800);
    expect(cashMode.baseEntryNav).toBe(38800);
    expect(cashMode.afterJoin.dilutionDelta).toBe(0);
    // Transparently reports Fair-Market NAV difference when cash-only basis is chosen
    expect(cashMode.afterJoin.fairMarketDilutionDelta).toBeLessThan(0);
  });

  it("respects memberJoinedMonth in getUnpaidNepaliMonths so NAV-enrolled members have zero false past dues", () => {
    // Cooperative started in Baisakh 2081; new member joined effective Poush 2082
    const navMemberUnpaid = getUnpaidNepaliMonths(
      "Baisakh",
      2081,
      ["Poush 2082"],
      "Magh 2082",
      "Poush 2082"
    );
    expect(navMemberUnpaid).toEqual(["Magh 2082"]);

    // Future-starting member (joined for Falgun 2082 while current month is Magh 2082) has zero unpaid
    const futureStartUnpaid = getUnpaidNepaliMonths(
      "Baisakh",
      2081,
      [],
      "Magh 2082",
      "Falgun 2082"
    );
    expect(futureStartUnpaid).toEqual([]);

    // Pre-existing member (no joinedMonth) still starts from cooperative baseline
    const existingMemberUnpaid = getUnpaidNepaliMonths(
      "Mangsir",
      2082,
      ["Mangsir 2082"],
      "Magh 2082"
    );
    expect(existingMemberUnpaid).toEqual(["Poush 2082", "Magh 2082"]);
  });

  it("computes exact Member Exit / Final Settlement payout with loan payoff & advance offset", () => {
    // 25 members, Rs. 1,025,000 net assets -> Rs. 41,000 equal share
    const normalExit = calculateMemberExitSettlement({
      netAssets: 1025000,
      activeMemberCount: 25,
      advanceWalletBalance: 2000,
      activeLoanPayoff: 10000,
      exitAdminFee: 500,
    });
    expect(normalExit.grossShareNav).toBe(41000);
    expect(normalExit.grossEntitlement).toBe(43000);
    expect(normalExit.netCashPayout).toBe(32500);
    expect(normalExit.amountOwedByMember).toBe(0);
    expect(normalExit.afterExit.remainingMembers).toBe(24);
    expect(normalExit.afterExit.newPerMemberNav).toBeGreaterThanOrEqual(41000);

    // Case where departing member owes MORE in active loan than their share + advance
    const indebtedExit = calculateMemberExitSettlement({
      netAssets: 1025000,
      activeMemberCount: 25,
      advanceWalletBalance: 0,
      activeLoanPayoff: 60000,
      exitAdminFee: 0,
    });
    expect(indebtedExit.netCashPayout).toBe(0);
    expect(indebtedExit.amountOwedByMember).toBe(19000);
  });

  it("preserves exact 2-decimal precision for bank interest, deductions, closing balance, and NAV audits", () => {
    const ledger = calculateBankLedgerClosing({
      openingBalance: 100000.5,
      totalDeposits: 25000,
      totalLoanRepaid: 0,
      bankInterest: 1245.67,
      totalLoanDisbursed: 0,
      bankCharges: 62.28, // e.g., 5% TDS on bank interest
      totalExpenditure: 150.15,
    });
    expect(ledger.totalCashInflow).toBe(26245.67);
    expect(ledger.totalCashOutflow).toBe(212.43);
    expect(ledger.closingBalance).toBe(126033.74);

    const nav = calculateOrgValuationAndNav({
      grandTotalCollection: 1001245.67,
      accruedInterestActive: 50000,
      outstandingFeesActive: 0,
      advancePaidActive: 20000,
      bankChargesUpto: 62.28,
      expenditureUpto: 150.15,
      activeMemberCount: 25,
    });
    expect(nav.netAssets).toBe(1031033.24);
    expect(nav.perMemberNetAssets).toBe(41241.33);
  });
});

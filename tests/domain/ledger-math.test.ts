import { describe, it, expect } from "vitest";
import {
  calculateBankLedgerClosing,
  calculateOrgValuationAndNav,
} from "@/lib/domain/ledger-math";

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
});

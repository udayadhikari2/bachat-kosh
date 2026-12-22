/**
 * Single Source of Truth for Bank Ledger Cashflow & Organization Valuation / NAV.
 * Shared across BankLedger service, Overview API, Financial Statement UI, PDF, and Excel.
 */

export interface LedgerClosingInput {
  openingBalance: number;
  totalDeposits: number;
  totalLoanRepaid: number;
  bankInterest: number;
  totalLoanDisbursed: number;
  bankCharges: number;
  totalExpenditure: number;
  isBaselineMonth?: boolean;
  initialBankCharges?: number;
  initialExpenditure?: number;
}

export interface LedgerClosingResult {
  openingBalance: number;
  totalCashInflow: number;
  totalCashOutflow: number;
  chargesSubtracted: number;
  expenditureSubtracted: number;
  closingBalance: number;
}

/**
 * Canonical monthly Bank Ledger formula:
 * - On the baseline month, `initialBankCharges` and `initialExpenditure` are already
 *   baked into `initialOpeningBalance`, so only incremental charges/expenditure beyond
 *   initial baseline values are deducted from `closingBalance`.
 * - Guarantee: `openingBalance + totalCashInflow - totalCashOutflow === closingBalance`.
 */
export function calculateBankLedgerClosing(input: LedgerClosingInput): LedgerClosingResult {
  const openingBalance = Number(input.openingBalance) || 0;
  const totalDeposits = Number(input.totalDeposits) || 0;
  const totalLoanRepaid = Number(input.totalLoanRepaid) || 0;
  const bankInterest = Number(input.bankInterest) || 0;
  const totalLoanDisbursed = Number(input.totalLoanDisbursed) || 0;
  const bankCharges = Number(input.bankCharges) || 0;
  const totalExpenditure = Number(input.totalExpenditure) || 0;

  const chargesSubtracted = input.isBaselineMonth
    ? bankCharges - (Number(input.initialBankCharges) || 0)
    : bankCharges;
  const expenditureSubtracted = input.isBaselineMonth
    ? totalExpenditure - (Number(input.initialExpenditure) || 0)
    : totalExpenditure;

  const totalCashInflow = totalDeposits + totalLoanRepaid + bankInterest;
  const totalCashOutflow = totalLoanDisbursed + chargesSubtracted + expenditureSubtracted;
  const closingBalance = openingBalance + totalCashInflow - totalCashOutflow;

  return {
    openingBalance,
    totalCashInflow,
    totalCashOutflow,
    chargesSubtracted,
    expenditureSubtracted,
    closingBalance,
  };
}

export interface OrgValuationInput {
  grandTotalCollection: number;
  accruedInterestActive: number;
  outstandingFeesActive: number;
  advancePaidActive: number;
  bankChargesUpto: number;
  expenditureUpto: number;
  activeMemberCount: number;
}

export interface OrgValuationResult {
  totalValuation: number;
  totalDeductions: number;
  netAssets: number;
  perMemberNetAssets: number;
}

export function calculateOrgValuationAndNav(input: OrgValuationInput): OrgValuationResult {
  const totalValuation =
    (Number(input.grandTotalCollection) || 0) +
    (Number(input.accruedInterestActive) || 0) +
    (Number(input.outstandingFeesActive) || 0);

  const totalDeductions =
    (Number(input.advancePaidActive) || 0) +
    (Number(input.bankChargesUpto) || 0) +
    (Number(input.expenditureUpto) || 0);

  const netAssets = totalValuation - totalDeductions;
  const count = Math.max(0, Math.floor(Number(input.activeMemberCount) || 0));
  const perMemberNetAssets = count > 0 ? Math.ceil(netAssets / count) : 0;

  return {
    totalValuation,
    totalDeductions,
    netAssets,
    perMemberNetAssets,
  };
}

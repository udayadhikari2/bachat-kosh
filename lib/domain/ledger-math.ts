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
/** Rounds a monetary value cleanly to 2 decimal places (paisa precision) to avoid IEEE-754 drift */
export function round2(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  const r = Math.round((n + Number.EPSILON) * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function calculateBankLedgerClosing(input: LedgerClosingInput): LedgerClosingResult {
  const openingBalance = round2(Number(input.openingBalance) || 0);
  const totalDeposits = round2(Number(input.totalDeposits) || 0);
  const totalLoanRepaid = round2(Number(input.totalLoanRepaid) || 0);
  const bankInterest = round2(Number(input.bankInterest) || 0);
  const totalLoanDisbursed = round2(Number(input.totalLoanDisbursed) || 0);
  const bankCharges = round2(Number(input.bankCharges) || 0);
  const totalExpenditure = round2(Number(input.totalExpenditure) || 0);

  const chargesSubtracted = round2(
    input.isBaselineMonth ? bankCharges - (Number(input.initialBankCharges) || 0) : bankCharges
  );
  const expenditureSubtracted = round2(
    input.isBaselineMonth
      ? totalExpenditure - (Number(input.initialExpenditure) || 0)
      : totalExpenditure
  );

  const totalCashInflow = round2(totalDeposits + totalLoanRepaid + bankInterest);
  const totalCashOutflow = round2(totalLoanDisbursed + chargesSubtracted + expenditureSubtracted);
  const closingBalance = round2(openingBalance + totalCashInflow - totalCashOutflow);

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
  const totalValuation = round2(
    (Number(input.grandTotalCollection) || 0) +
      (Number(input.accruedInterestActive) || 0) +
      (Number(input.outstandingFeesActive) || 0)
  );

  const totalDeductions = round2(
    (Number(input.advancePaidActive) || 0) +
      (Number(input.bankChargesUpto) || 0) +
      (Number(input.expenditureUpto) || 0)
  );

  const netAssets = round2(totalValuation - totalDeductions);
  const count = Math.max(0, Math.floor(Number(input.activeMemberCount) || 0));
  const perMemberNetAssets = count > 0 ? round2(netAssets / count) : 0;

  return {
    totalValuation,
    totalDeductions,
    netAssets,
    perMemberNetAssets,
  };
}

export type EntryNavValuationMode = "FAIR_MARKET" | "REALIZED_CASH";

export interface NewMemberEntryNavInput extends OrgValuationInput {
  /** Cumulative approved base monthly savings deposits (used to split savings catch-up vs earnings premium) */
  baseSavingsUpto?: number;
  /** FAIR_MARKET includes accrued active loan interest & unpaid fees; REALIZED_CASH excludes unrealized receivables */
  mode?: EntryNavValuationMode;
  /** Number of new members joining simultaneously in the simulation (default 1) */
  newMembersCount?: number;
  /** Optional: include the current/joining month's standard monthly deposit in the quoted upfront total */
  includeCurrentMonthDeposit?: boolean;
  /** Organization's standard monthly deposit amount */
  monthlyDepositAmount?: number;
  /** Optional one-time administrative admission fee (booked as MISCELLANEOUS, separate from NAV) */
  admissionFee?: number;
}

export interface NewMemberEntryNavResult {
  existingMemberCount: number;
  mode: EntryNavValuationMode;
  fairMarketValuation: number;
  fairMarketNetAssets: number;
  fairMarketEntryNav: number;
  realizedCashValuation: number;
  realizedCashNetAssets: number;
  realizedCashEntryNav: number;
  totalDeductions: number;
  baseEntryNav: number;
  perMemberBaseSavingsShare: number;
  perMemberEarningsPremium: number;
  currentMonthDepositAddon: number;
  admissionFee: number;
  totalRequiredDeposit: number;
  afterJoin: {
    newMembersCount: number;
    newTotalMembers: number;
    totalNavInflow: number;
    newNetAssets: number;
    newPerMemberNav: number;
    dilutionDelta: number;
    fairMarketAfterNav: number;
    fairMarketDilutionDelta: number;
  };
}

/**
 * Computes the exact zero-dilution Entry NAV deposit required for a new member
 * to join an existing cooperative as an equal co-owner.
 *
 * Mathematical invariant (Fair-Market mode):
 * For any existing net assets A and member count N >= 1, if k new members each
 * contribute c = ceil(A / N) as NAV, then ceil((A + k*c) / (N + k)) === c (0 dilution).
 */
export function calculateNewMemberEntryNav(
  input: NewMemberEntryNavInput
): NewMemberEntryNavResult {
  const existingMemberCount = Math.max(0, Math.floor(Number(input.activeMemberCount) || 0));
  const mode: EntryNavValuationMode =
    input.mode === "REALIZED_CASH" ? "REALIZED_CASH" : "FAIR_MARKET";

  const fair = calculateOrgValuationAndNav(input);
  const accruedInterest = Number(input.accruedInterestActive) || 0;
  const outstandingFees = Number(input.outstandingFeesActive) || 0;

  const realizedCashValuation = Math.max(
    0,
    fair.totalValuation - accruedInterest - outstandingFees
  );
  const realizedCashNetAssets = realizedCashValuation - fair.totalDeductions;
  const realizedCashEntryNav =
    existingMemberCount > 0 ? Math.max(0, Math.ceil(realizedCashNetAssets / existingMemberCount)) : 0;

  const fairMarketEntryNav =
    existingMemberCount > 0 ? Math.max(0, Math.ceil(fair.netAssets / existingMemberCount)) : 0;
  const baseEntryNav = mode === "REALIZED_CASH" ? realizedCashEntryNav : fairMarketEntryNav;

  const baseSavingsUpto = Math.max(0, Number(input.baseSavingsUpto) || 0);
  const perMemberBaseSavingsShare =
    existingMemberCount > 0 ? Math.round(baseSavingsUpto / existingMemberCount) : 0;
  const perMemberEarningsPremium = baseEntryNav - perMemberBaseSavingsShare;

  const monthlyDepositAmount = Math.max(0, Number(input.monthlyDepositAmount) || 0);
  const currentMonthDepositAddon = input.includeCurrentMonthDeposit ? monthlyDepositAmount : 0;
  const admissionFee = Math.max(0, Number(input.admissionFee) || 0);
  const totalRequiredDeposit = baseEntryNav + currentMonthDepositAddon + admissionFee;

  const newMembersCount = Math.max(1, Math.floor(Number(input.newMembersCount) || 1));
  const newTotalMembers = existingMemberCount + newMembersCount;
  const totalNavInflow = baseEntryNav * newMembersCount;

  const selectedPreNetAssets =
    mode === "REALIZED_CASH" ? realizedCashNetAssets : fair.netAssets;
  const newNetAssets = selectedPreNetAssets + totalNavInflow;
  const newPerMemberNav =
    newTotalMembers > 0 ? Math.max(0, Math.ceil(newNetAssets / newTotalMembers)) : 0;
  const dilutionDelta = newPerMemberNav - baseEntryNav;

  const fairMarketAfterAssets = fair.netAssets + totalNavInflow;
  const fairMarketAfterNav =
    newTotalMembers > 0 ? Math.max(0, Math.ceil(fairMarketAfterAssets / newTotalMembers)) : 0;
  const fairMarketDilutionDelta = fairMarketAfterNav - fairMarketEntryNav;

  return {
    existingMemberCount,
    mode,
    fairMarketValuation: fair.totalValuation,
    fairMarketNetAssets: fair.netAssets,
    fairMarketEntryNav,
    realizedCashValuation,
    realizedCashNetAssets,
    realizedCashEntryNav,
    totalDeductions: fair.totalDeductions,
    baseEntryNav,
    perMemberBaseSavingsShare,
    perMemberEarningsPremium,
    currentMonthDepositAddon,
    admissionFee,
    totalRequiredDeposit,
    afterJoin: {
      newMembersCount,
      newTotalMembers,
      totalNavInflow,
      newNetAssets,
      newPerMemberNav,
      dilutionDelta,
      fairMarketAfterNav,
      fairMarketDilutionDelta,
    },
  };
}

export interface MemberExitSettlementInput {
  netAssets: number;
  activeMemberCount: number;
  advanceWalletBalance?: number;
  activeLoanPayoff?: number;
  exitAdminFee?: number;
}

export interface MemberExitSettlementResult {
  existingMemberCount: number;
  grossShareNav: number;
  advanceWalletBalance: number;
  grossEntitlement: number;
  activeLoanPayoff: number;
  exitAdminFee: number;
  totalDeductions: number;
  /** Exact net cash the cooperative pays to the departing member */
  netCashPayout: number;
  /** If active loan payoff exceeds share + advance, the remaining shortfall owed by the member */
  amountOwedByMember: number;
  afterExit: {
    remainingMembers: number;
    remainingNetAssets: number;
    newPerMemberNav: number;
    dilutionDelta: number;
  };
}

/**
 * Exact Member Exit / Final Settlement Calculator (mirror of Entry NAV):
 * Computes equal share value + advance credit wallet minus any active loan payoff & exit fee.
 */
export function calculateMemberExitSettlement(
  input: MemberExitSettlementInput
): MemberExitSettlementResult {
  const existingMemberCount = Math.max(0, Math.floor(Number(input.activeMemberCount) || 0));
  const netAssets = Number(input.netAssets) || 0;
  // Use floor for exit share payout so rounding never over-distributes cooperative capital
  const grossShareNav =
    existingMemberCount > 0 ? Math.max(0, Math.floor(netAssets / existingMemberCount)) : 0;

  const advanceWalletBalance = Math.max(0, Math.round(Number(input.advanceWalletBalance) || 0));
  const activeLoanPayoff = Math.max(0, Math.ceil(Number(input.activeLoanPayoff) || 0));
  const exitAdminFee = Math.max(0, Math.round(Number(input.exitAdminFee) || 0));

  const grossEntitlement = grossShareNav + advanceWalletBalance;
  const totalDeductions = activeLoanPayoff + exitAdminFee;
  const netCashPayout = Math.max(0, grossEntitlement - totalDeductions);
  const amountOwedByMember = Math.max(0, totalDeductions - grossEntitlement);

  const remainingMembers = Math.max(0, existingMemberCount - 1);
  const remainingNetAssets = netAssets - grossShareNav + exitAdminFee;
  const newPerMemberNav =
    remainingMembers > 0 ? Math.max(0, Math.ceil(remainingNetAssets / remainingMembers)) : 0;
  const preExitNav =
    existingMemberCount > 0 ? Math.max(0, Math.ceil(netAssets / existingMemberCount)) : 0;

  return {
    existingMemberCount,
    grossShareNav,
    advanceWalletBalance,
    grossEntitlement,
    activeLoanPayoff,
    exitAdminFee,
    totalDeductions,
    netCashPayout,
    amountOwedByMember,
    afterExit: {
      remainingMembers,
      remainingNetAssets,
      newPerMemberNav,
      dilutionDelta: remainingMembers > 0 ? newPerMemberNav - preExitNav : 0,
    },
  };
}

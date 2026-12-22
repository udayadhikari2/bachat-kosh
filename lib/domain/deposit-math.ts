import { getNepaliMonthEndAd, parseNepaliMonth } from "./nepali-date";

export type DepositType =
  | "MONTHLY"
  | "SERVICE_CHARGE"
  | "LOAN_INTEREST"
  | "ADVANCE"
  | "NAV"
  | "MISCELLANEOUS";

export interface DepositCalculationInput {
  depositType: DepositType;
  targetMonth: string; // e.g., "Baisakh 2083"
  depositDate: Date | string;
  monthlyDepositAmount: number;
  lateFee: number;
  cashAmount: number;
  creditUsed?: number;
  availableCredit?: number;
  /** True if an APPROVED or PENDING MONTHLY deposit already exists for this member & month */
  alreadyPaidForMonth?: boolean;
}

export interface DepositCalculationResult {
  effectiveType: DepositType;
  isLate: boolean;
  fineApplied: number;
  principalAmount: number;
  creditUsed: number;
  advancedPayment: number;
  requiredTotal: number;
  totalProvided: number;
  shortfall: number;
  netCashInflow: number;
  convertedFromDuplicate?: boolean;
}

/**
 * Single source of truth for deposit calculation (shared by UI & Server).
 *
 * Confirmed Business Rule:
 * - Late fee is a FLAT 1x `lateFee` whenever a MONTHLY deposit is paid after
 *   23:59:59.999 NPT on the last day of `targetMonth`.
 * - If `cashAmount + creditUsed < monthlyDepositAmount + fineApplied`, the
 *   payment is recorded as an `ADVANCE` credit deposit (no credit consumed, no fine).
 * - Any surplus above `monthlyDepositAmount + fineApplied` becomes `advancedPayment`.
 */
export function calculateDepositBreakdown(
  input: DepositCalculationInput
): DepositCalculationResult {
  const cashAmount = Math.max(0, Number(input.cashAmount) || 0);
  const rawCredit = Math.max(0, Number(input.creditUsed) || 0);
  const availableCredit =
    input.availableCredit !== undefined ? Math.max(0, Number(input.availableCredit) || 0) : Infinity;
  const creditUsed = Math.min(rawCredit, availableCredit);
  const monthlyDepositAmount = Math.max(0, Number(input.monthlyDepositAmount) || 0);
  const lateFee = Math.max(0, Number(input.lateFee) || 0);

  if (input.depositType !== "MONTHLY") {
    const advancedPayment = input.depositType === "ADVANCE" ? cashAmount : 0;
    const principalAmount = input.depositType === "ADVANCE" ? 0 : cashAmount;
    return {
      effectiveType: input.depositType,
      isLate: false,
      fineApplied: 0,
      principalAmount,
      creditUsed: 0,
      advancedPayment,
      requiredTotal: cashAmount,
      totalProvided: cashAmount,
      shortfall: 0,
      netCashInflow: cashAmount,
      convertedFromDuplicate: false,
    };
  }

  // No duplicate monthly deposit allowed for the same month -> automatically convert to ADVANCE credit!
  if (input.alreadyPaidForMonth) {
    return {
      effectiveType: "ADVANCE",
      isLate: false,
      fineApplied: 0,
      principalAmount: 0,
      creditUsed: 0,
      advancedPayment: cashAmount,
      requiredTotal: 0,
      totalProvided: cashAmount,
      shortfall: 0,
      netCashInflow: cashAmount,
      convertedFromDuplicate: true,
    };
  }

  const parsed = parseNepaliMonth(input.targetMonth);
  let isLate = false;
  if (parsed.valid) {
    const deadlineEndAd = getNepaliMonthEndAd(parsed.year, parsed.month);
    const payDate = new Date(input.depositDate);
    if (!Number.isNaN(payDate.getTime()) && payDate.getTime() > deadlineEndAd.getTime()) {
      isLate = true;
    }
  }

  const fineApplied = isLate ? lateFee : 0;
  const requiredTotal = monthlyDepositAmount + fineApplied;
  const totalProvided = cashAmount + creditUsed;

  if (totalProvided < requiredTotal) {
    // Insufficient for monthly obligation -> stored as ADVANCE credit deposit
    return {
      effectiveType: "ADVANCE",
      isLate,
      fineApplied: 0,
      principalAmount: 0,
      creditUsed: 0,
      advancedPayment: cashAmount,
      requiredTotal,
      totalProvided: cashAmount,
      shortfall: Math.max(0, requiredTotal - totalProvided),
      netCashInflow: cashAmount,
    };
  }

  const advancedPayment = Math.max(0, totalProvided - requiredTotal);
  const netCashInflow = monthlyDepositAmount + advancedPayment + fineApplied - creditUsed;

  return {
    effectiveType: "MONTHLY",
    isLate,
    fineApplied,
    principalAmount: monthlyDepositAmount,
    creditUsed,
    advancedPayment,
    requiredTotal,
    totalProvided,
    shortfall: 0,
    netCashInflow,
  };
}

/**
 * Canonical cash inflow contributed to BankLedger by an APPROVED deposit document.
 */
export function getDepositCashInflow(dep: {
  amount?: number;
  advancedPayment?: number;
  fineApplied?: number;
  creditUsed?: number;
}): number {
  return (
    (Number(dep.amount) || 0) +
    (Number(dep.advancedPayment) || 0) +
    (Number(dep.fineApplied) || 0) -
    (Number(dep.creditUsed) || 0)
  );
}

/**
 * Computes net change to `User.advanceBalance` when a deposit transitions into APPROVED
 * (or reverse when transitioning out of APPROVED / deleted).
 * Correctly handles negative `advancedPayment` created by peer credit transfer deductions.
 */
export function getDepositAdvanceDelta(dep: {
  advancedPayment?: number;
  creditUsed?: number;
}): number {
  return (Number(dep.advancedPayment) || 0) - (Number(dep.creditUsed) || 0);
}

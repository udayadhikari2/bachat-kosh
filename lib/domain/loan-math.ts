import { getNepaliCalendarDays } from "./nepali-date";

export const DAYS_IN_YEAR = 365;
export const DEFAULT_LOAN_PERIOD_DAYS = 180;
export const DEFAULT_INTEREST_RATE = 12;
export const DEFAULT_PENALTY_RATE = 20;
export const DEFAULT_SERVICE_CHARGE_RATE = 0.5;
export const DEFAULT_RENEWAL_CHARGE_RATE = 0.5;

export type LoanPaymentType =
  | "INTEREST"
  | "PRINCIPAL"
  | "PENALTY"
  | "RENEWAL"
  | "SERVICE_CHARGE"
  | "ADVANCE"
  | "ORGANIZATION";

export interface RateRevisionLike {
  _id?: string | { toString(): string };
  effectiveFrom: Date | string;
  effectiveBsDate?: string;
  interestRate: number;
  penaltyRate: number;
  serviceChargeRate: number;
  renewalChargeRate: number;
  remarks?: string;
  createdAt?: Date | string;
}

export interface InterestSegment {
  fromDate: string;
  toDate: string;
  days: number;
  principal: number;
  rate: number;
  isPenalty: boolean;
  interestExact: number;
}

export interface LoanPaymentLike {
  _id?: string | { toString(): string };
  date: Date | string;
  amount: number;
  type: LoanPaymentType;
  proof?: string;
  remarks?: string;
  intendedAction?: "INTEREST_ONLY" | "RENEWAL" | "PARTIAL" | "FULL_SETTLEMENT";
  verified?: boolean;
}

export interface LoanRenewalLike {
  _id?: string | { toString(): string };
  date: Date | string;
  renewalAmount: number;
  extensionDays: number;
  prevDueDate?: Date | string;
  newDueDate: Date | string;
}

export interface LoanLike {
  principalAmount: number;
  balanceAmount?: number;
  interestRate?: number;
  penaltyRate?: number;
  serviceCharge?: number;
  serviceChargeAmount?: number;
  renewalAmount?: number;
  renewalCount?: number;
  useCustomRates?: boolean;
  waivedAmount?: number;
  settledSnapshot?: {
    settledAt?: Date | string;
    lockedAt?: Date | string;
    finalBaseInterest?: number;
    finalPenaltyInterest?: number;
    finalServiceCharge?: number;
    finalRenewal?: number;
    waivedAmount?: number;
  } | null;
  status?: string;
  activatedAt?: Date | string | null;
  dueDate?: Date | string | null;
  completedAt?: Date | string | null;
  deletedAt?: Date | string | null;
  payments?: LoanPaymentLike[];
  renewalHistory?: LoanRenewalLike[];
}

export interface LoanStats {
  totalDays: number;
  daysSinceLastEvent: number;
  daysSinceActivation: number;
  daysSinceLastRenewal: number | null;
  lastRenewalDate: string | null;
  /** Exact days since the latest renewal (if renewed), otherwise exact days since original activation */
  daysInCurrentCycle: number;
  baseDays: number;
  exceedDays: number;
  termTotalDays: number;
  termElapsedDays: number;
  termProgressPercent: number;
  daysRemaining: number;
  originalDueDate: string | null;
  activeDueDate: string | null;
  renewalCount: number;
  hasInterestPaidWithoutRenewal: boolean;
  principalPaidPercent: number;
  baseInterest: number;
  exceedInterest: number;
  unpaidBaseInterest: number;
  unpaidPenaltyInterest: number;
  unpaidSC: number;
  unpaidRenewal: number;
  totalInterest: number;
  totalAmountToPay: number;
  totalPaid: number;
  principalPaid: number;
  interestPaid: number;
  penaltyPaid: number;
  serviceChargePaid: number;
  renewalPaid: number;
  pendingUnverifiedTotal: number;
  waivedAmount: number;
  outstandingAmount: number;
  principalOutstanding: number;
  effectiveInterestRate: number;
  effectivePenaltyRate: number;
  interestSegments: InterestSegment[];
  isOverdue: boolean;
  isServiceChargePaid: boolean;
  isRenewalChargePaid: boolean;
}

/**
 * Resolves the active rate set for a specific AD timestamp from an organization's
 * `rateHistory[]`, falling back to `fallbackRates` for dates prior to the earliest
 * revision (preserving 100% backwards compatibility with existing historical loans).
 */
export function resolveEffectiveRates(
  targetDate: Date | string,
  rateHistory: RateRevisionLike[] | undefined,
  fallbackRates: {
    interestRate?: number;
    penaltyRate?: number;
    serviceChargeRate?: number;
    renewalChargeRate?: number;
  } = {}
): {
  interestRate: number;
  penaltyRate: number;
  serviceChargeRate: number;
  renewalChargeRate: number;
} {
  const base = {
    interestRate:
      fallbackRates.interestRate !== undefined && fallbackRates.interestRate !== null
        ? Number(fallbackRates.interestRate)
        : DEFAULT_INTEREST_RATE,
    penaltyRate:
      fallbackRates.penaltyRate !== undefined && fallbackRates.penaltyRate !== null
        ? Number(fallbackRates.penaltyRate)
        : DEFAULT_PENALTY_RATE,
    serviceChargeRate:
      fallbackRates.serviceChargeRate !== undefined && fallbackRates.serviceChargeRate !== null
        ? Number(fallbackRates.serviceChargeRate)
        : DEFAULT_SERVICE_CHARGE_RATE,
    renewalChargeRate:
      fallbackRates.renewalChargeRate !== undefined && fallbackRates.renewalChargeRate !== null
        ? Number(fallbackRates.renewalChargeRate)
        : DEFAULT_RENEWAL_CHARGE_RATE,
  };

  if (!rateHistory || rateHistory.length === 0) return base;

  const targetMs = new Date(targetDate).getTime();
  if (Number.isNaN(targetMs)) return base;

  const sorted = [...rateHistory]
    .filter((r) => !Number.isNaN(new Date(r.effectiveFrom).getTime()))
    .sort((a, b) => new Date(a.effectiveFrom).getTime() - new Date(b.effectiveFrom).getTime());

  let active: RateRevisionLike | null = null;
  for (const rev of sorted) {
    if (new Date(rev.effectiveFrom).getTime() <= targetMs) {
      active = rev;
    } else {
      break;
    }
  }

  if (!active) return base;

  return {
    interestRate: Number(active.interestRate),
    penaltyRate: Number(active.penaltyRate),
    serviceChargeRate: Number(active.serviceChargeRate),
    renewalChargeRate: Number(active.renewalChargeRate),
  };
}

/**
 * Single Source of Truth for dynamic loan interest, penalty, fee, and payoff calculation.
 *
 * Guarantees:
 * 1. Only VERIFIED payments (`p.verified === true`) reduce principal or settle debt.
 * 2. Exact piecewise cumulative rate transitions across `rateHistory[]` effective dates
 *    (supports late/backdated rate entries and multiple rate revisions over a loan's life).
 * 3. Closed (`COMPLETED`) loans clamp strictly to `completedAt` and NEVER accrue interest
 *    or show pending dues after their settlement date (even on future-dated report queries
 *    or later backdated rate revisions).
 * 4. Calendar days are computed strictly in Nepal Time (UTC+05:45).
 */
export function calculateLoanStats(
  loan: LoanLike,
  forceEndDate?: Date | string,
  options?: {
    defaultRenewalPeriod?: number;
    rateHistory?: RateRevisionLike[];
  }
): LoanStats {
  const defaultPeriod = options?.defaultRenewalPeriod ?? DEFAULT_LOAN_PERIOD_DAYS;
  const calculationDate = forceEndDate ? new Date(forceEndDate) : new Date();
  const principalAmount = Math.max(0, Number(loan.principalAmount) || 0);
  const serviceChargeAmount = Math.max(0, Number(loan.serviceChargeAmount) || 0);
  const waivedAmount = Math.max(
    0,
    Number(loan.settledSnapshot?.waivedAmount ?? loan.waivedAmount) || 0
  );

  const fallbackRates = {
    interestRate:
      loan.interestRate !== undefined && loan.interestRate !== null
        ? Number(loan.interestRate)
        : DEFAULT_INTEREST_RATE,
    penaltyRate:
      loan.penaltyRate !== undefined && loan.penaltyRate !== null
        ? Number(loan.penaltyRate)
        : DEFAULT_PENALTY_RATE,
    serviceChargeRate:
      loan.serviceCharge !== undefined && loan.serviceCharge !== null
        ? Number(loan.serviceCharge)
        : DEFAULT_SERVICE_CHARGE_RATE,
  };

  // Filter rateHistory: custom-rate loans opt out; completed loans ignore revisions entered AFTER closure!
  const lockedAtMs = loan.settledSnapshot?.lockedAt
    ? new Date(loan.settledSnapshot.lockedAt).getTime()
    : loan.status === "COMPLETED" && loan.completedAt
      ? new Date(loan.completedAt).getTime()
      : null;

  const applicableRates: RateRevisionLike[] = loan.useCustomRates
    ? []
    : (options?.rateHistory || [])
        .filter((r) => {
          const effMs = new Date(r.effectiveFrom).getTime();
          if (Number.isNaN(effMs)) return false;
          if (lockedAtMs !== null && r.createdAt) {
            const createdMs = new Date(r.createdAt).getTime();
            if (!Number.isNaN(createdMs) && createdMs > lockedAtMs) {
              return false;
            }
          }
          return true;
        })
        .sort((a, b) => new Date(a.effectiveFrom).getTime() - new Date(b.effectiveFrom).getTime());

  // Determine exact effective end date (CRITICAL: clamp COMPLETED loans to completedAt!)
  const completedDate = loan.completedAt ? new Date(loan.completedAt) : null;
  const isCompletedByCalcDate =
    loan.status === "COMPLETED" &&
    completedDate !== null &&
    !Number.isNaN(completedDate.getTime()) &&
    calculationDate.getTime() >= completedDate.getTime();

  const effectiveCutoffDate =
    loan.status === "COMPLETED" && completedDate && !Number.isNaN(completedDate.getTime())
      ? new Date(Math.min(calculationDate.getTime(), completedDate.getTime()))
      : loan.status === "DELETED" && loan.deletedAt
        ? new Date(Math.min(calculationDate.getTime(), new Date(loan.deletedAt).getTime()))
        : calculationDate;

  const allPayments = (loan.payments || []).filter(
    (p) => new Date(p.date).getTime() <= calculationDate.getTime()
  );

  // Only verified payments count toward paid balances & principal reduction
  const verifiedPayments = allPayments.filter((p) => p.verified === true);
  const pendingUnverifiedTotal = allPayments
    .filter((p) => p.verified !== true)
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const filteredRenewals = (loan.renewalHistory || []).filter(
    (r) => new Date(r.date).getTime() <= effectiveCutoffDate.getTime()
  );

  const sumType = (type: LoanPaymentType) =>
    verifiedPayments
      .filter((p) => p.type === type)
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const principalPaid = sumType("PRINCIPAL");
  const interestPaid = sumType("INTEREST");
  const penaltyPaid = sumType("PENALTY");
  const serviceChargePaid = sumType("SERVICE_CHARGE");
  const renewalPaid = sumType("RENEWAL");

  const totalPaid = verifiedPayments
    .filter((p) => p.type !== "ADVANCE" && p.type !== "ORGANIZATION")
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const historicalInvoicedRenewal = filteredRenewals.reduce(
    (sum, r) => sum + (Number(r.renewalAmount) || 0),
    0
  );
  const invoicedRenewal =
    filteredRenewals.length > 0
      ? historicalInvoicedRenewal
      : Math.max(0, Number(loan.renewalAmount) || 0);

  const unpaidSC = Math.max(0, serviceChargeAmount - serviceChargePaid);
  const unpaidRenewal = Math.max(0, invoicedRenewal - renewalPaid);
  const principalOutstanding = Math.max(0, principalAmount - principalPaid);
  const principalPaidPercent =
    principalAmount > 0 ? Math.min(100, Math.round((principalPaid / principalAmount) * 100)) : 0;

  const currentRatesAtCalc = resolveEffectiveRates(
    effectiveCutoffDate,
    applicableRates,
    fallbackRates
  );

  if (
    !loan.activatedAt ||
    loan.status === "PENDING" ||
    loan.status === "APPROVED" ||
    loan.status === "REJECTED"
  ) {
    const outstandingAmount = Math.ceil(principalOutstanding + unpaidSC + unpaidRenewal);
    return {
      totalDays: 0,
      daysSinceLastEvent: 0,
      daysSinceActivation: 0,
      daysSinceLastRenewal: null,
      lastRenewalDate: null,
      daysInCurrentCycle: 0,
      baseDays: 0,
      exceedDays: 0,
      termTotalDays: defaultPeriod,
      termElapsedDays: 0,
      termProgressPercent: 0,
      daysRemaining: defaultPeriod,
      originalDueDate: loan.dueDate ? new Date(loan.dueDate).toISOString() : null,
      activeDueDate: loan.dueDate ? new Date(loan.dueDate).toISOString() : null,
      renewalCount: loan.renewalCount || 0,
      hasInterestPaidWithoutRenewal: false,
      principalPaidPercent,
      baseInterest: 0,
      exceedInterest: 0,
      unpaidBaseInterest: 0,
      unpaidPenaltyInterest: 0,
      unpaidSC,
      unpaidRenewal,
      totalInterest: 0,
      totalAmountToPay: Math.ceil(totalPaid + outstandingAmount),
      totalPaid,
      principalPaid,
      interestPaid,
      penaltyPaid,
      serviceChargePaid,
      renewalPaid,
      pendingUnverifiedTotal,
      waivedAmount: 0,
      outstandingAmount,
      principalOutstanding,
      effectiveInterestRate: currentRatesAtCalc.interestRate,
      effectivePenaltyRate: currentRatesAtCalc.penaltyRate,
      interestSegments: [],
      isOverdue: false,
      isServiceChargePaid: serviceChargePaid >= serviceChargeAmount,
      isRenewalChargePaid: invoicedRenewal > 0 ? renewalPaid >= invoicedRenewal : true,
    };
  }

  const activatedDate = new Date(loan.activatedAt);

  if (effectiveCutoffDate.getTime() < activatedDate.getTime()) {
    const outstandingAmount = Math.ceil(principalAmount + serviceChargeAmount);
    return {
      totalDays: 0,
      daysSinceLastEvent: 0,
      daysSinceActivation: 0,
      daysSinceLastRenewal: null,
      lastRenewalDate: null,
      daysInCurrentCycle: 0,
      baseDays: 0,
      exceedDays: 0,
      termTotalDays: defaultPeriod,
      termElapsedDays: 0,
      termProgressPercent: 0,
      daysRemaining: defaultPeriod,
      originalDueDate: loan.dueDate ? new Date(loan.dueDate).toISOString() : null,
      activeDueDate: loan.dueDate ? new Date(loan.dueDate).toISOString() : null,
      renewalCount: loan.renewalCount || 0,
      hasInterestPaidWithoutRenewal: false,
      principalPaidPercent: 0,
      baseInterest: 0,
      exceedInterest: 0,
      unpaidBaseInterest: 0,
      unpaidPenaltyInterest: 0,
      unpaidSC: serviceChargeAmount,
      unpaidRenewal: 0,
      totalInterest: 0,
      totalAmountToPay: outstandingAmount,
      totalPaid: 0,
      principalPaid: 0,
      interestPaid: 0,
      penaltyPaid: 0,
      serviceChargePaid: 0,
      renewalPaid: 0,
      pendingUnverifiedTotal: 0,
      waivedAmount: 0,
      outstandingAmount,
      principalOutstanding: principalAmount,
      effectiveInterestRate: currentRatesAtCalc.interestRate,
      effectivePenaltyRate: currentRatesAtCalc.penaltyRate,
      interestSegments: [],
      isOverdue: false,
      isServiceChargePaid: serviceChargeAmount === 0,
      isRenewalChargePaid: true,
    };
  }

  const finalEndDate = effectiveCutoffDate;

  // Build unified chronological timeline: PRINCIPAL payments + RENEWALS + RATE_CHANGES
  type TimelineEvent =
    | { date: Date; order: number; type: "PRINCIPAL"; amount: number }
    | { date: Date; order: number; type: "RENEWAL"; newDueDate?: Date }
    | { date: Date; order: number; type: "RATE_CHANGE"; interestRate: number; penaltyRate: number };

  const timelineEvents: TimelineEvent[] = [
    ...verifiedPayments
      .filter((p) => p.type === "PRINCIPAL")
      .map((p) => ({
        date: new Date(p.date),
        order: 2,
        type: "PRINCIPAL" as const,
        amount: Number(p.amount) || 0,
      })),
    ...filteredRenewals.map((r) => ({
      date: new Date(r.date),
      order: 1,
      type: "RENEWAL" as const,
      newDueDate: r.newDueDate ? new Date(r.newDueDate) : undefined,
    })),
    ...applicableRates
      .filter((r) => {
        const ms = new Date(r.effectiveFrom).getTime();
        return ms > activatedDate.getTime() && ms < finalEndDate.getTime();
      })
      .map((r) => ({
        date: new Date(r.effectiveFrom),
        order: 0,
        type: "RATE_CHANGE" as const,
        interestRate: Number(r.interestRate),
        penaltyRate: Number(r.penaltyRate),
      })),
  ].sort((a, b) => {
    const diff = a.date.getTime() - b.date.getTime();
    return diff !== 0 ? diff : a.order - b.order;
  });

  // Determine initial deadline (before renewals)
  const firstRenewalPrevDue =
    filteredRenewals.length > 0 && filteredRenewals[0].prevDueDate
      ? new Date(filteredRenewals[0].prevDueDate)
      : null;

  const initialDueDate =
    loan.dueDate && (loan.renewalCount || 0) === 0 && filteredRenewals.length === 0
      ? new Date(loan.dueDate)
      : firstRenewalPrevDue ||
        new Date(activatedDate.getTime() + defaultPeriod * 24 * 60 * 60 * 1000);
  let currentDeadline = initialDueDate;

  // Starting rates on activatedDate (handles late-entry backdated revisions automatically!)
  const startRates = resolveEffectiveRates(activatedDate, applicableRates, fallbackRates);
  let activeInterestRate = startRates.interestRate;
  let activePenaltyRate = startRates.penaltyRate;

  let currentPrincipal = principalAmount;
  let lastDate = activatedDate;
  let exactBaseInterest = 0;
  let exactExceedInterest = 0;
  let baseDaysTotal = 0;
  let exceedDaysTotal = 0;
  const interestSegments: InterestSegment[] = [];

  const accumulatePeriod = (start: Date, end: Date, principal: number, deadline: Date) => {
    if (start.getTime() >= end.getTime() || principal <= 0) return;

    if (end.getTime() <= deadline.getTime()) {
      const days = Math.max(0, getNepaliCalendarDays(start, end));
      if (days > 0) {
        const amt = (principal * activeInterestRate * days) / (DAYS_IN_YEAR * 100);
        baseDaysTotal += days;
        exactBaseInterest += amt;
        interestSegments.push({
          fromDate: start.toISOString(),
          toDate: end.toISOString(),
          days,
          principal,
          rate: activeInterestRate,
          isPenalty: false,
          interestExact: amt,
        });
      }
    } else if (start.getTime() >= deadline.getTime()) {
      const days = Math.max(0, getNepaliCalendarDays(start, end));
      if (days > 0) {
        const amt = (principal * activePenaltyRate * days) / (DAYS_IN_YEAR * 100);
        exceedDaysTotal += days;
        exactExceedInterest += amt;
        interestSegments.push({
          fromDate: start.toISOString(),
          toDate: end.toISOString(),
          days,
          principal,
          rate: activePenaltyRate,
          isPenalty: true,
          interestExact: amt,
        });
      }
    } else {
      const bDays = Math.max(0, getNepaliCalendarDays(start, deadline));
      const eDays = Math.max(0, getNepaliCalendarDays(deadline, end));
      if (bDays > 0) {
        const bAmt = (principal * activeInterestRate * bDays) / (DAYS_IN_YEAR * 100);
        baseDaysTotal += bDays;
        exactBaseInterest += bAmt;
        interestSegments.push({
          fromDate: start.toISOString(),
          toDate: deadline.toISOString(),
          days: bDays,
          principal,
          rate: activeInterestRate,
          isPenalty: false,
          interestExact: bAmt,
        });
      }
      if (eDays > 0) {
        const eAmt = (principal * activePenaltyRate * eDays) / (DAYS_IN_YEAR * 100);
        exceedDaysTotal += eDays;
        exactExceedInterest += eAmt;
        interestSegments.push({
          fromDate: deadline.toISOString(),
          toDate: end.toISOString(),
          days: eDays,
          principal,
          rate: activePenaltyRate,
          isPenalty: true,
          interestExact: eAmt,
        });
      }
    }
  };

  for (const event of timelineEvents) {
    const clampedMs = Math.max(
      lastDate.getTime(),
      Math.min(event.date.getTime(), finalEndDate.getTime())
    );
    const eventDate = new Date(clampedMs);

    if (eventDate.getTime() > lastDate.getTime()) {
      accumulatePeriod(lastDate, eventDate, currentPrincipal, currentDeadline);
      lastDate = eventDate;
    }

    if (event.type === "PRINCIPAL") {
      currentPrincipal = Math.max(0, currentPrincipal - event.amount);
    } else if (event.type === "RENEWAL" && event.newDueDate) {
      currentDeadline = event.newDueDate;
    } else if (event.type === "RATE_CHANGE") {
      activeInterestRate = event.interestRate;
      activePenaltyRate = event.penaltyRate;
    }
  }

  if (lastDate.getTime() < finalEndDate.getTime()) {
    accumulatePeriod(lastDate, finalEndDate, currentPrincipal, currentDeadline);
  }

  const baseInterest = Math.ceil(exactBaseInterest);
  const exceedInterest = Math.ceil(exactExceedInterest);
  const totalInterest = baseInterest + exceedInterest;

  let unpaidBaseInterest = Math.max(0, baseInterest - interestPaid);
  let unpaidPenaltyInterest = Math.max(0, exceedInterest - penaltyPaid);
  let finalUnpaidSC = unpaidSC;
  let finalUnpaidRenewal = unpaidRenewal;
  let finalPrincipalOutstanding = principalOutstanding;

  // CRITICAL GUARANTEE: If the loan is fully COMPLETED on or before calculationDate,
  // zero pending amount can EVER exist after the settlement date!
  if (isCompletedByCalcDate) {
    finalPrincipalOutstanding = 0;
    unpaidBaseInterest = 0;
    unpaidPenaltyInterest = 0;
    finalUnpaidSC = 0;
    finalUnpaidRenewal = 0;
  } else if (waivedAmount > 0) {
    // Apply any recorded waiver against unpaid interest/fees
    let remWaiver = waivedAmount;
    const wPen = Math.min(remWaiver, unpaidPenaltyInterest);
    unpaidPenaltyInterest -= wPen;
    remWaiver -= wPen;
    const wInt = Math.min(remWaiver, unpaidBaseInterest);
    unpaidBaseInterest -= wInt;
    remWaiver -= wInt;
    const wSC = Math.min(remWaiver, finalUnpaidSC);
    finalUnpaidSC -= wSC;
    remWaiver -= wSC;
    const wRen = Math.min(remWaiver, finalUnpaidRenewal);
    finalUnpaidRenewal -= wRen;
  }

  const outstandingAmount = isCompletedByCalcDate
    ? 0
    : Math.ceil(
        finalPrincipalOutstanding +
          unpaidBaseInterest +
          unpaidPenaltyInterest +
          finalUnpaidSC +
          finalUnpaidRenewal
      );

  const totalAmountToPay = Math.ceil(totalPaid + outstandingAmount);

  const lastSettlementEventDate = verifiedPayments
    .filter((p) => p.type === "PRINCIPAL" || p.type === "INTEREST")
    .reduce<Date>((latest, p) => {
      const d = new Date(p.date);
      return d.getTime() > latest.getTime() ? d : latest;
    }, activatedDate);
  const daysSinceLastEvent = Math.max(0, getNepaliCalendarDays(lastSettlementEventDate, finalEndDate));

  const activeDueDate = loan.dueDate ? new Date(loan.dueDate) : currentDeadline;
  const termTotalDays = Math.max(1, getNepaliCalendarDays(activatedDate, activeDueDate));
  const termElapsedDays = Math.max(0, getNepaliCalendarDays(activatedDate, finalEndDate));
  const termProgressPercent = Math.min(100, Math.round((termElapsedDays / termTotalDays) * 100));
  const daysRemaining = isCompletedByCalcDate
    ? 0
    : getNepaliCalendarDays(finalEndDate, activeDueDate);
  const effectiveRenewalCount = Math.max(loan.renewalCount || 0, filteredRenewals.length);
  const latestRenewalEntry =
    filteredRenewals.length > 0
      ? filteredRenewals.reduce((latest, r) =>
          new Date(r.date).getTime() > new Date(latest.date).getTime() ? r : latest
        )
      : null;
  const lastRenewalDate = latestRenewalEntry ? new Date(latestRenewalEntry.date) : null;
  const daysSinceActivation = termElapsedDays;
  const daysSinceLastRenewal = lastRenewalDate
    ? Math.max(0, getNepaliCalendarDays(lastRenewalDate, finalEndDate))
    : null;
  const daysInCurrentCycle =
    daysSinceLastRenewal !== null ? daysSinceLastRenewal : daysSinceActivation;
  const hasInterestPaidWithoutRenewal =
    !isCompletedByCalcDate && interestPaid > 0 && effectiveRenewalCount === 0;
  // Strict Nepal calendar-day overdue rule: borrower has the full due date (until 23:59:59 NPT)
  // before a loan is marked OVERDUE.
  const isOverdue =
    !isCompletedByCalcDate &&
    loan.status !== "COMPLETED" &&
    loan.status !== "DELETED" &&
    finalPrincipalOutstanding > 0 &&
    getNepaliCalendarDays(activeDueDate, finalEndDate) > 0;

  return {
    totalDays: baseDaysTotal + exceedDaysTotal,
    daysSinceLastEvent,
    daysSinceActivation,
    daysSinceLastRenewal,
    lastRenewalDate: lastRenewalDate ? lastRenewalDate.toISOString() : null,
    daysInCurrentCycle,
    baseDays: baseDaysTotal,
    exceedDays: exceedDaysTotal,
    termTotalDays,
    termElapsedDays,
    termProgressPercent,
    daysRemaining,
    originalDueDate: initialDueDate.toISOString(),
    activeDueDate: activeDueDate.toISOString(),
    renewalCount: effectiveRenewalCount,
    hasInterestPaidWithoutRenewal,
    principalPaidPercent: isCompletedByCalcDate ? 100 : principalPaidPercent,
    baseInterest,
    exceedInterest,
    unpaidBaseInterest,
    unpaidPenaltyInterest,
    unpaidSC: finalUnpaidSC,
    unpaidRenewal: finalUnpaidRenewal,
    totalInterest,
    totalAmountToPay,
    totalPaid,
    principalPaid,
    interestPaid,
    penaltyPaid,
    serviceChargePaid,
    renewalPaid,
    pendingUnverifiedTotal,
    waivedAmount,
    outstandingAmount,
    principalOutstanding: finalPrincipalOutstanding,
    effectiveInterestRate: activeInterestRate,
    effectivePenaltyRate: activePenaltyRate,
    interestSegments,
    isOverdue,
    isServiceChargePaid: isCompletedByCalcDate || serviceChargePaid >= serviceChargeAmount,
    isRenewalChargePaid:
      isCompletedByCalcDate || (invoicedRenewal > 0 ? renewalPaid >= invoicedRenewal : true),
  };
}

export interface SettlementAllocations {
  SERVICE_CHARGE: number;
  RENEWAL: number;
  PENALTY: number;
  INTEREST: number;
  PRINCIPAL: number;
  ADVANCE: number;
  ORGANIZATION: number;
}

export function allocateSettlementFunds(params: {
  cashDeposit: number;
  advanceToConsume: number;
  stats: LoanStats;
  newRenewalFee?: number;
  waivedAmount?: number;
  surplusTarget?: "ADVANCE" | "ORGANIZATION";
}): SettlementAllocations {
  let remaining =
    Math.max(0, Number(params.cashDeposit) || 0) +
    Math.max(0, Number(params.advanceToConsume) || 0);

  // Reduce interest/fee targets by approved waiver first
  let remWaiver = Math.max(0, Number(params.waivedAmount) || 0);
  const afterWaiver = (due: number) => {
    const w = Math.min(remWaiver, Math.max(0, due));
    remWaiver -= w;
    return Math.max(0, due - w);
  };

  const targetPen = afterWaiver(params.stats.unpaidPenaltyInterest);
  const targetInt = afterWaiver(params.stats.unpaidBaseInterest);
  const targetSC = afterWaiver(params.stats.unpaidSC);
  const targetRen = afterWaiver(
    params.stats.unpaidRenewal + Math.max(0, Number(params.newRenewalFee) || 0)
  );

  const alloc: SettlementAllocations = {
    SERVICE_CHARGE: 0,
    RENEWAL: 0,
    PENALTY: 0,
    INTEREST: 0,
    PRINCIPAL: 0,
    ADVANCE: 0,
    ORGANIZATION: 0,
  };

  const take = (due: number) => {
    const paid = Math.min(remaining, Math.max(0, due));
    remaining = Math.max(0, remaining - paid);
    return paid;
  };

  alloc.SERVICE_CHARGE = take(targetSC);
  alloc.RENEWAL = take(targetRen);
  alloc.PENALTY = take(targetPen);
  alloc.INTEREST = take(targetInt);
  alloc.PRINCIPAL = take(params.stats.principalOutstanding);

  if (remaining > 0) {
    if (params.surplusTarget === "ORGANIZATION") {
      alloc.ORGANIZATION = remaining;
    } else {
      alloc.ADVANCE = remaining;
    }
  }

  return alloc;
}

export function isLoanSettledComplete(
  stats: LoanStats,
  applied: Partial<SettlementAllocations>,
  newRenewalFee = 0,
  waivedAmount = 0
): boolean {
  const remPrincipal = Math.max(0, stats.principalOutstanding - (applied.PRINCIPAL || 0));
  const remExtras =
    Math.max(0, stats.unpaidBaseInterest - (applied.INTEREST || 0)) +
    Math.max(0, stats.unpaidPenaltyInterest - (applied.PENALTY || 0)) +
    Math.max(0, stats.unpaidSC - (applied.SERVICE_CHARGE || 0)) +
    Math.max(0, stats.unpaidRenewal + Math.max(0, newRenewalFee) - (applied.RENEWAL || 0));

  return remPrincipal <= 0 && Math.max(0, remExtras - Math.max(0, waivedAmount)) <= 0;
}

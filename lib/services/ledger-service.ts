import mongoose from "mongoose";
import connectDB from "@/lib/db";
import BankLedger, { type IBankLedger } from "@/lib/models/BankLedger";
import Deposit from "@/lib/models/Deposit";
import Aggregation from "@/lib/models/Aggregation";
import Loan from "@/lib/models/Loan";
import Organization from "@/lib/models/Organization";
import {
  compareNepaliMonths,
  escapeRegex,
  getCurrentNepaliDate,
  getNepaliMonthEndAd,
  getNepaliMonthStartAd,
  getNextNepaliMonth,
  getPreviousNepaliMonth,
  parseNepaliMonth,
} from "@/lib/domain/nepali-date";
import { calculateBankLedgerClosing } from "@/lib/domain/ledger-math";

const MAX_RECONCILE_MONTHS = 240;

export async function getLedgerEndMonth(organizationId: string): Promise<string> {
  const current = getCurrentNepaliDate();
  let maxMonthStr = `${current.monthName} ${current.year}`;

  const ledgers = await BankLedger.find({ organizationId: new mongoose.Types.ObjectId(organizationId) })
    .select("month")
    .lean();

  for (const l of ledgers) {
    if (l.month && compareNepaliMonths(l.month, maxMonthStr) > 0) {
      maxMonthStr = l.month;
    }
  }
  return maxMonthStr;
}

/**
 * O(1) fast ledger read — NEVER triggers a cascading full-history write loop on read!
 * If the target month ledger does not exist yet, it atomically upserts one initialized
 * from the previous month's closing balance (or baseline opening balance).
 */
export async function getBankLedgerFast(organizationId: string, month: string) {
  await connectDB();
  const parsed = parseNepaliMonth(month);
  if (!parsed.valid) {
    throw new Error(`Invalid Nepali month: "${month}"`);
  }
  const normalizedMonth = parsed.normalized;
  const orgIdObj = new mongoose.Types.ObjectId(organizationId);

  const existing = await BankLedger.findOne({
    organizationId: orgIdObj,
    month: normalizedMonth,
  }).lean();

  if (existing) {
    return existing;
  }

  // Compute initial opening balance without rewriting past months
  const prevMonthStr = getPreviousNepaliMonth(normalizedMonth);
  const [prevLedger, org] = await Promise.all([
    BankLedger.findOne({ organizationId: orgIdObj, month: prevMonthStr })
      .select("closingBalance")
      .lean(),
    Organization.findById(orgIdObj).select("financials").lean(),
  ]);

  let openingBalance = prevLedger ? prevLedger.closingBalance : 0;
  const baselineMonthStr =
    org?.financials?.initialOpeningMonth && org?.financials?.initialOpeningYear
      ? `${org.financials.initialOpeningMonth} ${org.financials.initialOpeningYear}`
      : "";

  const isBaseline = baselineMonthStr === normalizedMonth;
  if (!prevLedger && isBaseline) {
    openingBalance = org?.financials?.initialOpeningBalance || 0;
  }

  // Atomic upsert eliminates E11000 duplicate-key races under concurrent requests
  const created = await BankLedger.findOneAndUpdate(
    { organizationId: orgIdObj, month: normalizedMonth },
    {
      $setOnInsert: {
        organizationId: orgIdObj,
        month: normalizedMonth,
        openingBalance,
        closingBalance: openingBalance,
        bankInterest: 0,
        bankCharges: isBaseline ? org?.financials?.initialBankCharges || 0 : 0,
        manualBankCharges: isBaseline ? org?.financials?.initialBankCharges || 0 : 0,
        totalDeposits: 0,
        totalLoanDisbursed: 0,
        totalLoanRepaid: 0,
        totalExpenditure: isBaseline ? org?.financials?.initialExpenditure || 0 : 0,
      },
    },
    { upsert: true, new: true }
  ).lean();

  return created;
}

async function reconcileSingleMonth(
  orgIdObj: mongoose.Types.ObjectId,
  month: string,
  orgFinancials: {
    initialOpeningMonth?: string;
    initialOpeningYear?: number;
    initialOpeningBalance?: number;
    initialBankCharges?: number;
    initialExpenditure?: number;
  }
) {
  const target = parseNepaliMonth(month);
  if (!target.valid) {
    throw new Error(`Invalid Nepali month during reconciliation: "${month}"`);
  }

  const normalizedMonth = target.normalized;
  const startDate = getNepaliMonthStartAd(target.year, target.month);
  const endDate = getNepaliMonthEndAd(target.year, target.month);
  const monthExactRegex = new RegExp(`^${escapeRegex(normalizedMonth)}$`, "i");

  const [depositsAgg, instAgg, loansDisbursedAgg, loansRepaidAgg, loanChargesAgg, prevLedger] =
    await Promise.all([
      Deposit.aggregate([
        {
          $match: {
            organizationId: orgIdObj,
            status: "APPROVED",
            month: { $regex: monthExactRegex },
          },
        },
        {
          $group: {
            _id: null,
            total: {
              $sum: {
                $subtract: [
                  {
                    $add: [
                      { $ifNull: ["$amount", 0] },
                      { $ifNull: ["$advancedPayment", 0] },
                      { $ifNull: ["$fineApplied", 0] },
                    ],
                  },
                  { $ifNull: ["$creditUsed", 0] },
                ],
              },
            },
          },
        },
      ]),
      Aggregation.aggregate([
        {
          $match: {
            organizationId: orgIdObj,
            month: { $regex: monthExactRegex },
            type: { $ne: "ADVANCE" },
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
      Loan.aggregate([
        {
          $match: {
            organizationId: orgIdObj,
            status: { $in: ["ACTIVE", "COMPLETED", "OVERDUE"] },
            activatedAt: { $gte: startDate, $lte: endDate },
            isOutflowRecorded: { $ne: false },
          },
        },
        { $group: { _id: null, total: { $sum: "$principalAmount" } } },
      ]),
      // CRITICAL FIX: Exclude DELETED and REJECTED loans from totalLoanRepaid!
      Loan.aggregate([
        {
          $match: {
            organizationId: orgIdObj,
            status: { $nin: ["DELETED", "REJECTED"] },
          },
        },
        { $unwind: "$payments" },
        {
          $match: {
            "payments.verified": true,
            "payments.excludeFromLedger": { $ne: true },
            "payments.date": { $gte: startDate, $lte: endDate },
            "payments.type": { $ne: "ORGANIZATION" },
          },
        },
        { $group: { _id: null, total: { $sum: "$payments.amount" } } },
      ]),
      Loan.aggregate([
        {
          $match: {
            organizationId: orgIdObj,
            status: { $in: ["ACTIVE", "COMPLETED", "OVERDUE"] },
            activatedAt: { $gte: startDate, $lte: endDate },
            isOutflowRecorded: { $ne: false },
          },
        },
        { $group: { _id: null, total: { $sum: "$bankCharge" } } },
      ]),
      BankLedger.findOne({
        organizationId: orgIdObj,
        month: getPreviousNepaliMonth(normalizedMonth),
      })
        .select("closingBalance")
        .lean(),
    ]);

  const totalDeposits = (depositsAgg[0]?.total || 0) + (instAgg[0]?.total || 0);
  const totalLoanDisbursed = loansDisbursedAgg[0]?.total || 0;
  const totalLoanRepaid = loansRepaidAgg[0]?.total || 0;
  const totalLoanBankCharges = loanChargesAgg[0]?.total || 0;

  const baselineMonthStr =
    orgFinancials?.initialOpeningMonth && orgFinancials?.initialOpeningYear
      ? `${orgFinancials.initialOpeningMonth} ${orgFinancials.initialOpeningYear}`
      : "";
  const isBaseline = baselineMonthStr === normalizedMonth;

  const existing = (await BankLedger.findOne({
    organizationId: orgIdObj,
    month: normalizedMonth,
  }).lean()) as IBankLedger | null;

  const openingBalance = isBaseline
    ? orgFinancials?.initialOpeningBalance || 0
    : prevLedger
      ? prevLedger.closingBalance
      : 0;

  // Avoid double-counting legacy loan bank charges when manualBankCharges is missing
  const manualBankCharges = isBaseline
    ? orgFinancials?.initialBankCharges || 0
    : typeof existing?.manualBankCharges === "number"
      ? existing.manualBankCharges
      : Math.max(0, (existing?.bankCharges || 0) - totalLoanBankCharges);

  const bankCharges = manualBankCharges + totalLoanBankCharges;
  const totalExpenditure = isBaseline
    ? orgFinancials?.initialExpenditure || 0
    : existing?.totalExpenditure || 0;
  const bankInterest = existing?.bankInterest || 0;

  const calc = calculateBankLedgerClosing({
    openingBalance,
    totalDeposits,
    totalLoanRepaid,
    bankInterest,
    totalLoanDisbursed,
    bankCharges,
    totalExpenditure,
    isBaselineMonth: isBaseline,
    initialBankCharges: orgFinancials?.initialBankCharges || 0,
    initialExpenditure: orgFinancials?.initialExpenditure || 0,
  });

  await BankLedger.findOneAndUpdate(
    { organizationId: orgIdObj, month: normalizedMonth },
    {
      $set: {
        openingBalance: calc.openingBalance,
        totalDeposits,
        totalLoanDisbursed,
        totalLoanRepaid,
        manualBankCharges,
        bankCharges,
        totalExpenditure,
        bankInterest,
        closingBalance: calc.closingBalance,
      },
    },
    { upsert: true, new: true }
  );

  return {
    totalDeposits,
    totalLoanDisbursed,
    totalLoanRepaid,
    closingBalance: calc.closingBalance,
  };
}

/**
 * Event-driven incremental reconciliation: starts from `startMonthStr` (or baseline
 * if `fullFromBaseline` is true) and cascades forward through `endMonth`.
 */
export async function reconcileFromMonth(
  organizationId: string,
  startMonthStr?: string,
  options?: { fullFromBaseline?: boolean }
) {
  await connectDB();
  const orgIdObj = new mongoose.Types.ObjectId(organizationId);
  const org = await Organization.findById(orgIdObj).select("financials").lean();
  if (!org) {
    return { success: false as const, error: "Organization not found" };
  }

  const baselineMonth = org.financials?.initialOpeningMonth;
  const baselineYear = org.financials?.initialOpeningYear;
  if (!baselineMonth || !baselineYear) {
    return { success: false as const, error: "Baseline financials not configured" };
  }

  const baselineMonthStr = `${baselineMonth} ${baselineYear}`;
  let currentMonth = baselineMonthStr;

  if (!options?.fullFromBaseline && startMonthStr) {
    const parsedStart = parseNepaliMonth(startMonthStr);
    if (parsedStart.valid && compareNepaliMonths(parsedStart.normalized, baselineMonthStr) >= 0) {
      // Only start incrementally if previous month already has a ledger; otherwise start at baseline
      const prevExists =
        parsedStart.normalized === baselineMonthStr ||
        Boolean(
          await BankLedger.exists({
            organizationId: orgIdObj,
            month: getPreviousNepaliMonth(parsedStart.normalized),
          })
        );
      if (prevExists) {
        currentMonth = parsedStart.normalized;
      }
    }
  }

  const endMonth = await getLedgerEndMonth(organizationId);
  let targetTotals = { totalDeposits: 0, totalLoanDisbursed: 0, totalLoanRepaid: 0, closingBalance: 0 };
  let iterations = 0;

  while (compareNepaliMonths(currentMonth, endMonth) <= 0 && iterations < MAX_RECONCILE_MONTHS) {
    const totals = await reconcileSingleMonth(orgIdObj, currentMonth, org.financials || {});
    if (!startMonthStr || currentMonth === parseNepaliMonth(startMonthStr).normalized) {
      targetTotals = totals;
    }
    const next = getNextNepaliMonth(currentMonth);
    if (!next || next === currentMonth) break;
    currentMonth = next;
    iterations++;
  }

  return { success: true as const, totals: targetTotals };
}

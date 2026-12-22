"use server";

import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/db";
import BankLedger from "@/lib/models/BankLedger";
import Loan from "@/lib/models/Loan";
import Organization from "@/lib/models/Organization";
import AdminAudit from "@/lib/models/AdminAudit";
import { requireOrgAdmin, requireSession, actionErrorResponse } from "@/lib/auth/guards";
import {
  getNepaliMonthEndAd,
  getNepaliMonthStartAd,
  parseNepaliMonth,
} from "@/lib/domain/nepali-date";
import { calculateBankLedgerClosing } from "@/lib/domain/ledger-math";
import {
  getBankLedgerFast,
  getLedgerEndMonth as getLedgerEndMonthSvc,
  reconcileFromMonth,
} from "@/lib/services/ledger-service";

export async function getOrganizationBaseline(organizationId: string) {
  try {
    const session = await requireSession();
    if (session.role !== "DEVELOPER" && session.organizationId !== organizationId) {
      return { success: false, error: "Forbidden: Cross-organization access denied." };
    }

    await connectDB();
    const org = await Organization.findById(organizationId).select("financials").lean();
    if (!org || !org.financials) {
      return { success: false, error: "No financials config found" };
    }

    return {
      success: true,
      baselineMonth: org.financials.initialOpeningMonth || "",
      baselineYear: org.financials.initialOpeningYear || 0,
      baselineBalance: org.financials.initialOpeningBalance || 0,
      initialBankCharges: org.financials.initialBankCharges || 0,
      initialExpenditure: org.financials.initialExpenditure || 0,
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * O(1) fast ledger read (no cascading write-on-read loop!).
 */
export async function getBankLedger(organizationId: string, month: string) {
  try {
    const session = await requireSession();
    if (session.role !== "DEVELOPER" && session.organizationId !== organizationId) {
      return { success: false, error: "Forbidden: Cross-organization access denied." };
    }

    const ledger = await getBankLedgerFast(organizationId, month);
    return { success: true, data: JSON.parse(JSON.stringify(ledger)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function updateBankLedger(
  id: string,
  data: {
    bankInterest?: number;
    bankCharges?: number;
    totalExpenditure?: number;
    openingBalance?: number;
    remarks?: string;
  }
) {
  try {
    await connectDB();
    const ledger = await BankLedger.findById(id);
    if (!ledger) {
      return { success: false, error: "Ledger not found" };
    }

    const { user, organizationId } = await requireOrgAdmin(ledger.organizationId.toString(), {
      allowSecondary: true,
      allowDeveloper: false,
    });

    const org = await Organization.findById(organizationId);
    const baselineMonthStr =
      org?.financials?.initialOpeningMonth && org?.financials?.initialOpeningYear
        ? `${org.financials.initialOpeningMonth} ${org.financials.initialOpeningYear}`
        : "";
    const isBaseline = baselineMonthStr === ledger.month;

    const previousValues = ledger.toObject();

    const safeNonNeg = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    };

    if (data.bankInterest !== undefined) ledger.bankInterest = safeNonNeg(data.bankInterest);
    if (data.openingBalance !== undefined && user.role === "ADMIN") {
      const n = Number(data.openingBalance);
      if (Number.isFinite(n)) ledger.openingBalance = n;
    }
    if (data.remarks !== undefined) ledger.remarks = String(data.remarks).slice(0, 500);

    if (isBaseline) {
      ledger.manualBankCharges = org?.financials?.initialBankCharges || 0;
      ledger.totalExpenditure = org?.financials?.initialExpenditure || 0;
    } else {
      if (data.bankCharges !== undefined) ledger.manualBankCharges = safeNonNeg(data.bankCharges);
      if (data.totalExpenditure !== undefined)
        ledger.totalExpenditure = safeNonNeg(data.totalExpenditure);
    }

    const target = parseNepaliMonth(ledger.month);
    const startDate = getNepaliMonthStartAd(target.year, target.month);
    const endDate = getNepaliMonthEndAd(target.year, target.month);

    const loanBankCharges = await Loan.aggregate([
      {
        $match: {
          organizationId: new mongoose.Types.ObjectId(organizationId),
          status: { $in: ["ACTIVE", "COMPLETED", "OVERDUE"] },
          activatedAt: { $gte: startDate, $lte: endDate },
          isOutflowRecorded: { $ne: false },
        },
      },
      { $group: { _id: null, total: { $sum: "$bankCharge" } } },
    ]);
    const totalLoanBankCharges = loanBankCharges[0]?.total || 0;

    const manualBankCharges =
      typeof ledger.manualBankCharges === "number" ? ledger.manualBankCharges : 0;
    ledger.manualBankCharges = manualBankCharges;
    ledger.bankCharges = manualBankCharges + totalLoanBankCharges;

    const calc = calculateBankLedgerClosing({
      openingBalance: ledger.openingBalance,
      totalDeposits: ledger.totalDeposits,
      totalLoanRepaid: ledger.totalLoanRepaid,
      bankInterest: ledger.bankInterest,
      totalLoanDisbursed: ledger.totalLoanDisbursed,
      bankCharges: ledger.bankCharges,
      totalExpenditure: ledger.totalExpenditure,
      isBaselineMonth: isBaseline,
      initialBankCharges: org?.financials?.initialBankCharges || 0,
      initialExpenditure: org?.financials?.initialExpenditure || 0,
    });
    ledger.closingBalance = calc.closingBalance;
    await ledger.save();

    if (org && org.financials && !org.financials.isFrameworkLocked) {
      org.financials.isFrameworkLocked = true;
      org.markModified("financials");
      await org.save();
    }

    await AdminAudit.create({
      adminId: user.id,
      organizationId,
      action: "UPDATE_BANK_LEDGER",
      previousValues,
      newValues: ledger.toObject(),
      status: "SUCCESS",
    });

    // Cascade closingBalance -> openingBalance for all downstream months
    await reconcileFromMonth(organizationId, ledger.month);

    try {
      revalidatePath("/dashboard/bank-ledger");
    } catch {
      // Non-request context
    }

    const updated = await BankLedger.findById(ledger._id).lean();
    return { success: true, data: JSON.parse(JSON.stringify(updated)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getLedgerEndMonth(organizationId: string): Promise<string> {
  await requireSession();
  return getLedgerEndMonthSvc(organizationId);
}

export async function reconcileMonthlyTotals(
  organizationId: string,
  month?: string,
  fullFromBaseline = false
) {
  try {
    await requireOrgAdmin(organizationId, { allowSecondary: true, allowDeveloper: true });
    const res = await reconcileFromMonth(organizationId, month, { fullFromBaseline });
    try {
      revalidatePath("/dashboard/bank-ledger");
    } catch {
      // ignore
    }
    return res;
  } catch (error) {
    return actionErrorResponse(error);
  }
}

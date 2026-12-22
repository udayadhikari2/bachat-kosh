import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";
import AdminAudit from "@/lib/models/AdminAudit";
import { requireOrgAdmin, apiErrorResponse } from "@/lib/auth/guards";
import { reconcileFromMonth } from "@/lib/services/ledger-service";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { organizationId: requestedOrgId, financials } = body || {};

    // Primary ADMIN only (Secondary Admins cannot alter opening baselines)
    const { user, organizationId } = await requireOrgAdmin(requestedOrgId, {
      allowSecondary: false,
      allowDeveloper: false,
    });

    if (!financials || typeof financials !== "object") {
      return NextResponse.json({ success: false, error: "Invalid financials payload" }, { status: 400 });
    }

    await connectDB();

    const org = await Organization.findById(new mongoose.Types.ObjectId(organizationId));
    if (!org) {
      return NextResponse.json({ success: false, error: "Organization not found" }, { status: 404 });
    }

    // Enforce server-side framework lock
    if (org.financials?.isFrameworkLocked) {
      return NextResponse.json(
        { success: false, error: "Financial baseline framework is locked and cannot be modified." },
        { status: 403 }
      );
    }

    const previousValues = org.financials ? { ...org.financials } : {};

    const toSafeNum = (val: unknown) => {
      const n = Number(val);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    };

    org.financials = {
      initialMonthlyCollection: toSafeNum(financials.initialMonthlyCollection),
      initialDelayedFine: toSafeNum(financials.initialDelayedFine),
      initialServiceCharge: toSafeNum(financials.initialServiceCharge),
      initialBankInterest: toSafeNum(financials.initialBankInterest),
      initialLoanInterest: toSafeNum(financials.initialLoanInterest),
      initialNav: toSafeNum(financials.initialNav),
      initialMiscellaneous: toSafeNum(financials.initialMiscellaneous),
      initialAdvancedPayment: toSafeNum(financials.initialAdvancedPayment),
      initialBankCharges: toSafeNum(financials.initialBankCharges),
      initialExpenditure: toSafeNum(financials.initialExpenditure),
      initialOpeningBalance: Number.isFinite(Number(financials.initialOpeningBalance))
        ? Number(financials.initialOpeningBalance)
        : 0,
      initialOpeningMonth: String(financials.initialOpeningMonth || "").trim(),
      initialOpeningYear: toSafeNum(financials.initialOpeningYear),
      isFrameworkLocked: Boolean(financials.isFrameworkLocked),
    };

    org.markModified("financials");
    await org.save();

    await AdminAudit.create({
      adminId: user.id,
      organizationId,
      action: "API_FINANCIAL_UPDATE",
      previousValues,
      newValues: org.financials,
      status: "SUCCESS",
    });

    if (org.financials.initialOpeningMonth && org.financials.initialOpeningYear) {
      const baselineMonthStr = `${org.financials.initialOpeningMonth} ${org.financials.initialOpeningYear}`;
      await reconcileFromMonth(organizationId, baselineMonthStr).catch((err) =>
        console.error("[FINANCIALS_RECONCILE_WARN]:", err)
      );
    }

    revalidatePath("/dashboard/external-funds");
    revalidatePath("/dashboard/bank-ledger");

    return NextResponse.json({
      success: true,
      message: "Ledger baseline committed.",
      saved: org.financials,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

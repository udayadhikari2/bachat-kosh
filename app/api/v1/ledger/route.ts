import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";
import { requireOrgAdmin, apiErrorResponse } from "@/lib/auth/guards";
import { getBankLedgerFast, reconcileFromMonth } from "@/lib/services/ledger-service";
import { getCurrentNepaliDate, parseNepaliMonth } from "@/lib/domain/nepali-date";
import { calculateBankLedgerClosing } from "@/lib/domain/ledger-math";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const { organizationId } = await requireOrgAdmin(searchParams.get("orgId"), {
      allowSecondary: true,
      allowDeveloper: true,
      verifyActive: false,
    });

    const monthParam = searchParams.get("month");
    const current = getCurrentNepaliDate();
    const parsed = monthParam ? parseNepaliMonth(monthParam) : null;
    const month = parsed?.valid ? parsed.normalized : `${current.monthName} ${current.year}`;

    await connectDB();
    const [ledger, org] = await Promise.all([
      getBankLedgerFast(organizationId, month),
      Organization.findById(organizationId).select("name financials").lean(),
    ]);

    const baselineMonthStr =
      org?.financials?.initialOpeningMonth && org?.financials?.initialOpeningYear
        ? `${org.financials.initialOpeningMonth} ${org.financials.initialOpeningYear}`
        : "";
    const isBaseline = baselineMonthStr === month;

    const summary = ledger
      ? calculateBankLedgerClosing({
          openingBalance: ledger.openingBalance || 0,
          totalDeposits: ledger.totalDeposits || 0,
          totalLoanRepaid: ledger.totalLoanRepaid || 0,
          bankInterest: ledger.bankInterest || 0,
          totalLoanDisbursed: ledger.totalLoanDisbursed || 0,
          bankCharges: ledger.bankCharges || 0,
          totalExpenditure: ledger.totalExpenditure || 0,
          isBaselineMonth: isBaseline,
          initialBankCharges: org?.financials?.initialBankCharges || 0,
          initialExpenditure: org?.financials?.initialExpenditure || 0,
        })
      : null;

    return NextResponse.json({
      success: true,
      data: {
        ledger,
        summary,
        isBaseline,
        baseline: {
          month: org?.financials?.initialOpeningMonth || "",
          year: org?.financials?.initialOpeningYear || 0,
          balance: org?.financials?.initialOpeningBalance || 0,
          initialBankCharges: org?.financials?.initialBankCharges || 0,
          initialExpenditure: org?.financials?.initialExpenditure || 0,
        },
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { organizationId } = await requireOrgAdmin(body?.orgId, {
      allowSecondary: true,
      allowDeveloper: true,
    });

    const res = await reconcileFromMonth(organizationId, body?.month, {
      fullFromBaseline: Boolean(body?.fullFromBaseline),
    });

    return NextResponse.json(res, { status: res.success ? 200 : 400 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

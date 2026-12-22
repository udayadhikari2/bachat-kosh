import { NextRequest, NextResponse } from "next/server";
import { requireSession, apiErrorResponse } from "@/lib/auth/guards";
import { getDeposits, getPendingDepositCount } from "@/lib/actions/deposit";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireSession();
    const { searchParams } = new URL(req.url);

    const orgId =
      actor.role === "DEVELOPER"
        ? searchParams.get("orgId") || ""
        : actor.organizationId || "";
    if (!orgId) {
      return NextResponse.json({ success: false, error: "Organization ID required" }, { status: 400 });
    }

    const page = Number(searchParams.get("page") || 1);
    const limit = Number(searchParams.get("limit") || 15);
    const search = searchParams.get("search") || undefined;
    const status = searchParams.get("status") || "all";
    const month = searchParams.get("month") || "all";
    const fromDate = searchParams.get("fromDate") || undefined;
    const toDate = searchParams.get("toDate") || undefined;
    const typesParam = searchParams.get("types");
    const depositTypes = typesParam ? typesParam.split(",").filter(Boolean) : undefined;

    const [depositsRes, pendingRes] = await Promise.all([
      getDeposits({
        organizationId: orgId,
        page,
        limit,
        search,
        status,
        month,
        fromDate,
        toDate,
        depositTypes,
      }),
      getPendingDepositCount(orgId),
    ]);

    if (!depositsRes.success) {
      return NextResponse.json(depositsRes, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      data: "data" in depositsRes ? depositsRes.data : [],
      pagination: "pagination" in depositsRes ? depositsRes.pagination : null,
      pendingCount: pendingRes.count || 0,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

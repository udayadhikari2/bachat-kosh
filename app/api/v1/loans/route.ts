import { NextRequest, NextResponse } from "next/server";
import { requireSession, apiErrorResponse } from "@/lib/auth/guards";
import {
  getFinancialHealth,
  getLoanHistory,
  getLoans,
  type LoanSortOption,
} from "@/lib/actions/loan";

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

    const tab = searchParams.get("tab") || "active";
    const page = Number(searchParams.get("page") || 1);
    const limit = Number(searchParams.get("limit") || 30);
    const search = searchParams.get("search") || undefined;
    const status = searchParams.get("status") || "all";
    const sortBy = (searchParams.get("sortBy") || "renewal_soonest") as LoanSortOption;
    const includeArchived = searchParams.get("includeArchived") === "true";

    const [listRes, healthRes] = await Promise.all([
      tab === "history"
        ? getLoanHistory({ organizationId: orgId, page, limit, search, includeArchived })
        : getLoans({ organizationId: orgId, page, limit, search, status, sortBy }),
      getFinancialHealth(orgId),
    ]);

    if (!listRes.success) {
      return NextResponse.json(listRes, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      data: "data" in listRes ? listRes.data : [],
      pagination: "pagination" in listRes ? listRes.pagination : null,
      health: healthRes.success && "data" in healthRes ? healthRes.data : null,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

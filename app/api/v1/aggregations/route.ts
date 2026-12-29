import { NextRequest, NextResponse } from "next/server";
import { requireOrgAdmin, apiErrorResponse } from "@/lib/auth/guards";
import { getAggregations } from "@/lib/actions/aggregation";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const { organizationId } = await requireOrgAdmin(searchParams.get("orgId"), {
      allowSecondary: true,
      allowDeveloper: true,
      verifyActive: false,
    });

    const res = await getAggregations({
      organizationId,
      page: Number(searchParams.get("page") || 1),
      limit: Number(searchParams.get("limit") || 30),
      search: searchParams.get("search") || undefined,
      month: searchParams.get("month") || "all",
    });

    return NextResponse.json(res, { status: res.success ? 200 : 400 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

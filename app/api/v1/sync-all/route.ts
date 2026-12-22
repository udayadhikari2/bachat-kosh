import { NextRequest, NextResponse } from "next/server";
import { requireOrgAdmin, apiErrorResponse } from "@/lib/auth/guards";
import { syncAllOrganizationRecords } from "@/lib/services/sync-service";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { user, organizationId } = await requireOrgAdmin(body?.orgId, {
      allowSecondary: true,
      allowDeveloper: true,
    });

    const result = await syncAllOrganizationRecords(organizationId, user.id);
    if (!result.success) {
      return NextResponse.json(result, { status: 400 });
    }
    return NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

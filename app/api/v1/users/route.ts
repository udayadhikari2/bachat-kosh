import { NextRequest, NextResponse } from "next/server";
import { requireSession, apiErrorResponse } from "@/lib/auth/guards";
import { getAllUsers, getUsersByOrg } from "@/lib/actions/user";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireSession();
    const { searchParams } = new URL(req.url);
    const requestedOrgId = searchParams.get("orgId");

    if (actor.role === "DEVELOPER" && !requestedOrgId) {
      const res = await getAllUsers();
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    const orgId = actor.role === "DEVELOPER" ? requestedOrgId || "" : actor.organizationId || "";
    const res = await getUsersByOrg(orgId);
    return NextResponse.json(res, { status: res.success ? 200 : 400 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

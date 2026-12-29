import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/auth/guards";
import { getMyFamilyLinkRequests } from "@/lib/actions/family";

export async function GET() {
  try {
    const res = await getMyFamilyLinkRequests();
    return NextResponse.json(res, { status: res.success ? 200 : 401 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

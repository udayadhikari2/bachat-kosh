import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";
import { requireSession, apiErrorResponse } from "@/lib/auth/guards";
import { getMemberActivity } from "@/lib/actions/member";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireSession();
    const { searchParams } = new URL(req.url);
    const targetUserId = searchParams.get("userId") || actor.id;

    const [activityRes, org] = await Promise.all([
      getMemberActivity(targetUserId),
      actor.organizationId
        ? (async () => {
            await connectDB();
            return Organization.findById(actor.organizationId)
              .select(
                "name bankDetails bankQr config rateHistory financials.initialOpeningMonth financials.initialOpeningYear financials.initialOpeningBalance financials.isFrameworkLocked"
              )
              .lean();
          })()
        : Promise.resolve(null),
    ]);

    if (!activityRes.success) {
      return NextResponse.json(activityRes, { status: 403 });
    }

    return NextResponse.json({
      success: true,
      data: {
        ...("data" in activityRes ? activityRes.data : {}),
        organization: org,
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

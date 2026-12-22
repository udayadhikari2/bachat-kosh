import { NextRequest, NextResponse } from "next/server";
import { getDepositProof } from "@/lib/actions/deposit";
import { apiErrorResponse } from "@/lib/auth/guards";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await ctx.params;
    const res = await getDepositProof(id);
    if (!res.success) {
      return NextResponse.json(res, { status: 404 });
    }
    return NextResponse.json(res, {
      headers: {
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

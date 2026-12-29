import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/db";
import PasskeyCredential from "@/lib/models/PasskeyCredential";
import { apiErrorResponse, requireSession } from "@/lib/auth/guards";

export async function GET() {
  try {
    const actor = await requireSession({ verifyActive: true });
    await connectDB();
    const creds = await PasskeyCredential.find({ userId: actor.id })
      .select("_id deviceName deviceType backedUp lastUsedAt createdAt")
      .sort({ createdAt: -1 })
      .lean();
    return NextResponse.json({ success: true, data: JSON.parse(JSON.stringify(creds)) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const actor = await requireSession({ verifyActive: true });
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Credential ID is required." }, { status: 400 });
    }
    await connectDB();
    const deleted = await PasskeyCredential.findOneAndDelete({
      _id: id,
      userId: actor.id,
    });
    if (!deleted) {
      return NextResponse.json({ success: false, error: "Passkey not found." }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

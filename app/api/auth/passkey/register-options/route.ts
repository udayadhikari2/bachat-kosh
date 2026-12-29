import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse, requireSession } from "@/lib/auth/guards";
import { createPasskeyRegistrationOptions } from "@/lib/auth/passkey";

export async function POST(req: NextRequest) {
  try {
    const actor = await requireSession({ verifyActive: true });
    if (actor.isMinor) {
      return NextResponse.json(
        { success: false, error: "Minor accounts cannot register biometric passkeys." },
        { status: 403 }
      );
    }

    const options = await createPasskeyRegistrationOptions({
      req,
      userId: actor.id,
      email: actor.email,
      name: actor.name,
    });

    return NextResponse.json({ success: true, options });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

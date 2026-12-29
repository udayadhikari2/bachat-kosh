import { NextRequest, NextResponse } from "next/server";
import { createPasskeyAuthOptions } from "@/lib/auth/passkey";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = typeof body?.email === "string" ? body.email.trim() : undefined;
    const { options, challengeKey } = await createPasskeyAuthOptions({ req, email });
    return NextResponse.json({ success: true, options, challengeKey });
  } catch (error) {
    console.error("[PASSKEY_AUTH_OPTIONS_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "Could not initialize biometric sign-in." },
      { status: 500 }
    );
  }
}

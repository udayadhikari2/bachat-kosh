import { NextRequest, NextResponse } from "next/server";
import { verifyPasskeyAuthAndIssueToken } from "@/lib/auth/passkey";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const challengeKey = String(body?.challengeKey || "").trim();
    if (!challengeKey || !body?.response) {
      return NextResponse.json(
        { success: false, error: "Invalid biometric assertion payload." },
        { status: 400 }
      );
    }

    const res = await verifyPasskeyAuthAndIssueToken({
      req,
      challengeKey,
      response: body.response,
    });

    if (!res.success) {
      return NextResponse.json({ success: false, error: res.error }, { status: 401 });
    }

    return NextResponse.json({ success: true, loginToken: res.loginToken });
  } catch (error) {
    console.error("[PASSKEY_VERIFY_AUTH_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "Biometric sign-in verification failed." },
      { status: 401 }
    );
  }
}

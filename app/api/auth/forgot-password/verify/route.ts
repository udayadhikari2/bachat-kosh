import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/db";
import User from "@/lib/models/User";
import WebAuthnChallenge from "@/lib/models/WebAuthnChallenge";
import { verifyAndConsumeEmailOtp } from "@/lib/services/otp-service";
import { sha256Hex } from "@/lib/email/crypto";

const RESET_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes to finish choosing a new password

/**
 * Forgot Password Step 2:
 * Verifies ONLY the 6-digit OTP first and issues a single-use short-lived resetToken
 * so Step 3 (Enter New Password) opens only after OTP is confirmed valid!
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body?.email || "").trim().toLowerCase();
    const otp = String(body?.otp || "").trim();

    if (!email || !otp) {
      return NextResponse.json(
        { success: false, error: "Email and 6-digit OTP are required." },
        { status: 400 }
      );
    }

    await connectDB();
    const user = await User.findOne({ email, isMinor: { $ne: true }, isActive: true })
      .select("_id email")
      .lean();
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Account not found or inactive." },
        { status: 404 }
      );
    }

    const verifyRes = await verifyAndConsumeEmailOtp({
      email,
      purpose: "FORGOT_PASSWORD",
      code: otp,
    });
    if (!verifyRes.success) {
      return NextResponse.json({ success: false, error: verifyRes.error }, { status: 400 });
    }

    const rawResetToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = sha256Hex(`${email}:${rawResetToken}`);

    await WebAuthnChallenge.create({
      key: `pwreset:${tokenHash}`,
      type: "PASSWORD_RESET_TOKEN",
      userId: user._id,
      challenge: tokenHash,
      expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
    });

    return NextResponse.json({
      success: true,
      resetToken: rawResetToken,
      message: "OTP verified. You can now set your new password.",
    });
  } catch (error) {
    console.error("[FORGOT_PASSWORD_VERIFY_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "Could not verify OTP." },
      { status: 500 }
    );
  }
}

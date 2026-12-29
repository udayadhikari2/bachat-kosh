import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import connectDB from "@/lib/db";
import User from "@/lib/models/User";
import { issueEmailOtp } from "@/lib/services/otp-service";

/**
 * First-Login Email Activation — Step 1:
 * Verifies the member's email & password first (so strangers cannot spam OTPs),
 * then sends a 6-digit Activation OTP via Google SMTP (strictly max 3/day NPT).
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body?.email || "").trim().toLowerCase();
    const password = String(body?.password || "");

    if (!email || !password) {
      return NextResponse.json(
        { success: false, error: "Email and password are required." },
        { status: 400 }
      );
    }

    await connectDB();
    const user = await User.findOne({ email, isMinor: { $ne: true }, isActive: true }).select(
      "+password _id name email organizationId emailVerified"
    );

    if (!user || !user.password) {
      return NextResponse.json(
        { success: false, error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const passOk = await bcrypt.compare(password, user.password);
    if (!passOk) {
      return NextResponse.json(
        { success: false, error: "Invalid email or password." },
        { status: 401 }
      );
    }

    if (user.emailVerified) {
      return NextResponse.json({
        success: true,
        alreadyVerified: true,
        message: "Your email is already verified. Signing you in...",
      });
    }

    const otpRes = await issueEmailOtp({
      email: user.email,
      purpose: "FIRST_LOGIN_ACTIVATION",
      recipientName: user.name,
      userId: user._id.toString(),
      organizationId: user.organizationId?.toString(),
    });

    if (!otpRes.success) {
      return NextResponse.json(
        {
          success: false,
          error: otpRes.error,
          retryAfterSeconds: otpRes.retryAfterSeconds,
          remainingToday: otpRes.remainingToday,
        },
        { status: 429 }
      );
    }

    return NextResponse.json({
      success: true,
      alreadyVerified: false,
      message: `We sent a 6-digit account activation OTP to ${user.email}.`,
      remainingToday: otpRes.remainingToday,
      expiresInMinutes: otpRes.expiresInMinutes,
    });
  } catch (error) {
    console.error("[ACTIVATE_EMAIL_REQUEST_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "Could not send activation OTP." },
      { status: 500 }
    );
  }
}

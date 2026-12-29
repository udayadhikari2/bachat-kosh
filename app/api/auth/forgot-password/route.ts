import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/db";
import User from "@/lib/models/User";
import { isValidEmailAddress } from "@/lib/email/recipient-resolver";
import { issueEmailOtp } from "@/lib/services/otp-service";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body?.email || "").trim().toLowerCase();

    if (!isValidEmailAddress(email)) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    await connectDB();
    const user = (await User.findOne({ email, isMinor: { $ne: true } })
      .select("_id name email isActive organizationId")
      .lean()) as {
      _id: { toString(): string };
      name: string;
      email: string;
      isActive: boolean;
      organizationId?: { toString(): string };
    } | null;

    if (!user) {
      const minorExists = await User.exists({ email, isMinor: true });
      if (minorExists) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Minor accounts do not have separate login passwords. Please sign in or reset the password using the Parent/Guardian account email.",
          },
          { status: 400 }
        );
      }
      return NextResponse.json(
        {
          success: false,
          error:
            "No active account found with that email address. If you lost access to your email, please contact your organization administrator.",
        },
        { status: 404 }
      );
    }

    if (!user.isActive) {
      return NextResponse.json(
        {
          success: false,
          error: "This account is currently inactive. Please contact your organization administrator.",
        },
        { status: 403 }
      );
    }

    const res = await issueEmailOtp({
      email: user.email,
      purpose: "FORGOT_PASSWORD",
      recipientName: user.name,
      userId: user._id.toString(),
      organizationId: user.organizationId?.toString(),
    });

    if (!res.success) {
      return NextResponse.json(
        {
          success: false,
          error: res.error,
          retryAfterSeconds: res.retryAfterSeconds,
          remainingToday: res.remainingToday,
        },
        { status: 429 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "A 6-digit OTP has been sent to your email address.",
      remainingToday: res.remainingToday,
      expiresInMinutes: res.expiresInMinutes,
    });
  } catch (error) {
    console.error("[FORGOT_PASSWORD_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "Could not process password reset request." },
      { status: 500 }
    );
  }
}

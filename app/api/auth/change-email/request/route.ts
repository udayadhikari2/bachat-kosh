import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import connectDB from "@/lib/db";
import User from "@/lib/models/User";
import { apiErrorResponse, requireSession } from "@/lib/auth/guards";
import { isValidEmailAddress } from "@/lib/email/recipient-resolver";
import { issueEmailOtp } from "@/lib/services/otp-service";

/**
 * Logged-in-only Step 1 of Email Change:
 * Verifies current password + checks new email uniqueness across non-minor accounts
 * + sends 6-digit OTP to the NEW email address (max 3 OTPs/day).
 */
export async function POST(req: NextRequest) {
  try {
    const actor = await requireSession({ verifyActive: true });
    if (actor.isMinor) {
      return NextResponse.json(
        { success: false, error: "Minor accounts inherit their Parent/Guardian email." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const currentPassword = String(body?.currentPassword || "");
    const newEmail = String(body?.newEmail || "").trim().toLowerCase();

    if (!currentPassword) {
      return NextResponse.json(
        { success: false, error: "Current password is required to change your email." },
        { status: 400 }
      );
    }
    if (!isValidEmailAddress(newEmail)) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid new email address." },
        { status: 400 }
      );
    }
    if (newEmail === actor.email.toLowerCase()) {
      return NextResponse.json(
        { success: false, error: "New email address must be different from your current email." },
        { status: 400 }
      );
    }

    await connectDB();
    const dbUser = await User.findById(actor.id).select("+password name email organizationId");
    if (!dbUser || !dbUser.password) {
      return NextResponse.json({ success: false, error: "Account not found." }, { status: 404 });
    }

    const validPass = await bcrypt.compare(currentPassword, dbUser.password);
    if (!validPass) {
      return NextResponse.json(
        { success: false, error: "Current password is incorrect." },
        { status: 400 }
      );
    }

    const conflict = await User.exists({
      email: newEmail,
      isMinor: { $ne: true },
      _id: { $ne: dbUser._id },
    });
    if (conflict) {
      return NextResponse.json(
        { success: false, error: "That email address is already registered to another account." },
        { status: 409 }
      );
    }

    const otpRes = await issueEmailOtp({
      email: newEmail,
      purpose: "CHANGE_EMAIL",
      recipientName: dbUser.name,
      userId: dbUser._id.toString(),
      organizationId: dbUser.organizationId?.toString(),
      targetNewEmail: newEmail,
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
      message: `A 6-digit verification OTP has been sent to ${newEmail}.`,
      remainingToday: otpRes.remainingToday,
      expiresInMinutes: otpRes.expiresInMinutes,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

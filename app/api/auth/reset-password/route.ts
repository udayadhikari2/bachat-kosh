import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import connectDB from "@/lib/db";
import User from "@/lib/models/User";
import WebAuthnChallenge from "@/lib/models/WebAuthnChallenge";
import { verifyAndConsumeEmailOtp } from "@/lib/services/otp-service";
import { sha256Hex } from "@/lib/email/crypto";
import { sendRawOrgEmail } from "@/lib/email/email-service";
import { getFallbackMailContext, getOrgMailContext } from "@/lib/email/transporter";
import { renderDynamicEmail, getPortalBaseUrl } from "@/lib/email/templates";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body?.email || "").trim().toLowerCase();
    const resetToken = String(body?.resetToken || "").trim();
    const otp = String(body?.otp || "").trim();
    const newPassword = String(body?.newPassword || "");

    if (!email || (!resetToken && !otp) || newPassword.length < 8) {
      return NextResponse.json(
        {
          success: false,
          error: "Valid verification and a new password (min 8 characters) are required.",
        },
        { status: 400 }
      );
    }

    await connectDB();
    const user = await User.findOne({ email, isMinor: { $ne: true }, isActive: true }).select(
      "_id name email organizationId"
    );
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Account not found or inactive." },
        { status: 404 }
      );
    }

    if (resetToken) {
      const tokenHash = sha256Hex(`${email}:${resetToken}`);
      const tokenDoc = await WebAuthnChallenge.findOneAndDelete({
        key: `pwreset:${tokenHash}`,
        type: "PASSWORD_RESET_TOKEN",
        userId: user._id,
        expiresAt: { $gt: new Date() },
      });
      if (!tokenDoc) {
        return NextResponse.json(
          {
            success: false,
            error: "Verification session expired. Please verify a new OTP.",
          },
          { status: 400 }
        );
      }
    } else {
      const verifyRes = await verifyAndConsumeEmailOtp({
        email,
        purpose: "FORGOT_PASSWORD",
        code: otp,
      });
      if (!verifyRes.success) {
        return NextResponse.json({ success: false, error: verifyRes.error }, { status: 400 });
      }
    }

    user.password = await bcrypt.hash(newPassword, 12);
    await user.save();

    // Non-blocking security confirmation email (NEVER CC family!)
    try {
      const ctx = user.organizationId
        ? (await getOrgMailContext(user.organizationId.toString())) || (await getFallbackMailContext())
        : await getFallbackMailContext();
      if (ctx) {
        const rendered = renderDynamicEmail({
          orgName: ctx.orgName,
          templateConfig: ctx.templateConfig,
          recipientName: user.name,
          badgeText: "Security Alert",
          badgeTone: "emerald",
          headline: "Your Password Was Reset Successfully",
          introText:
            "Your Hamro Bachat account password has been updated via email OTP verification. You can now sign in with your new password.",
          calloutText:
            "If you did not perform this password reset, contact your cooperative administrator immediately.",
          calloutTone: "warning",
          ctaLabel: "Sign In Now",
          ctaUrl: `${getPortalBaseUrl()}/login`,
        });
        await sendRawOrgEmail({
          organizationId: ctx.organizationId,
          context: ctx,
          to: user.email,
          recipientUserId: user._id.toString(),
          category: "SECURITY",
          subject: `Password Reset Confirmation — ${ctx.orgName}`,
          html: rendered.html,
          text: rendered.text,
          bypassQuota: true,
        });
      }
    } catch {
      // Non-blocking
    }

    return NextResponse.json({
      success: true,
      message: "Password reset successfully. You may now sign in with your new password.",
    });
  } catch (error) {
    console.error("[RESET_PASSWORD_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "Could not reset password." },
      { status: 500 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/db";
import User from "@/lib/models/User";
import AdminAudit from "@/lib/models/AdminAudit";
import { apiErrorResponse, requireSession } from "@/lib/auth/guards";
import { verifyAndConsumeEmailOtp } from "@/lib/services/otp-service";
import { sendRawOrgEmail } from "@/lib/email/email-service";
import { getFallbackMailContext, getOrgMailContext } from "@/lib/email/transporter";
import { renderDynamicEmail } from "@/lib/email/templates";

/**
 * Logged-in-only Step 2 of Email Change:
 * Verifies 6-digit OTP sent to newEmail, updates User.email (and optionally syncs
 * dependent minor accounts that shared the old parent email), and sends a security notice
 * to the previous email address.
 */
export async function POST(req: NextRequest) {
  try {
    const actor = await requireSession({ verifyActive: true });
    if (actor.isMinor) {
      return NextResponse.json(
        { success: false, error: "Minor accounts cannot change email directly." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const newEmail = String(body?.newEmail || "").trim().toLowerCase();
    const otp = String(body?.otp || "").trim();
    const syncMinors = body?.syncMinors !== false;

    if (!newEmail || !otp) {
      return NextResponse.json(
        { success: false, error: "New email address and 6-digit OTP are required." },
        { status: 400 }
      );
    }

    await connectDB();
    const verifyRes = await verifyAndConsumeEmailOtp({
      email: newEmail,
      purpose: "CHANGE_EMAIL",
      code: otp,
      targetNewEmail: newEmail,
    });
    if (!verifyRes.success) {
      return NextResponse.json({ success: false, error: verifyRes.error }, { status: 400 });
    }
    if (verifyRes.userId && verifyRes.userId !== actor.id) {
      return NextResponse.json({ success: false, error: "OTP does not belong to this account." }, { status: 403 });
    }

    const conflict = await User.exists({
      email: newEmail,
      isMinor: { $ne: true },
      _id: { $ne: actor.id },
    });
    if (conflict) {
      return NextResponse.json(
        { success: false, error: "That email address is already taken by another account." },
        { status: 409 }
      );
    }

    const user = await User.findById(actor.id);
    if (!user) {
      return NextResponse.json({ success: false, error: "Account not found." }, { status: 404 });
    }

    const oldEmail = user.email;
    user.email = newEmail;
    user.emailVerified = true;
    user.emailVerifiedAt = new Date();
    await user.save();

    // Sync any minor children whose email matched the parent's previous email
    let syncedMinorsCount = 0;
    if (syncMinors) {
      const minorUpdate = await User.updateMany(
        { guardianId: user._id, isMinor: true, email: oldEmail },
        { $set: { email: newEmail } }
      );
      syncedMinorsCount = minorUpdate.modifiedCount || 0;
    }

    if (user.organizationId) {
      await AdminAudit.create({
        adminId: actor.id,
        organizationId: user.organizationId.toString(),
        action: "USER_EMAIL_CHANGED",
        previousValues: { email: oldEmail },
        newValues: { email: newEmail, syncedMinorsCount },
        status: "SUCCESS",
      }).catch(() => {});
    }

    // Notify OLD email address as a security safeguard (never CC family)
    try {
      const ctx = user.organizationId
        ? (await getOrgMailContext(user.organizationId.toString())) || (await getFallbackMailContext())
        : await getFallbackMailContext();
      if (ctx) {
        const rendered = renderDynamicEmail({
          orgName: ctx.orgName,
          templateConfig: ctx.templateConfig,
          recipientName: user.name,
          badgeText: "Email Updated",
          badgeTone: "amber",
          headline: "Your Login Email Address Was Changed",
          introText: `Your account login email was changed from ${oldEmail} to ${newEmail}. All future notifications and sign-ins will use ${newEmail}.`,
          calloutText:
            "If you did not authorize this change, please contact your organization administrator immediately.",
          calloutTone: "warning",
        });
        await sendRawOrgEmail({
          organizationId: ctx.organizationId,
          context: ctx,
          to: oldEmail,
          recipientUserId: user._id.toString(),
          category: "SECURITY",
          subject: `Security Notice: Email Changed — ${ctx.orgName}`,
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
      email: newEmail,
      syncedMinorsCount,
      message: `Email updated to ${newEmail}.`,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

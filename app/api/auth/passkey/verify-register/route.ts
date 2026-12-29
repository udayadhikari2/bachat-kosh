import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse, requireSession } from "@/lib/auth/guards";
import { verifyAndSavePasskeyRegistration } from "@/lib/auth/passkey";
import { sendRawOrgEmail } from "@/lib/email/email-service";
import { getFallbackMailContext, getOrgMailContext } from "@/lib/email/transporter";
import { renderDynamicEmail } from "@/lib/email/templates";

export async function POST(req: NextRequest) {
  try {
    const actor = await requireSession({ verifyActive: true });
    if (actor.isMinor) {
      return NextResponse.json(
        { success: false, error: "Minor accounts cannot register biometric passkeys." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const res = await verifyAndSavePasskeyRegistration({
      req,
      userId: actor.id,
      response: body?.response,
      deviceName: body?.deviceName,
    });

    if (!res.success) {
      return NextResponse.json({ success: false, error: res.error }, { status: 400 });
    }

    // Non-blocking security email
    try {
      const ctx = actor.organizationId
        ? (await getOrgMailContext(actor.organizationId)) || (await getFallbackMailContext())
        : await getFallbackMailContext();
      if (ctx) {
        const rendered = renderDynamicEmail({
          orgName: ctx.orgName,
          templateConfig: ctx.templateConfig,
          recipientName: actor.name,
          badgeText: "Biometric Passkey Added",
          badgeTone: "emerald",
          headline: "Fingerprint / Passkey Login Enabled",
          introText: `A new biometric passkey ("${res.credential.deviceName}") was registered on your Hamro Bachat account. You can now sign in with 1 tap using your device's fingerprint or face recognition.`,
          calloutText:
            "If you did not register this device, open Settings -> Security immediately to remove it.",
          calloutTone: "warning",
        });
        await sendRawOrgEmail({
          organizationId: ctx.organizationId,
          context: ctx,
          to: actor.email,
          recipientUserId: actor.id,
          category: "SECURITY",
          subject: `New Biometric Passkey Added — ${ctx.orgName}`,
          html: rendered.html,
          text: rendered.text,
          bypassQuota: true,
        });
      }
    } catch {
      // Non-blocking
    }

    return NextResponse.json({ success: true, credential: res.credential });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

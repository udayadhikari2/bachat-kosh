"use server";

import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/db";
import Organization, {
  type IEmailSettings,
  type IEmailTemplateConfig,
  type ISmtpConfig,
} from "@/lib/models/Organization";
import EmailLog from "@/lib/models/EmailLog";
import AdminAudit from "@/lib/models/AdminAudit";
import { actionErrorResponse, requireOrgAdmin } from "@/lib/auth/guards";
import { decryptSecret, encryptSecret, maskSecret } from "@/lib/email/crypto";
import {
  buildNodemailerTransport,
  DEFAULT_EMAIL_SETTINGS,
  getOrgMailContext,
  resolveEmailSettings,
  verifySmtpConnection,
} from "@/lib/email/transporter";
import {
  renderDynamicEmail,
  resolveEmailTemplateConfig,
} from "@/lib/email/templates";
import { getNptStartOfDayUtc, sendRawOrgEmail } from "@/lib/email/email-service";
import { isValidEmailAddress } from "@/lib/email/recipient-resolver";
import { uploadValidatedImage } from "@/lib/services/storage";

export async function getSmtpSettings(organizationId?: string) {
  try {
    const { organizationId: scopedOrgId } = await requireOrgAdmin(organizationId, {
      allowSecondary: false,
      allowDeveloper: true,
    });
    await connectDB();

    const org = (await Organization.findById(scopedOrgId)
      .select("+smtpConfig.authPassEncrypted")
      .lean()) as {
      _id: { toString(): string };
      name: string;
      smtpConfig?: ISmtpConfig;
      emailSettings?: Partial<IEmailSettings>;
      emailTemplateConfig?: Partial<IEmailTemplateConfig>;
    } | null;

    if (!org) return { success: false as const, error: "Organization not found." };

    let maskedPass = "";
    let hasPassword = false;
    if (org.smtpConfig?.authPassEncrypted) {
      hasPassword = true;
      try {
        maskedPass = maskSecret(decryptSecret(org.smtpConfig.authPassEncrypted));
      } catch {
        maskedPass = "•••• •••• •••• ••••";
      }
    }

    const sentTodayCount = await EmailLog.countDocuments({
      organizationId: new mongoose.Types.ObjectId(scopedOrgId),
      status: "SENT",
      createdAt: { $gte: getNptStartOfDayUtc() },
    });

    const smtp = {
      enabled: Boolean(org.smtpConfig?.enabled),
      provider: (org.smtpConfig?.provider === "CUSTOM" ? "CUSTOM" : "GOOGLE") as
        | "GOOGLE"
        | "CUSTOM",
      host: org.smtpConfig?.host || "smtp.gmail.com",
      port: org.smtpConfig?.port || 465,
      secure: org.smtpConfig?.secure !== false,
      user: org.smtpConfig?.user || "",
      hasPassword,
      maskedPass,
      fromName: org.smtpConfig?.fromName || org.name || "",
      replyTo: org.smtpConfig?.replyTo || "",
      lastTestedAt: org.smtpConfig?.lastTestedAt || null,
      lastTestStatus: org.smtpConfig?.lastTestStatus || null,
      lastTestMessage: org.smtpConfig?.lastTestMessage || "",
    };

    return {
      success: true as const,
      data: {
        orgName: org.name,
        smtp,
        emailSettings: resolveEmailSettings(org.emailSettings || DEFAULT_EMAIL_SETTINGS),
        templateConfig: resolveEmailTemplateConfig(org.emailTemplateConfig),
        sentTodayCount,
      },
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function saveSmtpSettings(params: {
  organizationId?: string;
  smtp: {
    enabled: boolean;
    provider: "GOOGLE" | "CUSTOM";
    host: string;
    port: number;
    secure: boolean;
    user: string;
    authPass?: string; // Optional: only sent when setting/replacing password
    clearPassword?: boolean;
    fromName: string;
    replyTo?: string;
  };
  emailSettings?: Partial<IEmailSettings>;
  templateConfig?: Partial<IEmailTemplateConfig>;
}) {
  try {
    const { user: actor, organizationId: scopedOrgId } = await requireOrgAdmin(
      params.organizationId,
      { allowSecondary: false, allowDeveloper: true }
    );
    await connectDB();

    const existing = (await Organization.findById(scopedOrgId)
      .select("+smtpConfig.authPassEncrypted")
      .lean()) as {
      _id: { toString(): string };
      name: string;
      smtpConfig?: ISmtpConfig;
    } | null;

    if (!existing) return { success: false as const, error: "Organization not found." };

    const provider = params.smtp.provider === "CUSTOM" ? "CUSTOM" : "GOOGLE";
    const host =
      provider === "GOOGLE"
        ? "smtp.gmail.com"
        : String(params.smtp.host || "").trim() || "smtp.gmail.com";
    const port = Number(params.smtp.port) || (provider === "GOOGLE" ? 465 : 587);
    const secure = provider === "GOOGLE" ? port === 465 : Boolean(params.smtp.secure);
    const smtpUser = String(params.smtp.user || "").trim().toLowerCase();
    const replyTo = String(params.smtp.replyTo || "").trim().toLowerCase();
    const fromName = String(params.smtp.fromName || "").trim() || existing.name;

    if (params.smtp.enabled && !isValidEmailAddress(smtpUser)) {
      return {
        success: false as const,
        error: "A valid SMTP sender email address is required when SMTP is enabled.",
      };
    }

    const newRawPass = String(params.smtp.authPass || "").replace(/\s+/g, "").trim();
    let authPassEncrypted = existing.smtpConfig?.authPassEncrypted || "";
    if (params.smtp.clearPassword) {
      authPassEncrypted = "";
    } else if (newRawPass) {
      authPassEncrypted = encryptSecret(newRawPass);
    }

    if (params.smtp.enabled && !authPassEncrypted) {
      return {
        success: false as const,
        error: "Please enter your Google App Password (auth key) to enable SMTP.",
      };
    }

    const setFields: Record<string, unknown> = {
      "smtpConfig.enabled": Boolean(params.smtp.enabled),
      "smtpConfig.provider": provider,
      "smtpConfig.host": host,
      "smtpConfig.port": port,
      "smtpConfig.secure": secure,
      "smtpConfig.user": smtpUser,
      "smtpConfig.authPassEncrypted": authPassEncrypted,
      "smtpConfig.fromName": fromName,
      "smtpConfig.replyTo": isValidEmailAddress(replyTo) ? replyTo : "",
    };

    if (params.emailSettings) {
      setFields.emailSettings = resolveEmailSettings(params.emailSettings);
    }
    if (params.templateConfig) {
      setFields.emailTemplateConfig = resolveEmailTemplateConfig(params.templateConfig);
    }

    await Organization.findByIdAndUpdate(scopedOrgId, { $set: setFields });

    await AdminAudit.create({
      adminId: actor.id,
      organizationId: scopedOrgId,
      action: "UPDATE_SMTP_SETTINGS",
      newValues: {
        enabled: Boolean(params.smtp.enabled),
        provider,
        host,
        port,
        user: smtpUser,
        passwordUpdated: Boolean(newRawPass),
        layout: params.templateConfig?.layout,
      },
      status: "SUCCESS",
    }).catch(() => {});

    revalidatePath("/dashboard/settings");
    return { success: true as const };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function testOrgSmtpConnection(params: {
  organizationId?: string;
  testRecipientEmail?: string;
  override?: {
    provider: "GOOGLE" | "CUSTOM";
    host: string;
    port: number;
    secure: boolean;
    user: string;
    authPass?: string;
    fromName?: string;
  };
}) {
  try {
    const { user: actor, organizationId: scopedOrgId } = await requireOrgAdmin(
      params.organizationId,
      { allowSecondary: false, allowDeveloper: true }
    );
    await connectDB();

    const org = (await Organization.findById(scopedOrgId)
      .select("+smtpConfig.authPassEncrypted")
      .lean()) as {
      _id: { toString(): string };
      name: string;
      smtpConfig?: ISmtpConfig;
      emailTemplateConfig?: Partial<IEmailTemplateConfig>;
    } | null;

    if (!org) return { success: false as const, error: "Organization not found." };

    const provider = params.override?.provider || org.smtpConfig?.provider || "GOOGLE";
    const host =
      provider === "GOOGLE"
        ? "smtp.gmail.com"
        : params.override?.host || org.smtpConfig?.host || "smtp.gmail.com";
    const port = Number(params.override?.port || org.smtpConfig?.port || 465);
    const secure =
      provider === "GOOGLE"
        ? port === 465
        : params.override?.secure ?? (org.smtpConfig?.secure !== false);
    const smtpUser = (params.override?.user || org.smtpConfig?.user || "").trim().toLowerCase();
    const rawPassOverride = String(params.override?.authPass || "").replace(/\s+/g, "").trim();
    const pass =
      rawPassOverride ||
      (org.smtpConfig?.authPassEncrypted ? decryptSecret(org.smtpConfig.authPassEncrypted) : "");

    if (!isValidEmailAddress(smtpUser) || !pass) {
      return {
        success: false as const,
        error: "Enter both your Google SMTP email and 16-character App Password first.",
      };
    }

    const verifyRes = await verifySmtpConnection({
      provider,
      host,
      port,
      secure,
      user: smtpUser,
      pass,
    });

    if (!verifyRes.ok) {
      await Organization.findByIdAndUpdate(scopedOrgId, {
        $set: {
          "smtpConfig.lastTestedAt": new Date(),
          "smtpConfig.lastTestStatus": "FAILED",
          "smtpConfig.lastTestMessage": verifyRes.error,
        },
      });
      return { success: false as const, error: verifyRes.error };
    }

    const toEmail =
      (params.testRecipientEmail && isValidEmailAddress(params.testRecipientEmail)
        ? params.testRecipientEmail.trim().toLowerCase()
        : actor.email) || smtpUser;

    const transporter = buildNodemailerTransport({ provider, host, port, secure, user: smtpUser, pass });
    const displayName = (params.override?.fromName || org.smtpConfig?.fromName || org.name).replace(
      /["\r\n]/g,
      ""
    );
    const rendered = renderDynamicEmail({
      orgName: org.name,
      templateConfig: org.emailTemplateConfig,
      recipientName: actor.name,
      badgeText: "SMTP Connection Verified",
      badgeTone: "emerald",
      headline: "Google SMTP Is Connected & Ready!",
      introText:
        "This test email confirms that your Google SMTP credentials, dynamic email template layout, and delivery pipeline are working smoothly.",
      rows: [
        { label: "SMTP Host", value: `${host}:${port} (${secure ? "SSL/TLS" : "STARTTLS"})` },
        { label: "Sender Email", value: smtpUser },
        { label: "Tested By", value: actor.name },
      ],
      calloutText:
        "Members will now receive automatic receipts, loan reminders, birthday greetings, audit notices, and OTP recovery codes using this layout.",
      calloutTone: "success",
    });

    const info = await transporter.sendMail({
      from: `"${displayName}" <${smtpUser}>`,
      to: toEmail,
      subject: `✅ SMTP Test Successful — ${org.name}`,
      html: rendered.html,
      text: rendered.text,
    });

    await EmailLog.create({
      organizationId: new mongoose.Types.ObjectId(scopedOrgId),
      recipientUserId: new mongoose.Types.ObjectId(actor.id),
      recipientEmail: toEmail,
      category: "TEST",
      subject: `✅ SMTP Test Successful — ${org.name}`,
      status: "SENT",
      messageId: info.messageId,
    });

    await Organization.findByIdAndUpdate(scopedOrgId, {
      $set: {
        "smtpConfig.lastTestedAt": new Date(),
        "smtpConfig.lastTestStatus": "OK",
        "smtpConfig.lastTestMessage": `Test email delivered to ${toEmail}`,
      },
    });

    return {
      success: true as const,
      message: `SMTP verified! Test email delivered to ${toEmail}.`,
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getOrgEmailLogs(params?: {
  organizationId?: string;
  status?: "ALL" | "SENT" | "FAILED" | "SKIPPED";
  limit?: number;
}) {
  try {
    const { organizationId: scopedOrgId } = await requireOrgAdmin(params?.organizationId, {
      allowSecondary: true,
      allowDeveloper: true,
    });
    await connectDB();

    const query: Record<string, unknown> = {
      organizationId: new mongoose.Types.ObjectId(scopedOrgId),
    };
    if (params?.status && params.status !== "ALL") {
      query.status = params.status;
    }

    const limit = Math.max(10, Math.min(200, Number(params?.limit) || 60));
    const logs = await EmailLog.find(query)
      .select("_id recipientEmail ccEmails category subject status error retryCount createdAt")
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    return { success: true as const, data: JSON.parse(JSON.stringify(logs)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function retryFailedEmail(logId: string, organizationId?: string) {
  try {
    const { organizationId: scopedOrgId } = await requireOrgAdmin(organizationId, {
      allowSecondary: false,
      allowDeveloper: true,
    });
    await connectDB();

    const log = await EmailLog.findOne({
      _id: logId,
      organizationId: new mongoose.Types.ObjectId(scopedOrgId),
    });
    if (!log) return { success: false as const, error: "Email log entry not found." };
    if (log.status !== "FAILED") {
      return { success: false as const, error: "Only FAILED emails can be retried." };
    }
    if (!log.htmlBody && !log.textBody) {
      return { success: false as const, error: "Stored email body unavailable for retry." };
    }

    const ctx = await getOrgMailContext(scopedOrgId);
    if (!ctx) {
      return { success: false as const, error: "SMTP is disabled or not configured." };
    }

    const res = await sendRawOrgEmail({
      organizationId: scopedOrgId,
      context: ctx,
      to: log.recipientEmail,
      cc: log.ccEmails || [],
      recipientUserId: log.recipientUserId?.toString(),
      category: log.category,
      subject: log.subject,
      html: log.htmlBody || `<p>${log.textBody || ""}</p>`,
      text: log.textBody || log.subject,
      bypassQuota: true,
    });

    if (!res.sent) {
      log.retryCount = (log.retryCount || 0) + 1;
      log.error = res.error || "Retry failed";
      await log.save();
      return { success: false as const, error: res.error || "Retry failed." };
    }

    log.status = "SENT";
    log.error = undefined;
    log.retryCount = (log.retryCount || 0) + 1;
    log.messageId = res.messageId;
    await log.save();

    return { success: true as const };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * Uploads an organization logo image to Cloudinary and saves it to `emailTemplateConfig.logoUrl`.
 */
export async function uploadEmailTemplateLogo(formData: FormData) {
  try {
    const requestedOrgId = (formData.get("organizationId") as string) || undefined;
    const { organizationId: scopedOrgId } = await requireOrgAdmin(requestedOrgId, {
      allowSecondary: false,
      allowDeveloper: true,
    });
    const file = formData.get("logo") as File | null;
    if (!file || !(file instanceof File) || file.size <= 0) {
      return { success: false as const, error: "Please choose a valid logo image (JPG, PNG, or WebP)." };
    }

    const uploadedUrl = await uploadValidatedImage(file, {
      organizationId: scopedOrgId,
      category: "logos",
    });
    if (!uploadedUrl) {
      return { success: false as const, error: "Logo upload failed. Check image format/size (max 5MB)." };
    }

    await connectDB();
    await Organization.findByIdAndUpdate(scopedOrgId, {
      $set: { "emailTemplateConfig.logoUrl": uploadedUrl },
    });

    revalidatePath("/dashboard/settings");
    return { success: true as const, logoUrl: uploadedUrl };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

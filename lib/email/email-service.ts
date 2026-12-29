import mongoose from "mongoose";
import connectDB from "@/lib/db";
import EmailLog, { type EmailCategory } from "@/lib/models/EmailLog";
import User from "@/lib/models/User";
import type { IEmailSettings } from "@/lib/models/Organization";
import {
  getFallbackMailContext,
  getOrgMailContext,
  type OrgMailContext,
} from "@/lib/email/transporter";
import {
  isValidEmailAddress,
  resolveRecipientsForUser,
} from "@/lib/email/recipient-resolver";

/**
 * Returns current Nepal Standard Time (UTC+5:45) YYYY-MM-DD date string.
 */
export function getNptDateKey(date: Date = new Date()): string {
  const nptMs = date.getTime() + 345 * 60 * 1000;
  const d = new Date(nptMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function getNptStartOfDayUtc(date: Date = new Date()): Date {
  const nptMs = date.getTime() + 345 * 60 * 1000;
  const d = new Date(nptMs);
  const midnightNptAsUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0);
  return new Date(midnightNptAsUtc - 345 * 60 * 1000);
}

export type EmailSettingGate = keyof Omit<
  IEmailSettings,
  "birthdayCustomMessage" | "dailyQuotaLimit"
>;

export interface SendRawOrgEmailParams {
  organizationId?: string | null;
  context?: OrgMailContext | null;
  to: string;
  cc?: string[];
  recipientUserId?: string;
  category: EmailCategory;
  settingGate?: EmailSettingGate;
  subject: string;
  html: string;
  text: string;
  dedupeKey?: string;
  bypassQuota?: boolean;
}

export interface SendEmailResult {
  sent: boolean;
  skipped?: boolean;
  error?: string;
  messageId?: string;
}

/**
 * Low-level safe, non-blocking, deduplicated, logged email sender.
 * NEVER throws — safe to invoke after financial DB commits.
 */
export async function sendRawOrgEmail(params: SendRawOrgEmailParams): Promise<SendEmailResult> {
  try {
    if (!isValidEmailAddress(params.to)) {
      return { sent: false, skipped: true, error: "Invalid recipient email" };
    }

    await connectDB();
    const ctx =
      params.context ||
      (params.organizationId
        ? await getOrgMailContext(params.organizationId)
        : await getFallbackMailContext());

    if (!ctx) {
      return { sent: false, skipped: true, error: "SMTP not enabled or not configured" };
    }

    if (params.settingGate && !ctx.emailSettings[params.settingGate]) {
      return { sent: false, skipped: true, error: `Disabled by ${params.settingGate}` };
    }

    // Deduplication check so cron / retries never double-email a member
    if (params.dedupeKey) {
      const alreadySent = await EmailLog.exists({
        dedupeKey: params.dedupeKey,
        status: "SENT",
      });
      if (alreadySent) {
        return { sent: false, skipped: true, error: "Already sent (deduplicated)" };
      }
    }

    // Daily Gmail quota protection (always let SECURITY / TEST through!)
    const isPriority =
      params.bypassQuota || params.category === "SECURITY" || params.category === "TEST";
    if (!isPriority) {
      const sentToday = await EmailLog.countDocuments({
        organizationId: new mongoose.Types.ObjectId(ctx.organizationId),
        status: "SENT",
        createdAt: { $gte: getNptStartOfDayUtc() },
      });
      if (sentToday >= ctx.emailSettings.dailyQuotaLimit) {
        await EmailLog.create({
          organizationId: new mongoose.Types.ObjectId(ctx.organizationId),
          recipientUserId: params.recipientUserId
            ? new mongoose.Types.ObjectId(params.recipientUserId)
            : undefined,
          recipientEmail: params.to.trim().toLowerCase(),
          ccEmails: (params.cc || []).filter(isValidEmailAddress),
          category: params.category,
          subject: params.subject,
          status: "SKIPPED",
          error: `Daily email quota (${ctx.emailSettings.dailyQuotaLimit}) reached`,
          dedupeKey: params.dedupeKey,
        });
        return { sent: false, skipped: true, error: "Daily quota reached" };
      }
    }

    const cleanTo = params.to.trim().toLowerCase();
    const cleanCc = Array.from(
      new Set(
        (params.cc || [])
          .map((e) => e.trim().toLowerCase())
          .filter((e) => isValidEmailAddress(e) && e !== cleanTo)
      )
    );

    const info = await ctx.transporter.sendMail({
      from: ctx.fromHeader,
      to: cleanTo,
      ...(cleanCc.length > 0 ? { cc: cleanCc } : {}),
      ...(ctx.replyTo ? { replyTo: ctx.replyTo } : {}),
      subject: params.subject,
      html: params.html,
      text: params.text,
    });

    await EmailLog.create({
      organizationId: new mongoose.Types.ObjectId(ctx.organizationId),
      recipientUserId: params.recipientUserId
        ? new mongoose.Types.ObjectId(params.recipientUserId)
        : undefined,
      recipientEmail: cleanTo,
      ccEmails: cleanCc,
      category: params.category,
      subject: params.subject,
      status: "SENT",
      messageId: info.messageId,
      dedupeKey: params.dedupeKey,
    });

    return { sent: true, messageId: info.messageId };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    try {
      await connectDB();
      await EmailLog.create({
        organizationId: params.organizationId
          ? new mongoose.Types.ObjectId(params.organizationId)
          : undefined,
        recipientUserId: params.recipientUserId
          ? new mongoose.Types.ObjectId(params.recipientUserId)
          : undefined,
        recipientEmail: String(params.to || "unknown").toLowerCase(),
        ccEmails: (params.cc || []).filter(isValidEmailAddress),
        category: params.category,
        subject: params.subject,
        htmlBody: params.html,
        textBody: params.text,
        status: "FAILED",
        error: errorMsg.slice(0, 500),
        dedupeKey: params.dedupeKey,
      });
    } catch {
      // Ignore secondary logging failure
    }
    return { sent: false, error: errorMsg };
  }
}

/**
 * Smart user-targeted email dispatcher:
 * Automatically applies Minor -> Parent routing and Family-Link CC preferences!
 */
export async function sendEmailToMember(params: {
  organizationId: string;
  userId: string;
  category: EmailCategory;
  settingGate?: EmailSettingGate;
  allowFamilyCc?: boolean;
  isSecurityEmail?: boolean;
  dedupeKey?: string;
  build: (args: {
    ctx: OrgMailContext;
    recipientName: string;
    minorBanner?: string;
  }) => { subject: string; html: string; text: string };
}): Promise<SendEmailResult> {
  try {
    const ctx = await getOrgMailContext(params.organizationId);
    if (!ctx) return { sent: false, skipped: true, error: "SMTP not configured" };
    if (params.settingGate && !ctx.emailSettings[params.settingGate]) {
      return { sent: false, skipped: true, error: `Disabled by ${params.settingGate}` };
    }

    const resolved = await resolveRecipientsForUser(params.userId, {
      allowFamilyCc: params.allowFamilyCc ?? true,
      isSecurityEmail: params.isSecurityEmail ?? false,
    });
    if (!resolved.to) {
      return { sent: false, skipped: true, error: resolved.skippedReason || "No recipient" };
    }

    const built = params.build({
      ctx,
      recipientName: resolved.recipientName,
      minorBanner: resolved.minorBanner,
    });

    return sendRawOrgEmail({
      organizationId: params.organizationId,
      context: ctx,
      to: resolved.to,
      cc: resolved.cc,
      recipientUserId: params.userId,
      category: params.category,
      settingGate: params.settingGate,
      subject: built.subject,
      html: built.html,
      text: built.text,
      dedupeKey: params.dedupeKey,
      bypassQuota: params.isSecurityEmail,
    });
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Notifies Primary & Secondary Admins of an organization via SMTP (e.g., pending deposit/loan screenshot).
 */
export async function sendEmailToOrgAdmins(params: {
  organizationId: string;
  category: EmailCategory;
  settingGate?: EmailSettingGate;
  dedupeKeyPrefix?: string;
  build: (args: { ctx: OrgMailContext; adminName: string }) => {
    subject: string;
    html: string;
    text: string;
  };
}): Promise<{ sentCount: number; failedCount: number }> {
  try {
    const ctx = await getOrgMailContext(params.organizationId);
    if (!ctx) return { sentCount: 0, failedCount: 0 };
    if (params.settingGate && !ctx.emailSettings[params.settingGate]) {
      return { sentCount: 0, failedCount: 0 };
    }

    const admins = (await User.find({
      organizationId: new mongoose.Types.ObjectId(params.organizationId),
      isActive: true,
      isMinor: { $ne: true },
      $or: [{ role: "ADMIN" }, { isSecondaryAdmin: true }],
    })
      .select("_id name email notificationPrefs")
      .lean()) as Array<{
      _id: { toString(): string };
      name: string;
      email: string;
      notificationPrefs?: { email?: boolean };
    }>;

    let sentCount = 0;
    let failedCount = 0;
    for (const adm of admins) {
      if (adm.notificationPrefs?.email === false) continue;
      if (!isValidEmailAddress(adm.email)) continue;
      const built = params.build({ ctx, adminName: adm.name });
      const res = await sendRawOrgEmail({
        organizationId: params.organizationId,
        context: ctx,
        to: adm.email,
        recipientUserId: adm._id.toString(),
        category: params.category,
        subject: built.subject,
        html: built.html,
        text: built.text,
        dedupeKey: params.dedupeKeyPrefix
          ? `${params.dedupeKeyPrefix}:${adm._id.toString()}`
          : undefined,
      });
      if (res.sent) sentCount++;
      else if (!res.skipped) failedCount++;
    }
    return { sentCount, failedCount };
  } catch {
    return { sentCount: 0, failedCount: 0 };
  }
}

/**
 * Gently paced batch sender (chunks of 5) for broadcasts, audit reports, rate revisions & special occasions.
 * Deduplicates shared emails (e.g., parent + minor sharing one email get 1 broadcast email, not duplicates!).
 */
export async function sendBatchOrgEmails(params: {
  organizationId: string;
  userIds?: string[];
  targetRole?: "USER" | "ADMIN" | "ALL";
  category: EmailCategory;
  settingGate?: EmailSettingGate;
  dedupeKeyPrefix?: string;
  buildForUser: (args: {
    ctx: OrgMailContext;
    user: { _id: string; name: string; email: string; accountNumber?: string };
  }) => { subject: string; html: string; text: string };
}): Promise<{ sentCount: number; failedCount: number; skippedCount: number }> {
  try {
    const ctx = await getOrgMailContext(params.organizationId);
    if (!ctx) return { sentCount: 0, failedCount: 0, skippedCount: 0 };
    if (params.settingGate && !ctx.emailSettings[params.settingGate]) {
      return { sentCount: 0, failedCount: 0, skippedCount: 0 };
    }

    const query: Record<string, unknown> = {
      organizationId: new mongoose.Types.ObjectId(params.organizationId),
      isActive: true,
      isMinor: { $ne: true }, // Broadcasts go to major/guardian accounts (minors share parent email!)
    };

    if (params.userIds && params.userIds.length > 0) {
      query._id = { $in: params.userIds.map((id) => new mongoose.Types.ObjectId(id)) };
    } else if (params.targetRole === "USER") {
      query.role = "USER";
    } else if (params.targetRole === "ADMIN") {
      query.$or = [{ role: "ADMIN" }, { isSecondaryAdmin: true }];
    }

    const users = (await User.find(query)
      .select("_id name email accountNumber notificationPrefs")
      .lean()) as Array<{
      _id: { toString(): string };
      name: string;
      email: string;
      accountNumber?: string;
      notificationPrefs?: { email?: boolean };
    }>;

    // Deduplicate by lowercase email so a household never gets duplicate broadcast emails
    const seenEmails = new Set<string>();
    const uniqueUsers = users.filter((u) => {
      if (u.notificationPrefs?.email === false) return false;
      if (!isValidEmailAddress(u.email)) return false;
      const key = u.email.trim().toLowerCase();
      if (seenEmails.has(key)) return false;
      seenEmails.add(key);
      return true;
    });

    let sentCount = 0;
    let failedCount = 0;
    let skippedCount = 0;

    const CHUNK = 5;
    for (let i = 0; i < uniqueUsers.length; i += CHUNK) {
      const slice = uniqueUsers.slice(i, i + CHUNK);
      const results = await Promise.all(
        slice.map((u) => {
          const built = params.buildForUser({
            ctx,
            user: {
              _id: u._id.toString(),
              name: u.name,
              email: u.email,
              accountNumber: u.accountNumber,
            },
          });
          return sendRawOrgEmail({
            organizationId: params.organizationId,
            context: ctx,
            to: u.email,
            recipientUserId: u._id.toString(),
            category: params.category,
            subject: built.subject,
            html: built.html,
            text: built.text,
            dedupeKey: params.dedupeKeyPrefix
              ? `${params.dedupeKeyPrefix}:${u._id.toString()}`
              : undefined,
          });
        })
      );

      for (const r of results) {
        if (r.sent) sentCount++;
        else if (r.skipped) skippedCount++;
        else failedCount++;
      }
    }

    return { sentCount, failedCount, skippedCount };
  } catch {
    return { sentCount: 0, failedCount: 0, skippedCount: 0 };
  }
}

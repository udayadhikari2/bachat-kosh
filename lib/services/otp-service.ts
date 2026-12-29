import crypto from "crypto";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import EmailOtp, { type OtpPurpose } from "@/lib/models/EmailOtp";
import { sha256Hex } from "@/lib/email/crypto";
import { getNptDateKey, sendRawOrgEmail } from "@/lib/email/email-service";
import { getFallbackMailContext, getOrgMailContext } from "@/lib/email/transporter";
import { buildOtpEmail } from "@/lib/email/templates";

export const MAX_OTP_PER_DAY = 5;
export const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
export const OTP_RESEND_COOLDOWN_MS = 45 * 1000; // 45 seconds between resends
export const MAX_OTP_VERIFY_ATTEMPTS = 5;

/**
 * Pure daily-limit evaluator (unit tested in Vitest).
 */
export function evaluateOtpQuota(
  existing: { sentCount: number; lastSentAt: Date } | null,
  now: Date = new Date()
):
  | { allowed: true; nextCount: number; remainingAfter: number }
  | { allowed: false; reason: "DAILY_LIMIT" | "COOLDOWN"; retryAfterSeconds?: number; error: string } {
  if (!existing) {
    return { allowed: true, nextCount: 1, remainingAfter: MAX_OTP_PER_DAY - 1 };
  }
  if (existing.sentCount >= MAX_OTP_PER_DAY) {
    return {
      allowed: false,
      reason: "DAILY_LIMIT",
      error: `Maximum ${MAX_OTP_PER_DAY} OTP sends per day reached. Please try again tomorrow (after midnight NPT) or contact your administrator.`,
    };
  }
  const elapsed = now.getTime() - new Date(existing.lastSentAt).getTime();
  if (elapsed < OTP_RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
    return {
      allowed: false,
      reason: "COOLDOWN",
      retryAfterSeconds: waitSec,
      error: `Please wait ${waitSec} second(s) before requesting another OTP.`,
    };
  }
  const nextCount = existing.sentCount + 1;
  return {
    allowed: true,
    nextCount,
    remainingAfter: Math.max(0, MAX_OTP_PER_DAY - nextCount),
  };
}

export async function issueEmailOtp(params: {
  email: string;
  purpose: OtpPurpose;
  recipientName: string;
  userId?: string;
  organizationId?: string | null;
  targetNewEmail?: string;
}): Promise<
  | { success: true; remainingToday: number; expiresInMinutes: number }
  | { success: false; error: string; retryAfterSeconds?: number; remainingToday?: number }
> {
  await connectDB();
  const cleanEmail = params.email.trim().toLowerCase();
  const nptDateKey = getNptDateKey();
  const now = new Date();

  const existing = await EmailOtp.findOne({
    email: cleanEmail,
    purpose: params.purpose,
    nptDateKey,
  });

  const quota = evaluateOtpQuota(
    existing ? { sentCount: existing.sentCount, lastSentAt: existing.lastSentAt } : null,
    now
  );
  if (!quota.allowed) {
    return {
      success: false,
      error: quota.error,
      retryAfterSeconds: quota.retryAfterSeconds,
      remainingToday: quota.reason === "DAILY_LIMIT" ? 0 : Math.max(0, MAX_OTP_PER_DAY - (existing?.sentCount || 0)),
    };
  }

  // Ensure SMTP is configured before consuming quota
  const ctx = params.organizationId
    ? (await getOrgMailContext(params.organizationId)) || (await getFallbackMailContext())
    : await getFallbackMailContext();

  if (!ctx) {
    return {
      success: false,
      error:
        "Email service (Google SMTP) is not configured yet. Please contact your organization administrator.",
    };
  }

  const otpCode = String(crypto.randomInt(100000, 1000000));
  const codeHash = sha256Hex(`${cleanEmail}:${params.purpose}:${otpCode}`);
  const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MS);

  const built = buildOtpEmail({
    orgName: ctx.orgName,
    templateConfig: ctx.templateConfig,
    recipientName: params.recipientName,
    otpCode,
    purpose: params.purpose,
    remainingToday: quota.remainingAfter,
    targetNewEmail: params.targetNewEmail,
  });

  const mailRes = await sendRawOrgEmail({
    organizationId: ctx.organizationId,
    context: ctx,
    to: cleanEmail,
    recipientUserId: params.userId,
    category: "SECURITY",
    subject: built.subject,
    html: built.html,
    text: built.text,
    bypassQuota: true,
  });

  if (!mailRes.sent) {
    return {
      success: false,
      error: `Failed to deliver OTP email (${mailRes.error || "SMTP error"}). Please try again or contact your administrator.`,
    };
  }

  if (existing) {
    existing.codeHash = codeHash;
    existing.sentCount = quota.nextCount;
    existing.attempts = 0;
    existing.lastSentAt = now;
    existing.expiresAt = expiresAt;
    existing.consumedAt = undefined;
    if (params.targetNewEmail) existing.targetNewEmail = params.targetNewEmail.trim().toLowerCase();
    await existing.save();
  } else {
    await EmailOtp.create({
      email: cleanEmail,
      userId: params.userId ? new mongoose.Types.ObjectId(params.userId) : undefined,
      organizationId: params.organizationId
        ? new mongoose.Types.ObjectId(params.organizationId)
        : undefined,
      purpose: params.purpose,
      targetNewEmail: params.targetNewEmail?.trim().toLowerCase(),
      nptDateKey,
      codeHash,
      sentCount: 1,
      attempts: 0,
      lastSentAt: now,
      expiresAt,
    });
  }

  return {
    success: true,
    remainingToday: quota.remainingAfter,
    expiresInMinutes: Math.round(OTP_EXPIRY_MS / 60_000),
  };
}

export async function verifyAndConsumeEmailOtp(params: {
  email: string;
  purpose: OtpPurpose;
  code: string;
  targetNewEmail?: string;
}): Promise<
  | { success: true; userId?: string; targetNewEmail?: string }
  | { success: false; error: string }
> {
  await connectDB();
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanCode = String(params.code || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleanCode)) {
    return { success: false, error: "Please enter a valid 6-digit OTP code." };
  }

  const record = await EmailOtp.findOne({
    email: cleanEmail,
    purpose: params.purpose,
    consumedAt: { $exists: false },
  }).sort({ lastSentAt: -1 });

  if (!record) {
    return { success: false, error: "No active OTP found. Please request a new OTP." };
  }
  if (record.expiresAt.getTime() < Date.now()) {
    return { success: false, error: "This OTP has expired (10-minute limit). Please request a new one." };
  }
  if (record.attempts >= MAX_OTP_VERIFY_ATTEMPTS) {
    return {
      success: false,
      error: "Too many incorrect OTP attempts. Please request a fresh OTP.",
    };
  }
  if (
    params.targetNewEmail &&
    record.targetNewEmail &&
    record.targetNewEmail !== params.targetNewEmail.trim().toLowerCase()
  ) {
    return { success: false, error: "OTP does not match the requested email address." };
  }

  const expectedHash = sha256Hex(`${cleanEmail}:${params.purpose}:${cleanCode}`);
  const a = Buffer.from(record.codeHash, "hex");
  const b = Buffer.from(expectedHash, "hex");
  const matched = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!matched) {
    record.attempts += 1;
    await record.save();
    const left = Math.max(0, MAX_OTP_VERIFY_ATTEMPTS - record.attempts);
    return {
      success: false,
      error:
        left > 0
          ? `Incorrect OTP code. ${left} attempt(s) remaining.`
          : "Too many incorrect OTP attempts. Please request a fresh OTP.",
    };
  }

  record.consumedAt = new Date();
  await record.save();

  return {
    success: true,
    userId: record.userId?.toString(),
    targetNewEmail: record.targetNewEmail,
  };
}

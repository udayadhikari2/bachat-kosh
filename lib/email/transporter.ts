import nodemailer from "nodemailer";
import connectDB from "@/lib/db";
import Organization, {
  type IEmailSettings,
  type IEmailTemplateConfig,
  type ISmtpConfig,
} from "@/lib/models/Organization";
import { decryptSecret } from "@/lib/email/crypto";
import { resolveEmailTemplateConfig } from "@/lib/email/templates";

export const DEFAULT_EMAIL_SETTINGS: IEmailSettings = {
  depositNotifications: true,
  loanNotifications: true,
  loanDueReminders: true,
  depositReminders: true,
  auditReportEmails: true,
  rateRevisionEmails: true,
  welcomeEmails: true,
  birthdayWishes: true,
  birthdayCustomMessage: "",
  familyLinkEmails: true,
  minorAge16Alerts: true,
  adminPendingAlerts: true,
  dailyQuotaLimit: 450,
};

export function resolveEmailSettings(raw?: Partial<IEmailSettings> | null): IEmailSettings {
  return {
    depositNotifications: raw?.depositNotifications !== false,
    loanNotifications: raw?.loanNotifications !== false,
    loanDueReminders: raw?.loanDueReminders !== false,
    depositReminders: raw?.depositReminders !== false,
    auditReportEmails: raw?.auditReportEmails !== false,
    rateRevisionEmails: raw?.rateRevisionEmails !== false,
    welcomeEmails: raw?.welcomeEmails !== false,
    birthdayWishes: raw?.birthdayWishes !== false,
    birthdayCustomMessage: String(raw?.birthdayCustomMessage || "").trim().slice(0, 500),
    familyLinkEmails: raw?.familyLinkEmails !== false,
    minorAge16Alerts: raw?.minorAge16Alerts !== false,
    adminPendingAlerts: raw?.adminPendingAlerts !== false,
    dailyQuotaLimit: Math.max(
      20,
      Math.min(5000, Number(raw?.dailyQuotaLimit) || DEFAULT_EMAIL_SETTINGS.dailyQuotaLimit)
    ),
  };
}

export interface OrgMailContext {
  organizationId: string;
  orgName: string;
  transporter: nodemailer.Transporter;
  fromHeader: string;
  replyTo?: string;
  emailSettings: IEmailSettings;
  templateConfig: IEmailTemplateConfig;
}

export function buildNodemailerTransport(params: {
  provider?: "GOOGLE" | "CUSTOM";
  host?: string;
  port?: number;
  secure?: boolean;
  user: string;
  pass: string;
}) {
  const isGoogle = params.provider !== "CUSTOM";
  const host = isGoogle ? "smtp.gmail.com" : String(params.host || "smtp.gmail.com").trim();
  const port = Number(params.port) || (isGoogle ? 465 : 587);
  const secure = typeof params.secure === "boolean" ? params.secure : port === 465;

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: {
      user: params.user.trim(),
      pass: params.pass.trim(),
    },
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
    socketTimeout: 20_000,
  });
}

/**
 * Loads an organization's decrypted Google/Custom SMTP transporter.
 * Returns null cleanly if SMTP is disabled or not yet configured.
 */
export async function getOrgMailContext(
  organizationId?: string | null
): Promise<OrgMailContext | null> {
  if (!organizationId) return null;
  await connectDB();

  const org = (await Organization.findById(organizationId)
    .select("+smtpConfig.authPassEncrypted")
    .lean()) as {
    _id: { toString(): string };
    name: string;
    smtpConfig?: ISmtpConfig;
    emailSettings?: Partial<IEmailSettings>;
    emailTemplateConfig?: Partial<IEmailTemplateConfig>;
  } | null;

  if (!org?.smtpConfig?.enabled) return null;
  if (!org.smtpConfig.user || !org.smtpConfig.authPassEncrypted) return null;

  let pass = "";
  try {
    pass = decryptSecret(org.smtpConfig.authPassEncrypted);
  } catch {
    return null;
  }
  if (!pass) return null;

  const transporter = buildNodemailerTransport({
    provider: org.smtpConfig.provider,
    host: org.smtpConfig.host,
    port: org.smtpConfig.port,
    secure: org.smtpConfig.secure,
    user: org.smtpConfig.user,
    pass,
  });

  const displayName = (org.smtpConfig.fromName || org.name || "Hamro Bachat").replace(
    /["\r\n]/g,
    ""
  );
  const fromHeader = `"${displayName}" <${org.smtpConfig.user}>`;

  return {
    organizationId: org._id.toString(),
    orgName: org.name,
    transporter,
    fromHeader,
    replyTo: org.smtpConfig.replyTo || undefined,
    emailSettings: resolveEmailSettings(org.emailSettings),
    templateConfig: resolveEmailTemplateConfig(org.emailTemplateConfig),
  };
}

/**
 * Finds the first enabled SMTP org context for platform-level security emails
 * (e.g. DEVELOPER forgot-password when user has no organizationId).
 */
export async function getFallbackMailContext(): Promise<OrgMailContext | null> {
  await connectDB();
  const org = (await Organization.findOne({ "smtpConfig.enabled": true })
    .select("_id")
    .lean()) as { _id: { toString(): string } } | null;
  if (!org) return null;
  return getOrgMailContext(org._id.toString());
}

export async function verifySmtpConnection(params: {
  provider?: "GOOGLE" | "CUSTOM";
  host?: string;
  port?: number;
  secure?: boolean;
  user: string;
  pass: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const transporter = buildNodemailerTransport(params);
    await transporter.verify();
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("535") || msg.toLowerCase().includes("badcredentials")) {
      return {
        ok: false,
        error:
          "Google rejected the email or App Password (535). Ensure 2-Step Verification is ON and use a 16-character Google App Password (not your regular Gmail password).",
      };
    }
    if (msg.toLowerCase().includes("econnrefused") || msg.toLowerCase().includes("etimedout")) {
      return {
        ok: false,
        error: "Could not reach SMTP server. Check host/port (465 SSL or 587 STARTTLS) and internet connectivity.",
      };
    }
    return { ok: false, error: msg };
  }
}

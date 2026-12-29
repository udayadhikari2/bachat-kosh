import type {
  EmailHeaderStyle,
  EmailLayoutPreset,
  IEmailTemplateConfig,
} from "@/lib/models/Organization";
import { formatNepaliDate } from "@/lib/domain/nepali-date";

export const DEFAULT_EMAIL_TEMPLATE_CONFIG: IEmailTemplateConfig = {
  layout: "MODERN",
  brandColor: "#059669",
  headerStyle: "SOLID",
  logoUrl: "",
  tagline: "Community Savings & Credit Cooperative",
  greetingPrefix: "Namaste {{name}},",
  footerText: "",
  portalBaseUrl: "https://bachat-kosh.vercel.app",
  depositButtonUrl: "",
  loanButtonUrl: "",
  reportButtonUrl: "",
  dashboardButtonUrl: "",
  loginButtonUrl: "",
  showDualDates: true,
  showPortalButton: true,
};

function sanitizeUrlInput(raw?: string | null): string {
  const s = String(raw || "").trim().slice(0, 500);
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  return "";
}

export function resolveEmailTemplateConfig(
  raw?: Partial<IEmailTemplateConfig> | null
): IEmailTemplateConfig {
  const layout: EmailLayoutPreset =
    raw?.layout === "CLASSIC" ||
    raw?.layout === "MINIMAL" ||
    raw?.layout === "FESTIVE"
      ? raw.layout
      : "MODERN";
  const headerStyle: EmailHeaderStyle =
    raw?.headerStyle === "SOFT" || raw?.headerStyle === "WHITE"
      ? raw.headerStyle
      : "SOLID";
  const colorRaw = String(raw?.brandColor || "").trim();
  const brandColor = /^#[0-9a-fA-F]{6}$/.test(colorRaw) ? colorRaw : "#059669";

  return {
    layout,
    brandColor,
    headerStyle,
    logoUrl: String(raw?.logoUrl || "").trim().slice(0, 500),
    tagline:
      String(raw?.tagline || "").trim().slice(0, 120) ||
      DEFAULT_EMAIL_TEMPLATE_CONFIG.tagline,
    greetingPrefix:
      String(raw?.greetingPrefix || "").trim().slice(0, 100) ||
      DEFAULT_EMAIL_TEMPLATE_CONFIG.greetingPrefix,
    footerText: String(raw?.footerText || "").trim().slice(0, 400),
    portalBaseUrl:
      sanitizeUrlInput(raw?.portalBaseUrl).replace(/\/+$/, "") ||
      DEFAULT_EMAIL_TEMPLATE_CONFIG.portalBaseUrl,
    depositButtonUrl: sanitizeUrlInput(raw?.depositButtonUrl),
    loanButtonUrl: sanitizeUrlInput(raw?.loanButtonUrl),
    reportButtonUrl: sanitizeUrlInput(raw?.reportButtonUrl),
    dashboardButtonUrl: sanitizeUrlInput(raw?.dashboardButtonUrl),
    loginButtonUrl: sanitizeUrlInput(raw?.loginButtonUrl),
    showDualDates: raw?.showDualDates !== false,
    showPortalButton: raw?.showPortalButton !== false,
  };
}

export function escapeHtml(input: unknown): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatMoney(n: number | undefined | null): string {
  const val = Number(n || 0);
  if (!Number.isFinite(val)) return "Rs. 0";
  const rounded = Math.round(val * 100) / 100;
  const hasDecimals = Math.abs(rounded - Math.trunc(rounded)) > 0.001;
  return `Rs. ${rounded.toLocaleString("en-IN", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function getPortalBaseUrl(templateConfig?: Partial<IEmailTemplateConfig> | null): string {
  const fromTpl = sanitizeUrlInput(templateConfig?.portalBaseUrl).replace(/\/+$/, "");
  if (fromTpl) return fromTpl;
  return (
    process.env.NEXTAUTH_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://bachat-kosh.vercel.app"
  ).replace(/\/+$/, "");
}

export function resolveEmailCtaUrl(
  templateConfig: Partial<IEmailTemplateConfig> | null | undefined,
  target: "deposit" | "loan" | "report" | "dashboard" | "login" | "settings"
): string {
  const cfg = resolveEmailTemplateConfig(templateConfig);
  const base = getPortalBaseUrl(cfg);
  switch (target) {
    case "deposit":
      return cfg.depositButtonUrl || `${base}/dashboard?tab=deposit`;
    case "loan":
      return cfg.loanButtonUrl || `${base}/dashboard?tab=loans`;
    case "report":
      return cfg.reportButtonUrl || `${base}/dashboard?tab=reports`;
    case "login":
      return cfg.loginButtonUrl || `${base}/login`;
    case "settings":
      return `${base}/dashboard?tab=settings`;
    case "dashboard":
    default:
      return cfg.dashboardButtonUrl || `${base}/dashboard`;
  }
}

export interface EmailRowItem {
  label: string;
  value: string;
  highlight?: boolean;
}

export interface DynamicEmailPayload {
  orgName: string;
  templateConfig?: Partial<IEmailTemplateConfig> | null;
  recipientName: string;
  badgeText?: string;
  badgeTone?: "emerald" | "amber" | "rose" | "indigo" | "slate";
  headline: string;
  introText: string;
  minorBanner?: string;
  rows?: EmailRowItem[];
  otpCode?: string;
  calloutText?: string;
  calloutTone?: "info" | "warning" | "success";
  ctaLabel?: string;
  ctaUrl?: string;
  dateStamp?: Date;
  overrideLayout?: EmailLayoutPreset;
}

const BADGE_PALETTE: Record<
  NonNullable<DynamicEmailPayload["badgeTone"]>,
  { bg: string; fg: string; border: string }
> = {
  emerald: { bg: "#ecfdf5", fg: "#047857", border: "#a7f3d0" },
  amber: { bg: "#fffbeb", fg: "#b45309", border: "#fde68a" },
  rose: { bg: "#fff1f2", fg: "#be123c", border: "#fecdd3" },
  indigo: { bg: "#eef2ff", fg: "#4338ca", border: "#c7d2fe" },
  slate: { bg: "#f1f5f9", fg: "#334155", border: "#cbd5e1" },
};

const CALLOUT_PALETTE: Record<
  NonNullable<DynamicEmailPayload["calloutTone"]>,
  { bg: string; fg: string; border: string }
> = {
  info: { bg: "#f0f9ff", fg: "#0369a1", border: "#bae6fd" },
  warning: { bg: "#fffbeb", fg: "#92400e", border: "#fde68a" },
  success: { bg: "#ecfdf5", fg: "#065f46", border: "#a7f3d0" },
};

/**
 * Dynamic email HTML + plain-text builder honoring Organization's live UI template settings.
 */
export function renderDynamicEmail(payload: DynamicEmailPayload): {
  html: string;
  text: string;
} {
  const cfg = resolveEmailTemplateConfig(payload.templateConfig);
  const layout = payload.overrideLayout || cfg.layout;
  const accent = cfg.brandColor;
  const nowDate = payload.dateStamp || new Date();
  const dateLabel = cfg.showDualDates ? formatNepaliDate(nowDate) : "";

  const greetingLine = (cfg.greetingPrefix || "Namaste {{name}},").replace(
    /\{\{\s*name\s*\}\}/gi,
    payload.recipientName || "Member"
  );

  const badge = payload.badgeText
    ? BADGE_PALETTE[payload.badgeTone || "emerald"]
    : null;

  const isClassic = layout === "CLASSIC";
  const isMinimal = layout === "MINIMAL";
  const isFestive = layout === "FESTIVE";

  const outerBg = isMinimal ? "#ffffff" : isFestive ? "#fffbeb" : "#f1f5f9";
  const cardBorder = isClassic
    ? `2px double ${accent}`
    : isFestive
      ? `2px solid ${accent}`
      : isMinimal
        ? "1px solid #e2e8f0"
        : "1px solid #e2e8f0";
  const cardRadius = isClassic ? "4px" : isMinimal ? "8px" : "16px";

  const headerBg =
    cfg.headerStyle === "SOLID"
      ? accent
      : cfg.headerStyle === "SOFT"
        ? "#f8fafc"
        : "#ffffff";
  const headerFg = cfg.headerStyle === "SOLID" ? "#ffffff" : "#0f172a";
  const headerSubFg = cfg.headerStyle === "SOLID" ? "#e2e8f0" : "#64748b";
  const headerBorderBottom =
    cfg.headerStyle === "SOLID"
      ? "none"
      : isMinimal
        ? `3px solid ${accent}`
        : `1px solid #e2e8f0`;

  const logoHtml = cfg.logoUrl
    ? `<img src="${escapeHtml(cfg.logoUrl)}" alt="${escapeHtml(payload.orgName)}" width="40" height="40" style="border-radius:10px;object-fit:cover;display:inline-block;vertical-align:middle;margin-right:10px;border:1px solid rgba(255,255,255,0.25);" />`
    : "";

  const rowsHtml =
    payload.rows && payload.rows.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
          ${payload.rows
            .map(
              (r, idx) => `<tr>
                <td style="padding:10px 14px;font-size:13px;color:#475569;border-bottom:${
                  idx === payload.rows!.length - 1 ? "none" : "1px solid #f1f5f9"
                };background:${r.highlight ? "#f8fafc" : "#ffffff"};">${escapeHtml(r.label)}</td>
                <td align="right" style="padding:10px 14px;font-size:13px;font-weight:${
                  r.highlight ? "700" : "600"
                };color:${r.highlight ? accent : "#0f172a"};border-bottom:${
                  idx === payload.rows!.length - 1 ? "none" : "1px solid #f1f5f9"
                };background:${r.highlight ? "#f8fafc" : "#ffffff"};font-variant-numeric:tabular-nums;">${escapeHtml(
                  r.value
                )}</td>
              </tr>`
            )
            .join("")}
        </table>`
      : "";

  const otpHtml = payload.otpCode
    ? `<div style="margin:22px 0;padding:18px;text-align:center;background:#f8fafc;border:2px dashed ${accent};border-radius:12px;">
         <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.4px;color:#64748b;font-weight:700;margin-bottom:6px;">One-Time Verification Code</div>
         <div style="font-size:32px;letter-spacing:8px;font-weight:800;color:${accent};font-family:monospace;">${escapeHtml(
           payload.otpCode
         )}</div>
       </div>`
    : "";

  const minorBannerHtml = payload.minorBanner
    ? `<div style="margin:0 0 16px 0;padding:10px 14px;border-radius:10px;background:#eef2ff;border:1px solid #c7d2fe;color:#3730a3;font-size:12px;font-weight:600;">
         ${escapeHtml(payload.minorBanner)}
       </div>`
    : "";

  const calloutPalette = payload.calloutText
    ? CALLOUT_PALETTE[payload.calloutTone || "info"]
    : null;
  const calloutHtml =
    payload.calloutText && calloutPalette
      ? `<div style="margin:16px 0;padding:12px 14px;border-radius:10px;background:${calloutPalette.bg};border:1px solid ${calloutPalette.border};color:${calloutPalette.fg};font-size:13px;line-height:1.5;">
           ${escapeHtml(payload.calloutText)}
         </div>`
      : "";

  const ctaHtml =
    cfg.showPortalButton && payload.ctaLabel && payload.ctaUrl
      ? `<div style="margin:24px 0 8px 0;text-align:${isClassic ? "left" : "center"};">
           <a href="${escapeHtml(payload.ctaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;border-radius:10px;background:${accent};color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;">
             ${escapeHtml(payload.ctaLabel)}
           </a>
         </div>`
      : "";

  const footerNote =
    cfg.footerText ||
    `This is an automated message from ${payload.orgName}. Please do not reply directly unless specified.`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(payload.headline)}</title>
</head>
<body style="margin:0;padding:0;background:${outerBg};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${outerBg};padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:${cardBorder};border-radius:${cardRadius};overflow:hidden;">
          <!-- Header -->
          <tr>
            <td style="padding:${isMinimal ? "20px 24px 14px" : "22px 26px"};background:${headerBg};color:${headerFg};border-bottom:${headerBorderBottom};">
              ${isFestive ? `<div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;opacity:0.9;margin-bottom:4px;font-weight:700;">✨ Special Cooperative Notice ✨</div>` : ""}
              <div style="font-size:20px;font-weight:800;letter-spacing:-0.02em;line-height:1.25;">
                ${logoHtml}<span style="vertical-align:middle;">${escapeHtml(payload.orgName)}</span>
              </div>
              ${
                cfg.tagline
                  ? `<div style="font-size:12px;color:${headerSubFg};margin-top:4px;">${escapeHtml(cfg.tagline)}</div>`
                  : ""
              }
              ${
                dateLabel
                  ? `<div style="font-size:11px;color:${headerSubFg};margin-top:6px;">Date: ${escapeHtml(dateLabel)}</div>`
                  : ""
              }
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:26px;">
              ${minorBannerHtml}
              ${
                badge && payload.badgeText
                  ? `<div style="display:inline-block;padding:4px 10px;border-radius:999px;background:${badge.bg};border:1px solid ${badge.border};color:${badge.fg};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:12px;">${escapeHtml(
                      payload.badgeText
                    )}</div>`
                  : ""
              }
              <h1 style="margin:0 0 12px 0;font-size:20px;font-weight:800;color:#0f172a;line-height:1.3;">
                ${escapeHtml(payload.headline)}
              </h1>
              <p style="margin:0 0 10px 0;font-size:14px;color:#334155;line-height:1.6;font-weight:600;">
                ${escapeHtml(greetingLine)}
              </p>
              <p style="margin:0 0 14px 0;font-size:14px;color:#475569;line-height:1.65;white-space:pre-line;">
                ${escapeHtml(payload.introText)}
              </p>
              ${otpHtml}
              ${rowsHtml}
              ${calloutHtml}
              ${ctaHtml}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:16px 26px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;line-height:1.55;">
              <div>${escapeHtml(footerNote)}</div>
              <div style="margin-top:6px;color:#94a3b8;">Powered by Hamro Bachat Cooperative Portal</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textParts = [
    payload.orgName,
    dateLabel ? `Date: ${dateLabel}` : "",
    "----------------------------------------",
    payload.minorBanner || "",
    payload.headline,
    "",
    greetingLine,
    payload.introText,
    payload.otpCode ? `\nOTP CODE: ${payload.otpCode}\n` : "",
    ...(payload.rows || []).map((r) => `${r.label}: ${r.value}`),
    payload.calloutText ? `\nNote: ${payload.calloutText}` : "",
    cfg.showPortalButton && payload.ctaUrl ? `\nOpen Portal: ${payload.ctaUrl}` : "",
    "",
    footerNote,
  ].filter(Boolean);

  return { html, text: textParts.join("\n") };
}

/* -------------------------------------------------------------------------- */
/*  High-Level Cooperative Email Builders                                      */
/* -------------------------------------------------------------------------- */

export function buildDepositReceiptEmail(params: {
  orgName: string;
  templateConfig?: Partial<IEmailTemplateConfig> | null;
  memberName: string;
  accountNumber: string;
  month: string;
  baseAmount: number;
  fineApplied: number;
  advanceAdded: number;
  advanceUsed: number;
  totalCashPaid: number;
  newAdvanceBalance: number;
  minorBanner?: string;
  paidByFamilyName?: string;
}) {
  const baseUrl = getPortalBaseUrl();
  const rows: EmailRowItem[] = [
    { label: "Member / Account", value: `${params.memberName} (#${params.accountNumber})` },
    { label: "Deposit Month (BS)", value: params.month },
    { label: "Monthly Savings", value: formatMoney(params.baseAmount) },
  ];
  if (params.fineApplied > 0) {
    rows.push({ label: "Late Fine Applied", value: formatMoney(params.fineApplied) });
  }
  if (params.advanceAdded > 0) {
    rows.push({ label: "Advance Added to Wallet", value: `+ ${formatMoney(params.advanceAdded)}` });
  }
  if (params.advanceUsed > 0) {
    rows.push({ label: "Wallet Credit Used", value: `- ${formatMoney(params.advanceUsed)}` });
  }
  rows.push({ label: "Total Paid / Recorded", value: formatMoney(params.totalCashPaid), highlight: true });
  rows.push({ label: "Updated Advance Wallet", value: formatMoney(params.newAdvanceBalance) });

  const subjectPrefix = params.minorBanner ? `[Minor: ${params.memberName}] ` : "";
  const rendered = renderDynamicEmail({
    orgName: params.orgName,
    templateConfig: params.templateConfig,
    recipientName: params.memberName,
    minorBanner: params.minorBanner,
    badgeText: "Deposit Approved",
    badgeTone: "emerald",
    headline: `Monthly Deposit Confirmed — ${params.month}`,
    introText: params.paidByFamilyName
      ? `Your monthly deposit for ${params.month} (submitted via family bundle by ${params.paidByFamilyName}) has been approved and posted to your account.`
      : `Your monthly savings deposit for ${params.month} has been approved and posted to your cooperative ledger.`,
    rows,
    ctaLabel: "View My Deposits",
    ctaUrl: resolveEmailCtaUrl(params.templateConfig, "deposit"),
  });

  return {
    subject: `${subjectPrefix}Deposit Approved — ${params.month} (${formatMoney(params.totalCashPaid)})`,
    ...rendered,
  };
}

export function buildBundledFamilyDepositEmail(params: {
  orgName: string;
  templateConfig?: Partial<IEmailTemplateConfig> | null;
  submitterName: string;
  month: string;
  items: Array<{ name: string; accountNumber: string; amount: number; fine: number }>;
  totalAmount: number;
  status: "SUBMITTED" | "APPROVED";
}) {
  const baseUrl = getPortalBaseUrl();
  const rows: EmailRowItem[] = params.items.map((it) => ({
    label: `${it.name} (#${it.accountNumber})`,
    value:
      it.fine > 0
        ? `${formatMoney(it.amount)} + Fine ${formatMoney(it.fine)}`
        : formatMoney(it.amount),
  }));
  rows.push({
    label: `Total Family Bundle (${params.items.length} accounts)`,
    value: formatMoney(params.totalAmount),
    highlight: true,
  });

  const isApproved = params.status === "APPROVED";
  const rendered = renderDynamicEmail({
    orgName: params.orgName,
    templateConfig: params.templateConfig,
    recipientName: params.submitterName,
    badgeText: isApproved ? "Family Bundle Approved" : "Family Bundle Submitted",
    badgeTone: isApproved ? "emerald" : "indigo",
    headline: isApproved
      ? `Consolidated Family Deposit Receipt — ${params.month}`
      : `Family Deposit Bundle Received — ${params.month}`,
    introText: isApproved
      ? `Your bundled family deposit covering ${params.items.length} account(s) for ${params.month} has been approved.`
      : `We received your bundled family deposit covering ${params.items.length} account(s) for ${params.month}. It is now awaiting administrator verification.`,
    rows,
    ctaLabel: "Open Deposit Ledger",
    ctaUrl: resolveEmailCtaUrl(params.templateConfig, "deposit"),
  });

  return {
    subject: isApproved
      ? `Family Deposit Approved — ${params.month} (${formatMoney(params.totalAmount)})`
      : `Family Deposit Submitted — ${params.month} (${formatMoney(params.totalAmount)})`,
    ...rendered,
  };
}

export function buildLoanDisbursedEmail(params: {
  orgName: string;
  templateConfig?: Partial<IEmailTemplateConfig> | null;
  borrowerName: string;
  accountNumber: string;
  principalAmount: number;
  interestRate: number;
  serviceChargeRate: number;
  serviceChargeAmount: number;
  netCashDisbursed: number;
  disbursedDate: Date;
  dueDate: Date;
  renewalPeriodDays: number;
}) {
  const baseUrl = getPortalBaseUrl();
  const rendered = renderDynamicEmail({
    orgName: params.orgName,
    templateConfig: params.templateConfig,
    recipientName: params.borrowerName,
    badgeText: "Loan Disbursed",
    badgeTone: "indigo",
    headline: `Loan Sanctioned & Activated — ${formatMoney(params.principalAmount)}`,
    introText: `Your cooperative loan has been officially disbursed. Please review your loan terms and renewal deadline below.`,
    rows: [
      { label: "Borrower", value: `${params.borrowerName} (#${params.accountNumber})` },
      { label: "Sanctioned Principal", value: formatMoney(params.principalAmount), highlight: true },
      { label: "Interest Rate", value: `${params.interestRate}% p.a.` },
      {
        label: `Service Charge (${params.serviceChargeRate}%)`,
        value: formatMoney(params.serviceChargeAmount),
      },
      { label: "Net Cash Disbursed", value: formatMoney(params.netCashDisbursed) },
      { label: "Disbursement Date", value: formatNepaliDate(params.disbursedDate) },
      {
        label: `Renewal / Due Date (${params.renewalPeriodDays}d)`,
        value: formatNepaliDate(params.dueDate),
        highlight: true,
      },
    ],
    calloutText:
      "To renew your loan at term end, both accrued interest and the renewal fee must be settled on or before the due date to avoid overdue penalty interest.",
    calloutTone: "info",
    ctaLabel: "View Loan 360° Summary",
    ctaUrl: resolveEmailCtaUrl(params.templateConfig, "loan"),
  });

  return {
    subject: `Loan Disbursed — ${formatMoney(params.principalAmount)} (Due ${formatNepaliDate(params.dueDate)})`,
    ...rendered,
  };
}

export function buildLoanPaymentEmail(params: {
  orgName: string;
  templateConfig?: Partial<IEmailTemplateConfig> | null;
  borrowerName: string;
  accountNumber: string;
  totalPaid: number;
  principalPaid: number;
  interestPaid: number;
  penaltyPaid: number;
  renewalFeePaid: number;
  remainingPrincipal: number;
  isFullySettled: boolean;
  wasDurationRenewed: boolean;
  dueDate?: Date | null;
  paymentDate: Date;
}) {
  const baseUrl = getPortalBaseUrl();
  const rows: EmailRowItem[] = [
    { label: "Borrower", value: `${params.borrowerName} (#${params.accountNumber})` },
    { label: "Payment Date", value: formatNepaliDate(params.paymentDate) },
    { label: "Total Amount Received", value: formatMoney(params.totalPaid), highlight: true },
  ];
  if (params.principalPaid > 0) rows.push({ label: "Principal Reduced", value: formatMoney(params.principalPaid) });
  if (params.interestPaid > 0) rows.push({ label: "Interest Paid", value: formatMoney(params.interestPaid) });
  if (params.renewalFeePaid > 0) rows.push({ label: "Renewal Fee Paid", value: formatMoney(params.renewalFeePaid) });
  if (params.penaltyPaid > 0) rows.push({ label: "Overdue Penalty Paid", value: formatMoney(params.penaltyPaid) });

  rows.push({
    label: "Remaining Loan Principal",
    value: params.isFullySettled ? "Rs. 0 (CLEARED)" : formatMoney(params.remainingPrincipal),
    highlight: true,
  });

  if (!params.isFullySettled && params.dueDate) {
    rows.push({
      label: params.wasDurationRenewed ? "New Renewed Due Date" : "Existing Due Date (Unchanged)",
      value: formatNepaliDate(params.dueDate),
    });
  }

  let calloutText: string | undefined;
  let calloutTone: "info" | "warning" | "success" = "info";
  if (params.isFullySettled) {
    calloutText =
      "Congratulations! Your loan is 100% cleared with zero pending principal, interest, or penalty.";
    calloutTone = "success";
  } else if (!params.wasDurationRenewed && params.interestPaid > 0) {
    calloutText =
      "Note: Because the renewal fee was not paid in this transaction, your original loan due date remains unchanged until the renewal fee is settled.";
    calloutTone = "warning";
  }

  const rendered = renderDynamicEmail({
    orgName: params.orgName,
    templateConfig: params.templateConfig,
    recipientName: params.borrowerName,
    badgeText: params.isFullySettled
      ? "Loan Fully Settled"
      : params.wasDurationRenewed
        ? "Loan Renewed"
        : "Loan Payment Receipt",
    badgeTone: params.isFullySettled ? "emerald" : "indigo",
    headline: params.isFullySettled
      ? "Loan Fully Cleared — No Dues Confirmation"
      : `Loan Payment Recorded — ${formatMoney(params.totalPaid)}`,
    introText: params.isFullySettled
      ? "Thank you! Your final loan settlement has been verified and your loan account is now closed."
      : "Your loan repayment has been verified and applied to your loan ledger. Here is your itemized breakdown:",
    rows,
    calloutText,
    calloutTone,
    ctaLabel: "Open Loan Statement",
    ctaUrl: resolveEmailCtaUrl(params.templateConfig, "loan"),
  });

  return {
    subject: params.isFullySettled
      ? `Loan Cleared — Thank You (${formatMoney(params.totalPaid)})`
      : `Loan Payment Confirmed — ${formatMoney(params.totalPaid)}`,
    ...rendered,
  };
}

export function buildLoanReminderEmail(params: {
  orgName: string;
  templateConfig?: Partial<IEmailTemplateConfig> | null;
  borrowerName: string;
  accountNumber: string;
  principalBalance: number;
  accruedInterest: number;
  accruedPenalty: number;
  renewalFee: number;
  totalToSettle: number;
  totalToRenew: number;
  daysRemaining: number;
  dueDate: Date;
}) {
  const baseUrl = getPortalBaseUrl();
  const isOverdue = params.daysRemaining < 0;
  const overdueDays = Math.abs(params.daysRemaining);
  const urgencyLabel = isOverdue
    ? `Overdue by ${overdueDays} Day${overdueDays === 1 ? "" : "s"}`
    : params.daysRemaining === 0
      ? "Due Today"
      : `${params.daysRemaining} Day${params.daysRemaining === 1 ? "" : "s"} Remaining`;

  const rendered = renderDynamicEmail({
    orgName: params.orgName,
    templateConfig: params.templateConfig,
    recipientName: params.borrowerName,
    badgeText: isOverdue ? "Loan Overdue Alert" : "Loan Renewal Reminder",
    badgeTone: isOverdue || params.daysRemaining <= 3 ? "rose" : "amber",
    headline: isOverdue
      ? `Action Required: Loan Overdue (${overdueDays} Days)`
      : `Loan Renewal / Settlement Reminder — ${urgencyLabel}`,
    introText: isOverdue
      ? `Your cooperative loan passed its due date (${formatNepaliDate(params.dueDate)}) ${overdueDays} day(s) ago. Please pay the renewal dues or settle your loan promptly to prevent further overdue penalty.`
      : `Friendly reminder: Your cooperative loan has ${urgencyLabel.toLowerCase()} before its scheduled due date (${formatNepaliDate(params.dueDate)}). Below is your live payable summary as of today:`,
    rows: [
      { label: "Borrower", value: `${params.borrowerName} (#${params.accountNumber})` },
      { label: "Status / Remaining Time", value: urgencyLabel, highlight: true },
      { label: "Loan Due Date", value: formatNepaliDate(params.dueDate) },
      { label: "Remaining Principal", value: formatMoney(params.principalBalance) },
      { label: "Accrued Regular Interest", value: formatMoney(params.accruedInterest) },
      ...(params.accruedPenalty > 0
        ? [{ label: "Accrued Overdue Penalty", value: formatMoney(params.accruedPenalty) }]
        : []),
      { label: "Renewal Fee", value: formatMoney(params.renewalFee) },
      { label: "Amount to Renew Loan", value: formatMoney(params.totalToRenew), highlight: true },
      { label: "Total to Fully Settle Today", value: formatMoney(params.totalToSettle), highlight: true },
    ],
    calloutText:
      "You can upload your bank transfer receipt directly from the Loans tab in your member portal for instant admin verification.",
    calloutTone: isOverdue ? "warning" : "info",
    ctaLabel: "Submit Loan Payment",
    ctaUrl: resolveEmailCtaUrl(params.templateConfig, "loan"),
  });

  return {
    subject: isOverdue
      ? `Loan Overdue (${overdueDays}d) — Payable ${formatMoney(params.totalToSettle)}`
      : `Loan Reminder (${urgencyLabel}) — Due ${formatNepaliDate(params.dueDate)}`,
    ...rendered,
  };
}

export function buildDepositReminderEmail(params: {
  orgName: string;
  templateConfig?: Partial<IEmailTemplateConfig> | null;
  memberName: string;
  accountNumber: string;
  unpaidMonths: string[];
  monthlyAmount: number;
  lateFee: number;
  hasPastUnpaid: boolean;
  minorBanner?: string;
}) {
  const baseUrl = getPortalBaseUrl();
  const subjectPrefix = params.minorBanner ? `[Minor: ${params.memberName}] ` : "";
  const rendered = renderDynamicEmail({
    orgName: params.orgName,
    templateConfig: params.templateConfig,
    recipientName: params.memberName,
    minorBanner: params.minorBanner,
    badgeText: params.hasPastUnpaid ? "Overdue Savings" : "Monthly Savings Reminder",
    badgeTone: params.hasPastUnpaid ? "rose" : "amber",
    headline: params.hasPastUnpaid
      ? `Unpaid Monthly Deposit (${params.unpaidMonths.length} Month${params.unpaidMonths.length > 1 ? "s" : ""})`
      : `Upcoming Monthly Deposit — ${params.unpaidMonths[0] || "Current Month"}`,
    introText: params.hasPastUnpaid
      ? `Our records show unpaid monthly savings deposit(s) for ${params.unpaidMonths.slice(0, 4).join(", ")}. Please submit your deposit promptly to keep your cooperative savings up to date.`
      : `Friendly reminder to submit your monthly savings deposit for ${params.unpaidMonths[0] || "this month"} before month-end to avoid a flat Rs. ${params.lateFee} late fee.`,
    rows: [
      { label: "Member / Account", value: `${params.memberName} (#${params.accountNumber})` },
      { label: "Unpaid Month(s)", value: params.unpaidMonths.slice(0, 4).join(", ") },
      { label: "Monthly Saving Amount", value: formatMoney(params.monthlyAmount), highlight: true },
      { label: "Late Fee (Past Months)", value: `${formatMoney(params.lateFee)} / month` },
    ],
    calloutText:
      "If you have already made this payment, please kindly ignore this reminder.",
    calloutTone: "info",
    ctaLabel: "Upload Monthly Deposit",
    ctaUrl: resolveEmailCtaUrl(params.templateConfig, "deposit"),
  });

  return {
    subject: `${subjectPrefix}${
      params.hasPastUnpaid
        ? `Overdue Deposit Reminder — ${params.unpaidMonths[0] || ""}`
        : `Monthly Deposit Reminder — ${params.unpaidMonths[0] || ""}`
    }`,
    ...rendered,
  };
}

export function buildOtpEmail(params: {
  orgName: string;
  templateConfig?: Partial<IEmailTemplateConfig> | null;
  recipientName: string;
  otpCode: string;
  purpose: "FORGOT_PASSWORD" | "CHANGE_EMAIL" | "FIRST_LOGIN_ACTIVATION";
  remainingToday: number;
  targetNewEmail?: string;
}) {
  const isReset = params.purpose === "FORGOT_PASSWORD";
  const isActivation = params.purpose === "FIRST_LOGIN_ACTIVATION";
  const badgeText = isActivation
    ? "Account Activation OTP"
    : isReset
      ? "Password Recovery OTP"
      : "Email Verification OTP";
  const headline = isActivation
    ? "Confirm Your Email & Activate Your Account"
    : isReset
      ? "Your Password Reset Verification Code"
      : "Verify Your New Email Address";
  const introText = isActivation
    ? `Welcome to ${params.orgName}! Because this is your first sign-in from this email address, please enter the 6-digit verification code below within 10 minutes to confirm this email belongs to you and activate your member portal:`
    : isReset
      ? "We received a request to reset your Hamro Bachat account password. Enter the 6-digit verification code below within 10 minutes:"
      : `You requested to change your account email address to ${params.targetNewEmail || "this email"}. Enter the 6-digit verification code below within 10 minutes to confirm:`;

  const rendered = renderDynamicEmail({
    orgName: params.orgName,
    templateConfig: params.templateConfig,
    recipientName: params.recipientName,
    badgeText,
    badgeTone: isActivation ? "emerald" : "indigo",
    headline,
    introText,
    otpCode: params.otpCode,
    rows: [
      { label: "Code Valid For", value: "10 Minutes" },
      { label: "OTP Resends Remaining Today", value: `${params.remainingToday} of 5` },
    ],
    calloutText:
      "Never share this OTP code with anyone — cooperative administrators will never ask for your OTP. If you did not try to sign in, please notify your cooperative administrator.",
    calloutTone: "warning",
  });

  return {
    subject: isActivation
      ? `${params.otpCode} — Activate Your ${params.orgName} Account`
      : isReset
        ? `${params.otpCode} — Password Reset OTP (${params.orgName})`
        : `${params.otpCode} — Verify New Email (${params.orgName})`,
    ...rendered,
  };
}

/**
 * Rich post-activation Welcome Note sent once a member confirms their email via First-Login OTP.
 * Gives them their full Account Number, Login Credentials reference, and Profile Summary to keep for the future.
 */
export function buildActivatedWelcomeProfileEmail(params: {
  orgName: string;
  templateConfig?: Partial<IEmailTemplateConfig> | null;
  memberName: string;
  nickname?: string;
  accountNumber: string;
  email: string;
  phoneNumber?: string;
  committeeRole?: string;
  monthlyDepositAmount: number;
  joinedMonth?: string;
  bankName?: string;
  bankAccountNo?: string;
}) {
  const baseUrl = getPortalBaseUrl();
  const rows: EmailRowItem[] = [
    { label: "Member Full Name", value: params.nickname ? `${params.memberName} (${params.nickname})` : params.memberName },
    { label: "Account Number (Save for Future)", value: `#${params.accountNumber}`, highlight: true },
    { label: "Login Username (Verified Email)", value: params.email, highlight: true },
    { label: "Password Status", value: "Verified & Active (Use Forgot Password OTP anytime)" },
    { label: "Committee Role", value: params.committeeRole || "Sadasya (Member)" },
  ];
  if (params.phoneNumber) {
    rows.push({ label: "Phone Number", value: params.phoneNumber });
  }
  rows.push({
    label: "Monthly Savings Contribution",
    value: formatMoney(params.monthlyDepositAmount),
  });
  if (params.joinedMonth) {
    rows.push({ label: "Savings Start Month (BS)", value: params.joinedMonth });
  }
  if (params.bankName && params.bankAccountNo) {
    rows.push({
      label: "Cooperative Bank Account",
      value: `${params.bankName} — ${params.bankAccountNo}`,
    });
  }

  const rendered = renderDynamicEmail({
    orgName: params.orgName,
    templateConfig: params.templateConfig,
    recipientName: params.memberName,
    badgeText: "Account Activated & Verified",
    badgeTone: "emerald",
    headline: `Welcome to ${params.orgName}!`,
    introText: `Your email address has been verified and your member portal is now officially activated. Please keep this email saved for future reference — it contains your Account Number, login username, and cooperative profile summary.`,
    rows,
    calloutText:
      "Tip: You can enable Fingerprint / Face ID Biometric Login inside Settings -> Security for quick 1-tap access on your mobile PWA. Sessions automatically sign out every 24 hours for your protection.",
    calloutTone: "success",
    ctaLabel: "Open My Member Portal",
    ctaUrl: resolveEmailCtaUrl(params.templateConfig, "dashboard"),
    overrideLayout: "FESTIVE",
  });

  return {
    subject: `Welcome to ${params.orgName} — Account #${params.accountNumber} Activated!`,
    ...rendered,
  };
}

export function buildWelcomeEmail(params: {
  orgName: string;
  templateConfig?: Partial<IEmailTemplateConfig> | null;
  memberName: string;
  accountNumber: string;
  email: string;
  monthlyDepositAmount: number;
  entryNavPaid?: number;
  joinedMonth?: string;
  isMinor?: boolean;
  minorBanner?: string;
}) {
  const baseUrl = getPortalBaseUrl();
  const rows: EmailRowItem[] = [
    { label: "Member Name", value: params.memberName },
    { label: "Account Number", value: `#${params.accountNumber}`, highlight: true },
    {
      label: "Login Access",
      value: params.isMinor
        ? "Accessible via Parent/Guardian Account Switcher"
        : params.email,
    },
    { label: "Monthly Deposit Rule", value: formatMoney(params.monthlyDepositAmount) },
  ];
  if (params.joinedMonth) {
    rows.push({ label: "Monthly Savings Start", value: params.joinedMonth });
  }
  if (params.entryNavPaid && params.entryNavPaid > 0) {
    rows.push({
      label: "Entry NAV Capital Paid",
      value: formatMoney(params.entryNavPaid),
      highlight: true,
    });
  }

  const rendered = renderDynamicEmail({
    orgName: params.orgName,
    templateConfig: params.templateConfig,
    recipientName: params.memberName,
    minorBanner: params.minorBanner,
    badgeText: "Welcome Aboard",
    badgeTone: "emerald",
    headline: `Welcome to ${params.orgName}!`,
    introText: params.isMinor
      ? `A minor savings account has been opened for ${params.memberName}. As Parent/Guardian, you can view and manage this account anytime by switching profiles inside your member portal.`
      : `Welcome to our savings cooperative! Your member account is now active. Sign in to view your savings ledger, submit monthly deposits, track loans, and download audited monthly reports.`,
    rows,
    ctaLabel: "Open Member Portal",
    ctaUrl: resolveEmailCtaUrl(params.templateConfig, "login"),
    overrideLayout: "FESTIVE",
  });

  return {
    subject: params.minorBanner
      ? `[Minor: ${params.memberName}] Welcome to ${params.orgName}!`
      : `Welcome to ${params.orgName} — Account #${params.accountNumber}`,
    ...rendered,
  };
}

export function buildBirthdayEmail(params: {
  orgName: string;
  templateConfig?: Partial<IEmailTemplateConfig> | null;
  memberName: string;
  customMessage?: string;
  minorBanner?: string;
}) {
  const baseUrl = getPortalBaseUrl();
  const body =
    params.customMessage?.trim() ||
    `Wishing you a very Happy Birthday filled with good health, joy, and financial prosperity! Thank you for being a valued member of the ${params.orgName} family.`;

  const rendered = renderDynamicEmail({
    orgName: params.orgName,
    templateConfig: params.templateConfig,
    recipientName: params.memberName,
    minorBanner: params.minorBanner,
    badgeText: "Happy Birthday",
    badgeTone: "amber",
    headline: `🎂 Happy Birthday, ${params.memberName}!`,
    introText: body,
    ctaLabel: "Visit Cooperative Portal",
    ctaUrl: resolveEmailCtaUrl(params.templateConfig, "dashboard"),
    overrideLayout: "FESTIVE",
  });

  return {
    subject: params.minorBanner
      ? `🎂 Happy Birthday ${params.memberName}! — Warm Wishes from ${params.orgName}`
      : `🎂 Happy Birthday, ${params.memberName}! — ${params.orgName}`,
    ...rendered,
  };
}

export function buildAuditReportEmail(params: {
  orgName: string;
  templateConfig?: Partial<IEmailTemplateConfig> | null;
  recipientName: string;
  monthStr: string;
}) {
  const baseUrl = getPortalBaseUrl();
  const rendered = renderDynamicEmail({
    orgName: params.orgName,
    templateConfig: params.templateConfig,
    recipientName: params.recipientName,
    badgeText: "Audited Report Published",
    badgeTone: "emerald",
    headline: `Monthly Audited Statement Ready — ${params.monthStr}`,
    introText: `${params.orgName} has officially verified and published the audited financial statement up to ${params.monthStr}. You can review the cooperative balance sheet and download your official PDF copy from the Reports tab.`,
    rows: [{ label: "Published Period (BS)", value: params.monthStr, highlight: true }],
    ctaLabel: "Download Audited Report",
    ctaUrl: resolveEmailCtaUrl(params.templateConfig, "report"),
  });

  return {
    subject: `Audited Financial Report Published — ${params.monthStr} (${params.orgName})`,
    ...rendered,
  };
}

export function buildOccasionEmail(params: {
  orgName: string;
  templateConfig?: Partial<IEmailTemplateConfig> | null;
  recipientName: string;
  title: string;
  message: string;
  isFestive?: boolean;
}) {
  const baseUrl = getPortalBaseUrl();
  const rendered = renderDynamicEmail({
    orgName: params.orgName,
    templateConfig: params.templateConfig,
    recipientName: params.recipientName,
    badgeText: params.isFestive ? "Special Occasion" : "Cooperative Notice",
    badgeTone: params.isFestive ? "amber" : "indigo",
    headline: params.title,
    introText: params.message,
    ctaLabel: "Open Member Portal",
    ctaUrl: resolveEmailCtaUrl(params.templateConfig, "dashboard"),
    overrideLayout: params.isFestive ? "FESTIVE" : undefined,
  });

  return {
    subject: `${params.title} — ${params.orgName}`,
    ...rendered,
  };
}

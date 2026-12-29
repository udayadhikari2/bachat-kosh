"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  Mail,
  KeyRound,
  Save,
  Loader2,
  Send,
  Palette,
  Bell,
  History,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  HelpCircle,
  Eye,
  EyeOff,
  Sparkles,
  Upload,
  Link2,
  Trash2,
} from "lucide-react";
import {
  getOrgEmailLogs,
  getSmtpSettings,
  retryFailedEmail,
  saveSmtpSettings,
  testOrgSmtpConnection,
  uploadEmailTemplateLogo,
} from "@/lib/actions/smtp";
import {
  renderDynamicEmail,
  resolveEmailCtaUrl,
  DEFAULT_EMAIL_TEMPLATE_CONFIG,
} from "@/lib/email/templates";
import type {
  EmailHeaderStyle,
  EmailLayoutPreset,
  IEmailSettings,
  IEmailTemplateConfig,
} from "@/lib/models/Organization";

const BRAND_SWATCHES = [
  { label: "Emerald", hex: "#059669" },
  { label: "Indigo", hex: "#4f46e5" },
  { label: "Royal Blue", hex: "#2563eb" },
  { label: "Teal", hex: "#0d9488" },
  { label: "Amber", hex: "#d97706" },
  { label: "Crimson", hex: "#e11d48" },
  { label: "Slate", hex: "#1e293b" },
];

type SubTab = "connection" | "template" | "events" | "logs";
type PreviewSample = "deposit" | "loan" | "otp" | "birthday";

export default function SmtpSettingsSection({
  organizationId,
  adminEmail,
}: {
  organizationId: string;
  adminEmail?: string;
}) {
  const [subTab, setSubTab] = useState<SubTab>("connection");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [testing, setTesting] = useState(false);
  const [orgName, setOrgName] = useState("Hamro Bachat");
  const [sentTodayCount, setSentTodayCount] = useState(0);
  const [showGuide, setShowGuide] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState(adminEmail || "");

  // Connection form state
  const [smtp, setSmtp] = useState({
    enabled: false,
    provider: "GOOGLE" as "GOOGLE" | "CUSTOM",
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    user: "",
    authPass: "",
    hasPassword: false,
    maskedPass: "",
    fromName: "",
    replyTo: "",
    lastTestedAt: null as string | null,
    lastTestStatus: null as "OK" | "FAILED" | null,
    lastTestMessage: "",
  });

  // Event toggles
  const [emailSettings, setEmailSettings] = useState<IEmailSettings>({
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
  });

  // Dynamic template UI state
  const [templateConfig, setTemplateConfig] = useState<IEmailTemplateConfig>(
    DEFAULT_EMAIL_TEMPLATE_CONFIG
  );
  const [previewSample, setPreviewSample] = useState<PreviewSample>("deposit");

  // Delivery logs
  const [logs, setLogs] = useState<any[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logFilter, setLogFilter] = useState<"ALL" | "SENT" | "FAILED" | "SKIPPED">("ALL");
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSmtpSettings(organizationId);
      if (res.success && "data" in res && res.data) {
        setOrgName(res.data.orgName);
        setSentTodayCount(res.data.sentTodayCount || 0);
        setSmtp({
          enabled: res.data.smtp.enabled,
          provider: res.data.smtp.provider,
          host: res.data.smtp.host,
          port: res.data.smtp.port,
          secure: res.data.smtp.secure,
          user: res.data.smtp.user,
          authPass: "",
          hasPassword: res.data.smtp.hasPassword,
          maskedPass: res.data.smtp.maskedPass,
          fromName: res.data.smtp.fromName,
          replyTo: res.data.smtp.replyTo,
          lastTestedAt: res.data.smtp.lastTestedAt
            ? String(res.data.smtp.lastTestedAt)
            : null,
          lastTestStatus: res.data.smtp.lastTestStatus,
          lastTestMessage: res.data.smtp.lastTestMessage,
        });
        setEmailSettings(res.data.emailSettings);
        setTemplateConfig(res.data.templateConfig);
      }
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  const loadLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const res = await getOrgEmailLogs({ organizationId, status: logFilter, limit: 80 });
      if (res.success && "data" in res) {
        setLogs(res.data || []);
      }
    } finally {
      setLogsLoading(false);
    }
  }, [organizationId, logFilter]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (subTab === "logs") {
      loadLogs();
    }
  }, [subTab, loadLogs]);

  const handleQuickEnableSmtp = async (nextEnabled: boolean) => {
    setSmtp((s) => ({ ...s, enabled: nextEnabled }));
    // Auto-save immediately if credentials are already configured!
    if (smtp.user && (smtp.hasPassword || smtp.authPass)) {
      setSaving(true);
      try {
        const res = await saveSmtpSettings({
          organizationId,
          smtp: {
            enabled: nextEnabled,
            provider: smtp.provider,
            host: smtp.host,
            port: Number(smtp.port) || 465,
            secure: smtp.secure,
            user: smtp.user,
            authPass: smtp.authPass || undefined,
            fromName: smtp.fromName,
            replyTo: smtp.replyTo,
          },
        });
        if (!res.success) {
          setSmtp((s) => ({ ...s, enabled: !nextEnabled }));
          toast.error(("error" in res && res.error) || "Could not update SMTP status");
          return;
        }
        toast.success(
          nextEnabled
            ? "Google SMTP is now ENABLED and active for all emails & OTPs!"
            : "Google SMTP paused."
        );
        await loadSettings();
      } finally {
        setSaving(false);
      }
    }
  };

  const handleSaveAll = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      const res = await saveSmtpSettings({
        organizationId,
        smtp: {
          enabled: smtp.enabled,
          provider: smtp.provider,
          host: smtp.host,
          port: Number(smtp.port) || 465,
          secure: smtp.secure,
          user: smtp.user,
          authPass: smtp.authPass || undefined,
          fromName: smtp.fromName,
          replyTo: smtp.replyTo,
        },
        emailSettings,
        templateConfig,
      });
      if (!res.success) {
        toast.error(("error" in res && res.error) || "Could not save SMTP settings");
        return;
      }
      toast.success("Email / SMTP settings and template design saved!");
      await loadSettings();
    } finally {
      setSaving(false);
    }
  };

  const handleTestSmtp = async () => {
    setTesting(true);
    try {
      const res = await testOrgSmtpConnection({
        organizationId,
        testRecipientEmail: testEmailTo.trim() || adminEmail,
        override: {
          provider: smtp.provider,
          host: smtp.host,
          port: Number(smtp.port) || 465,
          secure: smtp.secure,
          user: smtp.user,
          authPass: smtp.authPass || undefined,
          fromName: smtp.fromName,
        },
      });
      if (!res.success) {
        toast.error(("error" in res && res.error) || "SMTP test failed");
      } else {
        toast.success(res.message || "SMTP test email sent!");
      }
      await loadSettings();
    } finally {
      setTesting(false);
    }
  };

  const handleLogoUpload = async (file: File | null) => {
    if (!file) return;
    setUploadingLogo(true);
    try {
      const fd = new FormData();
      fd.append("organizationId", organizationId);
      fd.append("logo", file);
      const res = await uploadEmailTemplateLogo(fd);
      if (!res.success || !("logoUrl" in res)) {
        toast.error(("error" in res && res.error) || "Logo upload failed");
        return;
      }
      setTemplateConfig((c) => ({ ...c, logoUrl: res.logoUrl }));
      toast.success("Email template logo uploaded!");
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRetryLog = async (logId: string) => {
    setRetryingId(logId);
    try {
      const res = await retryFailedEmail(logId, organizationId);
      if (!res.success) {
        toast.error(("error" in res && res.error) || "Retry failed");
      } else {
        toast.success("Email resent successfully!");
        loadLogs();
      }
    } finally {
      setRetryingId(null);
    }
  };

  const previewHtml = useMemo(() => {
    if (previewSample === "deposit") {
      return renderDynamicEmail({
        orgName,
        templateConfig,
        recipientName: "Apsana Paudel",
        badgeText: "Deposit Approved",
        badgeTone: "emerald",
        headline: "Monthly Deposit Confirmed — Poush 2083",
        introText:
          "Your monthly savings deposit for Poush 2083 has been approved and posted to your cooperative ledger.",
        rows: [
          { label: "Member / Account", value: "Apsana Paudel (#800417)" },
          { label: "Monthly Savings", value: "Rs. 1,000" },
          { label: "Late Fine", value: "Rs. 30" },
          { label: "Total Paid", value: "Rs. 1,030", highlight: true },
        ],
        ctaLabel: "View My Deposits",
        ctaUrl: resolveEmailCtaUrl(templateConfig, "deposit"),
      }).html;
    }
    if (previewSample === "loan") {
      return renderDynamicEmail({
        orgName,
        templateConfig,
        recipientName: "Bijay Adhikari",
        badgeText: "Loan Renewal Reminder",
        badgeTone: "amber",
        headline: "Loan Renewal Reminder — 7 Days Remaining",
        introText:
          "Friendly reminder: Your cooperative loan has 7 days remaining before its due date. Here is your live payable summary:",
        rows: [
          { label: "Remaining Principal", value: "Rs. 1,00,000" },
          { label: "Accrued Interest", value: "Rs. 5,918" },
          { label: "Renewal Fee (0.5%)", value: "Rs. 500" },
          { label: "Amount to Renew Loan", value: "Rs. 6,418", highlight: true },
          { label: "Total to Fully Settle", value: "Rs. 1,05,918", highlight: true },
        ],
        ctaLabel: "Submit Loan Payment",
        ctaUrl: resolveEmailCtaUrl(templateConfig, "loan"),
      }).html;
    }
    if (previewSample === "otp") {
      return renderDynamicEmail({
        orgName,
        templateConfig,
        recipientName: "Sajan Gurung",
        badgeText: "Password Recovery OTP",
        badgeTone: "indigo",
        headline: "Your Password Reset Verification Code",
        introText:
          "Enter the 6-digit verification code below within 10 minutes to reset your password:",
        otpCode: "482916",
        rows: [
          { label: "Valid For", value: "10 Minutes" },
          { label: "OTP Resends Remaining Today", value: "4 of 5" },
        ],
        calloutText: "Never share this OTP code with anyone.",
        calloutTone: "warning",
      }).html;
    }
    return renderDynamicEmail({
      orgName,
      templateConfig,
      recipientName: "Hemkala Adhikari",
      badgeText: "Happy Birthday",
      badgeTone: "amber",
      headline: "🎂 Happy Birthday, Hemkala Adhikari!",
      introText:
        emailSettings.birthdayCustomMessage ||
        `Wishing you a very Happy Birthday filled with good health, joy, and financial prosperity from the ${orgName} family!`,
      ctaLabel: "Visit Cooperative Portal",
      ctaUrl: resolveEmailCtaUrl(templateConfig, "dashboard"),
      overrideLayout: "FESTIVE",
    }).html;
  }, [orgName, templateConfig, previewSample, emailSettings.birthdayCustomMessage]);

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
        Loading Email &amp; Google SMTP configuration...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Mail className="w-4 h-4 text-emerald-600" />
            Google SMTP &amp; Dynamic Email Automation
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure your Gmail App Password, customize outgoing email templates live, and monitor
            deliveries. Sent today (NPT):{" "}
            <strong className="text-slate-700 dark:text-slate-200">
              {sentTodayCount} / {emailSettings.dailyQuotaLimit}
            </strong>
          </p>
        </div>

        <label
          className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border cursor-pointer transition-colors ${
            smtp.enabled
              ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200"
              : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200"
          }`}
        >
          <input
            type="checkbox"
            checked={smtp.enabled}
            disabled={saving}
            onChange={(e) => handleQuickEnableSmtp(e.target.checked)}
            className="rounded border-slate-300 text-emerald-600"
          />
          <span className="text-xs font-bold">
            {smtp.enabled ? "SMTP Enabled (Active)" : "SMTP Paused (Click to Enable)"}
          </span>
        </label>
      </div>

      {!smtp.enabled && smtp.hasPassword && smtp.user && (
        <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              <strong>Your Google SMTP credentials are saved &amp; verified, but SMTP is currently PAUSED.</strong>{" "}
              Enable it so Forgot Password OTPs, deposit receipts, and loan reminders can be delivered.
            </span>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleQuickEnableSmtp(true)}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0"
          >
            {saving ? "Enabling..." : "Enable SMTP Now"}
          </button>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 w-fit">
        {(
          [
            ["connection", "Google SMTP Setup", KeyRound],
            ["template", "Email UI Template", Palette],
            ["events", "Auto-Email Events", Bell],
            ["logs", "Delivery Logs", History],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              subTab === id
                ? "bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* SUB-TAB 1: CONNECTION */}
      {subTab === "connection" && (
        <form onSubmit={handleSaveAll} className="space-y-5">
          <div className="rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-500/10 p-3.5">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-bold text-indigo-800 dark:text-indigo-200 cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <HelpCircle className="w-4 h-4" />
                How to get your 16-character Google SMTP App Password
              </span>
              <span>{showGuide ? "Hide" : "Show steps"}</span>
            </button>
            {showGuide && (
              <ol className="mt-2.5 ml-4 list-decimal space-y-1 text-xs text-indigo-900/90 dark:text-indigo-200/90">
                <li>
                  Open your Google Account → <strong>Security</strong> and turn ON{" "}
                  <strong>2-Step Verification</strong>.
                </li>
                <li>
                  In the Security search bar, open <strong>App passwords</strong>, enter name{" "}
                  <em>&ldquo;Hamro Bachat&rdquo;</em>, and click <strong>Create</strong>.
                </li>
                <li>
                  Copy the generated 16-character key (spaces are automatically stripped) and paste
                  it in the <strong>Google App Password / Auth Key</strong> field below. It is
                  encrypted with AES-256-GCM before saving.
                </li>
              </ol>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                SMTP Provider
              </label>
              <select
                value={smtp.provider}
                onChange={(e) => {
                  const provider = e.target.value as "GOOGLE" | "CUSTOM";
                  setSmtp((s) => ({
                    ...s,
                    provider,
                    ...(provider === "GOOGLE"
                      ? { host: "smtp.gmail.com", port: 465, secure: true }
                      : {}),
                  }));
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="GOOGLE">Google SMTP (Gmail / Google Workspace)</option>
                <option value="CUSTOM">Custom SMTP Server</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Sender Display Name
              </label>
              <input
                type="text"
                value={smtp.fromName}
                onChange={(e) => setSmtp((s) => ({ ...s, fromName: e.target.value }))}
                placeholder={orgName}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Google / SMTP Email Address
              </label>
              <input
                type="email"
                value={smtp.user}
                onChange={(e) => setSmtp((s) => ({ ...s, user: e.target.value }))}
                placeholder="hamrobachat@gmail.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Google App Password / Auth Key{" "}
                {smtp.hasPassword && (
                  <span className="text-emerald-600 font-mono font-normal">
                    ({smtp.maskedPass})
                  </span>
                )}
              </label>
              <div className="relative">
                <input
                  type={showPass ? "text" : "password"}
                  value={smtp.authPass}
                  onChange={(e) => setSmtp((s) => ({ ...s, authPass: e.target.value }))}
                  placeholder={
                    smtp.hasPassword
                      ? "Leave blank to keep saved encrypted key"
                      : "xxxx xxxx xxxx xxxx"
                  }
                  className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Reply-To Email (Optional)
              </label>
              <input
                type="email"
                value={smtp.replyTo}
                onChange={(e) => setSmtp((s) => ({ ...s, replyTo: e.target.value }))}
                placeholder="treasurer@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            {smtp.provider === "CUSTOM" && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    SMTP Host
                  </label>
                  <input
                    type="text"
                    value={smtp.host}
                    onChange={(e) => setSmtp((s) => ({ ...s, host: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="flex gap-3">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Port
                    </label>
                    <input
                      type="number"
                      value={smtp.port}
                      onChange={(e) =>
                        setSmtp((s) => ({
                          ...s,
                          port: Number(e.target.value),
                          secure: Number(e.target.value) === 465,
                        }))
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <label className="flex items-center gap-2 pt-6 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={smtp.secure}
                      onChange={(e) => setSmtp((s) => ({ ...s, secure: e.target.checked }))}
                    />
                    SSL/TLS
                  </label>
                </div>
              </>
            )}
          </div>

          {smtp.lastTestStatus && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                smtp.lastTestStatus === "OK"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-300"
                  : "bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-300"
              }`}
            >
              {smtp.lastTestStatus === "OK" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>
                <strong>Last Test ({smtp.lastTestStatus}):</strong> {smtp.lastTestMessage}
              </span>
            </div>
          )}

          {/* Save + Test Connection Bar */}
          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save SMTP Settings
            </button>

            <div className="flex items-center gap-2 flex-1 min-w-[260px]">
              <input
                type="email"
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
                placeholder="Test recipient email"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <button
                type="button"
                disabled={testing}
                onClick={handleTestSmtp}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
              >
                {testing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                Verify &amp; Send Test Mail
              </button>
            </div>
          </div>
        </form>
      )}

      {/* SUB-TAB 2: DYNAMIC EMAIL UI TEMPLATE CUSTOMIZER + LIVE PREVIEW */}
      {subTab === "template" && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-5 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                Message Layout Preset
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["MODERN", "Modern Card", "Rounded, crisp receipts"],
                    ["CLASSIC", "Classic Ledger", "Formal double-border"],
                    ["MINIMAL", "Minimal Clean", "Light executive style"],
                    ["FESTIVE", "Festive / Warm", "Celebratory accent"],
                  ] as Array<[EmailLayoutPreset, string, string]>
                ).map(([id, title, desc]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTemplateConfig((c) => ({ ...c, layout: id }))}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      templateConfig.layout === id
                        ? "border-emerald-500 bg-emerald-50/50 dark:bg-emerald-500/10 ring-1 ring-emerald-500/30"
                        : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-950"
                    }`}
                  >
                    <p className="text-xs font-bold text-slate-900 dark:text-white">{title}</p>
                    <p className="text-[11px] text-slate-500">{desc}</p>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                Brand Accent Color
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {BRAND_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    onClick={() => setTemplateConfig((c) => ({ ...c, brandColor: sw.hex }))}
                    title={sw.label}
                    className={`w-7 h-7 rounded-full cursor-pointer border-2 transition-transform ${
                      templateConfig.brandColor.toLowerCase() === sw.hex
                        ? "scale-110 border-slate-900 dark:border-white"
                        : "border-transparent"
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
                <input
                  type="color"
                  value={templateConfig.brandColor}
                  onChange={(e) => setTemplateConfig((c) => ({ ...c, brandColor: e.target.value }))}
                  className="w-8 h-8 rounded cursor-pointer border border-slate-300"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Header Style
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(["SOLID", "SOFT", "WHITE"] as EmailHeaderStyle[]).map((hs) => (
                  <button
                    key={hs}
                    type="button"
                    onClick={() => setTemplateConfig((c) => ({ ...c, headerStyle: hs }))}
                    className={`py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                      templateConfig.headerStyle === hs
                        ? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : "border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    {hs}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Cooperative Tagline
              </label>
              <input
                type="text"
                value={templateConfig.tagline || ""}
                onChange={(e) => setTemplateConfig((c) => ({ ...c, tagline: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Greeting Format (use <code>{"{{name}}"}</code>)
              </label>
              <input
                type="text"
                value={templateConfig.greetingPrefix || ""}
                onChange={(e) =>
                  setTemplateConfig((c) => ({ ...c, greetingPrefix: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div className="space-y-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Organization Logo (Upload or URL)
              </label>
              <div className="flex items-center gap-3">
                {templateConfig.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={templateConfig.logoUrl}
                    alt="Email Logo"
                    className="w-11 h-11 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-[10px] text-slate-400 shrink-0">
                    No Logo
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer">
                    {uploadingLogo ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    {uploadingLogo ? "Uploading..." : "Upload Logo"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      disabled={uploadingLogo}
                      onChange={(e) => handleLogoUpload(e.target.files?.[0] || null)}
                    />
                  </label>
                  {templateConfig.logoUrl && (
                    <button
                      type="button"
                      onClick={() => setTemplateConfig((c) => ({ ...c, logoUrl: "" }))}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-500/30 text-rose-600 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      Remove
                    </button>
                  )}
                </div>
              </div>
              <input
                type="url"
                value={templateConfig.logoUrl || ""}
                onChange={(e) => setTemplateConfig((c) => ({ ...c, logoUrl: e.target.value }))}
                placeholder="Or paste HTTPS logo URL (https://...)"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div className="space-y-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-emerald-600" />
                Email Button &amp; Link URLs
              </p>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                  Portal Base URL (used for all buttons unless overridden)
                </label>
                <input
                  type="url"
                  value={templateConfig.portalBaseUrl || ""}
                  onChange={(e) =>
                    setTemplateConfig((c) => ({ ...c, portalBaseUrl: e.target.value }))
                  }
                  placeholder="https://bachat-kosh.vercel.app"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                  View Deposits Button URL
                </label>
                <input
                  type="url"
                  value={templateConfig.depositButtonUrl || ""}
                  onChange={(e) =>
                    setTemplateConfig((c) => ({ ...c, depositButtonUrl: e.target.value }))
                  }
                  placeholder={`${(templateConfig.portalBaseUrl || "https://bachat-kosh.vercel.app").replace(/\/+$/, "")}/dashboard?tab=deposit`}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                  View Loans / Payment Button URL
                </label>
                <input
                  type="url"
                  value={templateConfig.loanButtonUrl || ""}
                  onChange={(e) =>
                    setTemplateConfig((c) => ({ ...c, loanButtonUrl: e.target.value }))
                  }
                  placeholder={`${(templateConfig.portalBaseUrl || "https://bachat-kosh.vercel.app").replace(/\/+$/, "")}/dashboard?tab=loans`}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                  Audited Reports Button URL
                </label>
                <input
                  type="url"
                  value={templateConfig.reportButtonUrl || ""}
                  onChange={(e) =>
                    setTemplateConfig((c) => ({ ...c, reportButtonUrl: e.target.value }))
                  }
                  placeholder={`${(templateConfig.portalBaseUrl || "https://bachat-kosh.vercel.app").replace(/\/+$/, "")}/dashboard?tab=reports`}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                    Dashboard Button URL
                  </label>
                  <input
                    type="url"
                    value={templateConfig.dashboardButtonUrl || ""}
                    onChange={(e) =>
                      setTemplateConfig((c) => ({ ...c, dashboardButtonUrl: e.target.value }))
                    }
                    placeholder=".../dashboard"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                    Sign In / Login URL
                  </label>
                  <input
                    type="url"
                    value={templateConfig.loginButtonUrl || ""}
                    onChange={(e) =>
                      setTemplateConfig((c) => ({ ...c, loginButtonUrl: e.target.value }))
                    }
                    placeholder=".../login"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Custom Footer Note
              </label>
              <textarea
                rows={2}
                value={templateConfig.footerText || ""}
                onChange={(e) => setTemplateConfig((c) => ({ ...c, footerText: e.target.value }))}
                placeholder="e.g., Hamro Bachat Kosh • Kathmandu • Contact Secretary for assistance"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div className="space-y-2">
              <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200">
                <span>Show Dual BS + AD Date in Header</span>
                <input
                  type="checkbox"
                  checked={templateConfig.showDualDates}
                  onChange={(e) =>
                    setTemplateConfig((c) => ({ ...c, showDualDates: e.target.checked }))
                  }
                />
              </label>
              <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200">
                <span>Show Portal Action Button (CTA)</span>
                <input
                  type="checkbox"
                  checked={templateConfig.showPortalButton}
                  onChange={(e) =>
                    setTemplateConfig((c) => ({ ...c, showPortalButton: e.target.checked }))
                  }
                />
              </label>
            </div>

            <button
              type="button"
              onClick={() => handleSaveAll()}
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Email Template Design
            </button>
          </div>

          {/* Live Interactive Preview */}
          <div className="xl:col-span-7 flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-100 dark:bg-slate-950">
            <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                Live Email Preview
              </span>
              <div className="flex gap-1">
                {(
                  [
                    ["deposit", "Deposit"],
                    ["loan", "Loan Due"],
                    ["otp", "OTP"],
                    ["birthday", "Birthday"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setPreviewSample(k)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      previewSample === k
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <iframe
              title="Email Template Preview"
              srcDoc={previewHtml}
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              className="w-full h-[640px] bg-white border-0"
            />
          </div>
        </div>
      )}

      {/* SUB-TAB 3: EVENT TOGGLES & BIRTHDAYS */}
      {subTab === "events" && (
        <div className="space-y-4 max-w-2xl">
          <p className="text-xs text-slate-500">
            Security emails (OTP password reset, email change verification, and passkey alerts)
            always deliver when SMTP is enabled. Customize automated cooperative emails below:
          </p>

          <div className="space-y-2">
            {(
              [
                ["depositNotifications", "Deposit Receipts (Approved, Batch, Family Bundle, Rejected & Advance Wallet)"],
                ["loanNotifications", "Loan Emails (Disbursed, Payment Receipt, Renewal & Full Settlement)"],
                ["loanDueReminders", "Automated Loan Remaining-Days & Live Outstanding Reminders (Daily Cron)"],
                ["depositReminders", "Automated Unpaid Monthly Deposit Reminders (Daily Cron + 1-Click)"],
                ["auditReportEmails", "Monthly Audited Financial Report Published Broadcasts"],
                ["rateRevisionEmails", "Interest / Penalty / Service Rate Revision Broadcasts"],
                ["welcomeEmails", "Welcome Note Emails (New Member & Entry NAV Enrollment)"],
                ["birthdayWishes", "Automated Birthday Wishes (Daily NPT Cron on Date of Birth)"],
                ["familyLinkEmails", "Family Link Request, Approval & Unlink Emails"],
                ["minorAge16Alerts", "Minor Turning 16 Milestone Alert (to Admin & Parent/Guardian)"],
                ["adminPendingAlerts", "Instant Email Alert to Admins when Member Uploads Deposit/Loan Receipt"],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 cursor-pointer"
              >
                <span className="text-xs sm:text-sm text-slate-700 dark:text-slate-200">{label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(emailSettings[key])}
                  onChange={(e) =>
                    setEmailSettings((prev) => ({ ...prev, [key]: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-emerald-600 shrink-0"
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Daily Email Quota Guard (Gmail Free max 500)
              </label>
              <input
                type="number"
                min={20}
                max={5000}
                value={emailSettings.dailyQuotaLimit}
                onChange={(e) =>
                  setEmailSettings((prev) => ({
                    ...prev,
                    dailyQuotaLimit: Number(e.target.value) || 450,
                  }))
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Custom Birthday Greeting Message (Optional)
              </label>
              <input
                type="text"
                value={emailSettings.birthdayCustomMessage || ""}
                onChange={(e) =>
                  setEmailSettings((prev) => ({
                    ...prev,
                    birthdayCustomMessage: e.target.value,
                  }))
                }
                placeholder="Wishing you joy & prosperity from our cooperative!"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleSaveAll()}
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Event Automation Rules
          </button>
        </div>
      )}

      {/* SUB-TAB 4: DELIVERY LOGS & RETRY */}
      {subTab === "logs" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5">
              {(["ALL", "SENT", "FAILED", "SKIPPED"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setLogFilter(st)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    logFilter === st
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={loadLogs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${logsLoading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>

          {logsLoading ? (
            <div className="py-8 text-center text-xs text-slate-500">Loading email logs...</div>
          ) : logs.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              No email logs recorded yet for this filter.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2.5">Recipient / CC</th>
                    <th className="px-3 py-2.5">Category</th>
                    <th className="px-3 py-2.5">Subject</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Time</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {logs.map((l) => (
                    <tr key={l._id}>
                      <td className="px-3 py-2.5">
                        <div className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                          {l.recipientEmail}
                        </div>
                        {l.ccEmails && l.ccEmails.length > 0 && (
                          <div className="text-[10px] text-slate-500">
                            CC: {l.ccEmails.join(", ")}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">
                          {l.category}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 max-w-[260px]">
                        <div className="truncate font-medium text-slate-800 dark:text-slate-200">
                          {l.subject}
                        </div>
                        {l.error && (
                          <div className="text-[10px] text-rose-600 truncate" title={l.error}>
                            {l.error}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            l.status === "SENT"
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                              : l.status === "FAILED"
                                ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                                : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                          }`}
                        >
                          {l.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-500 whitespace-nowrap">
                        {new Date(l.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {l.status === "FAILED" && (
                          <button
                            type="button"
                            disabled={retryingId === l._id}
                            onClick={() => handleRetryLog(l._id)}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {retryingId === l._id ? "Retrying..." : "Retry"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

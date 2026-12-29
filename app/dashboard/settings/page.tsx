"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { User as UserIcon, Lock, Building2, Palette, Save, Loader2, Sun, Moon, Bell, CalendarClock, ShieldCheck, Mail, Upload, Trash2, Image as ImageIcon } from "lucide-react";
import PageHeader from "@/components/dashboard/PageHeader";
import { SyncAllButton } from "@/components/dashboard/SyncAllModal";
import RateRevisionSection from "@/components/dashboard/RateRevisionSection";
import AuditLogSection from "@/components/dashboard/AuditLogSection";
import SmtpSettingsSection from "@/components/dashboard/SmtpSettingsSection";
import ChangeEmailCard from "@/components/security/ChangeEmailCard";
import PasskeyManagerCard from "@/components/security/PasskeyManagerCard";
import { BrandLogo, notifyBrandingUpdated } from "@/components/ui/BrandLogo";
import { useTheme } from "@/components/providers/ThemeProvider";
import { changeUserPassword, updateUser } from "@/lib/actions/user";
import {
  getOrganization,
  removeOrganizationLogo,
  updateOrganization,
  updateOrganizationNotificationSettings,
  uploadOrganizationLogo,
} from "@/lib/actions/organization";
import { useInvalidateFinance } from "@/hooks/queries/useDashboardQueries";

export default function SettingsPage() {
  const { data: session, update: updateSession } = useSession();
  const { theme, setTheme } = useTheme();
  const invalidateFinance = useInvalidateFinance();

  const user = session?.user as
    | {
        id?: string;
        name?: string;
        nickname?: string;
        email?: string;
        role?: string;
        organizationId?: string;
      }
    | undefined;

  const isPrimaryAdmin = user?.role === "ADMIN";
  const [activeTab, setActiveTab] = useState<
    "profile" | "security" | "organization" | "smtp" | "rates" | "audit" | "appearance"
  >("profile");

  // Profile state
  const [name, setName] = useState("");
  const [nickname, setNickname] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  // Password state
  const [currentPass, setCurrentPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [savingPass, setSavingPass] = useState(false);

  // Org config state (Primary Admin)
  const [orgForm, setOrgForm] = useState({
    name: "",
    bankName: "",
    accountNo: "",
    accountName: "",
    depositAmount: 1000,
    lateFee: 30,
    interestRate: 12,
    penaltyRate: 20,
    renewalPeriod: 180,
    serviceChargeRate: 0.5,
    renewalChargeRate: 0.5,
    showLiquidityWarning: false,
    liquidityReservePercentage: 10,
  });
  const [savingOrg, setSavingOrg] = useState(false);
  const [orgLogoUrl, setOrgLogoUrl] = useState("");
  const [syncEmailLogo, setSyncEmailLogo] = useState(true);
  const [uploadingSystemLogo, setUploadingSystemLogo] = useState(false);
  const [notifPolicy, setNotifPolicy] = useState({
    broadcastLoanDisbursedToAll: false,
    broadcastMonthlyReportPublished: true,
    broadcastRateRevisionToAll: true,
    autoMonthlyDepositReminder: true,
    autoLoanDueReminder: true,
    loanReminderDaysBefore: 15,
  });
  const [savingNotifPolicy, setSavingNotifPolicy] = useState(false);

  useEffect(() => {
    if (user) {
      setName(user.name || "");
      setNickname(user.nickname || "");
    }
  }, [user]);

  useEffect(() => {
    if (isPrimaryAdmin && user?.organizationId) {
      getOrganization(user.organizationId).then((res) => {
        if (res.success && "data" in res && res.data) {
          const o = res.data;
          setOrgLogoUrl(o.logoUrl || "");
          setOrgForm({
            name: o.name || "",
            bankName: o.bankDetails?.bankName || "",
            accountNo: o.bankDetails?.accountNo || "",
            accountName: o.bankDetails?.accountName || "",
            depositAmount: o.config?.monthlyDepositAmount ?? 1000,
            lateFee: o.config?.lateFee ?? 30,
            interestRate: o.config?.interestRate ?? 12,
            penaltyRate: o.config?.penaltyRate ?? 20,
            renewalPeriod: o.config?.renewalPeriod ?? 180,
            serviceChargeRate: o.config?.serviceChargeRate ?? 0.5,
            renewalChargeRate: o.config?.renewalChargeRate ?? 0.5,
            showLiquidityWarning: Boolean(o.config?.showLiquidityWarning),
            liquidityReservePercentage: o.config?.liquidityReservePercentage ?? 10,
          });
          setNotifPolicy({
            broadcastLoanDisbursedToAll: Boolean(
              o.notificationSettings?.broadcastLoanDisbursedToAll
            ),
            broadcastMonthlyReportPublished:
              o.notificationSettings?.broadcastMonthlyReportPublished !== false,
            broadcastRateRevisionToAll:
              o.notificationSettings?.broadcastRateRevisionToAll !== false,
            autoMonthlyDepositReminder:
              o.notificationSettings?.autoMonthlyDepositReminder !== false,
            autoLoanDueReminder: o.notificationSettings?.autoLoanDueReminder !== false,
            loanReminderDaysBefore: o.notificationSettings?.loanReminderDaysBefore ?? 15,
          });
        }
      });
    }
  }, [isPrimaryAdmin, user?.organizationId]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id) return;
    setSavingProfile(true);
    try {
      const fd = new FormData();
      fd.append("name", name.trim());
      fd.append("nickname", nickname.trim());
      const res = await updateUser(user.id, fd);
      if (!res.success) {
        toast.error(res.error || "Failed to update profile");
        return;
      }
      await updateSession();
      toast.success("Profile updated.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id) return;
    if (newPass.length < 8) {
      toast.error("New password must be at least 8 characters.");
      return;
    }
    if (newPass !== confirmPass) {
      toast.error("Passwords do not match.");
      return;
    }
    setSavingPass(true);
    try {
      const res = await changeUserPassword(user.id, currentPass, newPass);
      if (!res.success) {
        toast.error(res.error || "Failed to update password");
        return;
      }
      setCurrentPass("");
      setNewPass("");
      setConfirmPass("");
      toast.success("Password updated successfully.");
    } finally {
      setSavingPass(false);
    }
  };

  const handleUploadSystemLogo = async (file: File | null) => {
    if (!file || !user?.organizationId) return;
    setUploadingSystemLogo(true);
    try {
      const fd = new FormData();
      fd.append("organizationId", user.organizationId);
      fd.append("logo", file);
      fd.append("syncEmailLogo", String(syncEmailLogo));
      const res = await uploadOrganizationLogo(fd);
      if (!res.success || !("logoUrl" in res)) {
        toast.error(("error" in res && res.error) || "Could not upload system logo");
        return;
      }
      setOrgLogoUrl(res.logoUrl);
      notifyBrandingUpdated(res.logoUrl);
      toast.success(
        "System & PWA logo updated! Re-install or reopen the PWA on mobile to refresh the home-screen app icon."
      );
    } finally {
      setUploadingSystemLogo(false);
    }
  };

  const handleRemoveSystemLogo = async () => {
    if (!user?.organizationId) return;
    setUploadingSystemLogo(true);
    try {
      const res = await removeOrganizationLogo(user.organizationId);
      if (!res.success) {
        toast.error(("error" in res && res.error) || "Could not reset logo");
        return;
      }
      setOrgLogoUrl("");
      notifyBrandingUpdated("");
      toast.success("System logo reset to default.");
    } finally {
      setUploadingSystemLogo(false);
    }
  };

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.organizationId) return;
    setSavingOrg(true);
    try {
      const fd = new FormData();
      Object.entries(orgForm).forEach(([k, v]) => fd.append(k, String(v)));
      const res = await updateOrganization(user.organizationId, fd);
      if (!res.success) {
        toast.error(res.error || "Failed to update organization settings");
        return;
      }
      invalidateFinance();
      toast.success("Organization rules & bank details updated.");
    } finally {
      setSavingOrg(false);
    }
  };

  const tabs = [
    { id: "profile", label: "Profile", icon: UserIcon, show: true },
    { id: "security", label: "Security & Biometric", icon: Lock, show: true },
    { id: "organization", label: "Organization Rules", icon: Building2, show: isPrimaryAdmin },
    { id: "smtp", label: "Email / Google SMTP", icon: Mail, show: isPrimaryAdmin },
    { id: "rates", label: "Rate Revisions", icon: CalendarClock, show: isPrimaryAdmin },
    { id: "audit", label: "Audit Trail", icon: ShieldCheck, show: isPrimaryAdmin },
    { id: "appearance", label: "Appearance", icon: Palette, show: true },
  ].filter((t) => t.show);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your account profile, security credentials, cooperative rules, and appearance."
        actions={isPrimaryAdmin ? <SyncAllButton /> : undefined}
      />

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <div className="space-y-1">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id as typeof activeTab)}
                className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 font-semibold"
                    : "text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-900"
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs">
          {activeTab === "profile" && (
            <div className="space-y-6 max-w-xl">
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Account Profile
                </h2>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nickname
                  </label>
                  <input
                    type="text"
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save Profile
                </button>
              </form>

              {user?.email && (
                <ChangeEmailCard currentEmail={user.email} />
              )}
            </div>
          )}

          {activeTab === "security" && (
            <div className="space-y-6 max-w-2xl">
              <form onSubmit={handleSavePassword} className="space-y-4 max-w-lg">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Change Password
                </h2>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Current Password
                  </label>
                  <input
                    type="password"
                    required
                    value={currentPass}
                    onChange={(e) => setCurrentPass(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    New Password (min 8 characters)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Confirm New Password
                  </label>
                  <input
                    type="password"
                    required
                    value={confirmPass}
                    onChange={(e) => setConfirmPass(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingPass}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingPass ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                  Update Password
                </button>
              </form>

              <PasskeyManagerCard />
            </div>
          )}

          {activeTab === "organization" && isPrimaryAdmin && (
            <div className="space-y-8">
            {/* System Logo & PWA App Icon Upload Card */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <ImageIcon className="w-4 h-4 text-emerald-600" />
                    System Logo &amp; PWA App Icon
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Upload your designed cooperative logo once — it updates your Login screen,
                    Sidebar, Member Portal header, browser Favicon, installed PWA Home Screen App
                    Icon, and Email Templates automatically.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                <div className="flex items-center gap-4">
                  <div className="text-center space-y-1">
                    <BrandLogo size="lg" logoUrlOverride={orgLogoUrl} />
                    <span className="block text-[10px] font-semibold text-slate-500">PWA / Login</span>
                  </div>
                  <div className="text-center space-y-1">
                    <BrandLogo size="md" logoUrlOverride={orgLogoUrl} className="mx-auto" />
                    <span className="block text-[10px] font-semibold text-slate-500">Sidebar</span>
                  </div>
                </div>

                <div className="flex-1 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer">
                      {uploadingSystemLogo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      {uploadingSystemLogo ? "Uploading Logo..." : "Upload System & PWA Logo"}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        disabled={uploadingSystemLogo}
                        onChange={(e) => handleUploadSystemLogo(e.target.files?.[0] || null)}
                      />
                    </label>
                    {orgLogoUrl && (
                      <button
                        type="button"
                        disabled={uploadingSystemLogo}
                        onClick={handleRemoveSystemLogo}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-500/30 text-rose-600 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Reset Default
                      </button>
                    )}
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncEmailLogo}
                      onChange={(e) => setSyncEmailLogo(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    Also apply this logo to outgoing Google SMTP Email Templates
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Recommended: Square <strong>512 × 512 px PNG</strong> (transparent or solid
                    background, max 5 MB) for sharpest PWA icon &amp; header rendering.
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveOrg} className="space-y-5">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Organization Bank &amp; Financial Policy
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Organization Name
                  </label>
                  <input
                    type="text"
                    required
                    value={orgForm.name}
                    onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Bank Name
                  </label>
                  <input
                    type="text"
                    required
                    value={orgForm.bankName}
                    onChange={(e) => setOrgForm({ ...orgForm, bankName: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Account Name
                  </label>
                  <input
                    type="text"
                    required
                    value={orgForm.accountName}
                    onChange={(e) => setOrgForm({ ...orgForm, accountName: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Account Number
                  </label>
                  <input
                    type="text"
                    required
                    value={orgForm.accountNo}
                    onChange={(e) => setOrgForm({ ...orgForm, accountNo: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Monthly Deposit (Rs.)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={orgForm.depositAmount}
                    onChange={(e) => setOrgForm({ ...orgForm, depositAmount: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Flat Late Fee (Rs.)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={orgForm.lateFee}
                    onChange={(e) => setOrgForm({ ...orgForm, lateFee: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Annual Loan Interest Rate (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={orgForm.interestRate}
                    onChange={(e) => setOrgForm({ ...orgForm, interestRate: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Overdue Penalty Rate (% Annual)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={orgForm.penaltyRate}
                    onChange={(e) => setOrgForm({ ...orgForm, penaltyRate: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Loan Term / Renewal Period (Days)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={orgForm.renewalPeriod}
                    onChange={(e) => setOrgForm({ ...orgForm, renewalPeriod: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Service Charge Rate (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={orgForm.serviceChargeRate}
                    onChange={(e) =>
                      setOrgForm({ ...orgForm, serviceChargeRate: Number(e.target.value) })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={savingOrg}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingOrg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Organization Rules
              </button>
            </form>
            {user?.organizationId && (
              <RateRevisionSection
                organizationId={user.organizationId}
                onUpdated={invalidateFinance}
              />
            )}

            {/* Organization Notification Policy & Broadcast Controls */}
            {user?.organizationId && (
              <div className="pt-6 mt-6 border-t border-slate-200 dark:border-slate-800 space-y-4 max-w-2xl">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Bell className="w-4 h-4 text-emerald-600" />
                    Notification Privacy &amp; Broadcast Rules
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Personal deposit approvals, loan receipts, and advance updates always go
                    strictly to the specific member. Configure organization-wide broadcasts and
                    auto-reminders below.
                  </p>
                </div>

                <div className="space-y-2.5 text-sm">
                  {(
                    [
                      [
                        "broadcastLoanDisbursedToAll",
                        "Broadcast to ALL members when any member takes / receives a loan",
                      ],
                      [
                        "broadcastMonthlyReportPublished",
                        "Notify ALL members when Admin publishes a monthly audited report",
                      ],
                      [
                        "broadcastRateRevisionToAll",
                        "Notify ALL members when interest, penalty, or service rates change",
                      ],
                      [
                        "autoMonthlyDepositReminder",
                        "Auto-send private unpaid monthly deposit reminders (unpaid members only)",
                      ],
                      [
                        "autoLoanDueReminder",
                        "Auto-send private loan due-soon & overdue reminders (borrowers only)",
                      ],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 cursor-pointer"
                    >
                      <span className="text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                        {label}
                      </span>
                      <input
                        type="checkbox"
                        checked={notifPolicy[key]}
                        onChange={(e) =>
                          setNotifPolicy((p) => ({ ...p, [key]: e.target.checked }))
                        }
                        className="rounded border-slate-300 text-emerald-600 shrink-0"
                      />
                    </label>
                  ))}

                  <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                    <span className="text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                      Loan due reminder lead time (days before due date)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={notifPolicy.loanReminderDaysBefore}
                      onChange={(e) =>
                        setNotifPolicy((p) => ({
                          ...p,
                          loanReminderDaysBefore: Number(e.target.value) || 15,
                        }))
                      }
                      className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-right tabular-nums"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  disabled={savingNotifPolicy}
                  onClick={async () => {
                    if (!user?.organizationId) return;
                    setSavingNotifPolicy(true);
                    try {
                      const res = await updateOrganizationNotificationSettings(
                        user.organizationId,
                        notifPolicy
                      );
                      if (!res.success) {
                        toast.error(("error" in res && res.error) || "Could not save notification rules");
                        return;
                      }
                      toast.success("Notification privacy & broadcast rules saved.");
                      invalidateFinance();
                    } finally {
                      setSavingNotifPolicy(false);
                    }
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingNotifPolicy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  Save Notification Rules
                </button>
              </div>
            )}
            </div>
          )}

          {activeTab === "smtp" && isPrimaryAdmin && user?.organizationId && (
            <SmtpSettingsSection
              organizationId={user.organizationId}
              adminEmail={user.email}
            />
          )}

          {activeTab === "rates" && isPrimaryAdmin && user?.organizationId && (
            <RateRevisionSection
              organizationId={user.organizationId}
              onUpdated={invalidateFinance}
              standalone
            />
          )}

          {activeTab === "audit" && isPrimaryAdmin && <AuditLogSection />}

          {activeTab === "appearance" && (
            <div className="space-y-4 max-w-lg">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Theme Preference
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Choose between high-contrast Light mode (recommended for accounting &amp; printing) or Dark mode.
              </p>
              <div className="grid grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setTheme("light")}
                  className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                    theme === "light"
                      ? "border-emerald-500 ring-2 ring-emerald-500/20 bg-emerald-50/40 dark:bg-emerald-500/10"
                      : "border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <Sun className="w-5 h-5 text-amber-500 mb-2" />
                  <p className="text-sm font-bold text-slate-900 dark:text-white">Light Mode</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Crisp high-contrast default</p>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme("dark")}
                  className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                    theme === "dark"
                      ? "border-emerald-500 ring-2 ring-emerald-500/20 bg-emerald-50/40 dark:bg-emerald-500/10"
                      : "border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <Moon className="w-5 h-5 text-indigo-400 mb-2" />
                  <p className="text-sm font-bold text-slate-900 dark:text-white">Dark Mode</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Low-glare evening workspace</p>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { signOut, useSession } from "next-auth/react";
import toast from "react-hot-toast";
import {
  Users,
  Lock,
  Save,
  LogOut,
  Loader2,
  Sun,
  Moon,
  Bell,
  MessageSquare,
  Camera,
  Smartphone,
  UserPlus,
  Check,
  X,
  Trash2,
  Mail,
} from "lucide-react";
import { useTheme } from "@/components/providers/ThemeProvider";
import ChangeEmailCard from "@/components/security/ChangeEmailCard";
import PasskeyManagerCard from "@/components/security/PasskeyManagerCard";
import {
  changeUserPassword,
  removeFamilyMemberLink,
  updateNotificationPreferences,
  updateUser,
} from "@/lib/actions/user";
import {
  cancelFamilyLinkRequest,
  respondFamilyLinkRequest,
  sendFamilyLinkRequest,
  updateFamilyLinkEmailCc,
  updateMasterFamilyEmailCc,
} from "@/lib/actions/family";
import { sendNotification } from "@/lib/actions/notification";
import { useFamilyRequestsQuery } from "@/hooks/queries/useDashboardQueries";

export default function MemberSettingsTab({
  memberData,
  activeUserId,
  onSwitchAccount,
  onRefresh,
}: {
  memberData: any;
  activeUserId: string;
  onSwitchAccount: (userId: string) => void;
  onRefresh: () => void;
}) {
  const { data: session, update: updateSession } = useSession();
  const { theme, setTheme } = useTheme();
  const sessionUser = session?.user as
    | { id?: string; isMinor?: boolean; accountNumber?: string; name?: string }
    | undefined;
  const user = memberData?.user;

  const [name, setName] = useState(user?.name || "");
  const [nickname, setNickname] = useState(user?.nickname || "");
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber || "");
  const [allowFamilySwitch, setAllowFamilySwitch] = useState(Boolean(user?.allowFamilySwitch));
  const [allowFamilyEmailCc, setAllowFamilyEmailCc] = useState(
    user?.allowFamilyEmailCc !== false
  );
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPass, setCurrentPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [savingPass, setSavingPass] = useState(false);

  const [prefs, setPrefs] = useState({
    push: user?.notificationPrefs?.push ?? true,
    sms: user?.notificationPrefs?.sms ?? true,
    email: user?.notificationPrefs?.email ?? true,
  });

  const [disputeSubject, setDisputeSubject] = useState("");
  const [disputeMsg, setDisputeMsg] = useState("");
  const [sendingDispute, setSendingDispute] = useState(false);

  // Mutual-approval Family Link Request form
  const [linkAccNo, setLinkAccNo] = useState("");
  const [linkRelation, setLinkRelation] = useState("Spouse");
  const [sendingLinkReq, setSendingLinkReq] = useState(false);
  const { data: familyReqs, refetch: refetchFamilyReqs } = useFamilyRequestsQuery(
    Boolean(sessionUser?.id && !sessionUser?.isMinor)
  );

  const familyLinks = user?.familyMembers || [];

  const handleSendFamilyRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkAccNo.trim()) return;
    setSendingLinkReq(true);
    try {
      const res = await sendFamilyLinkRequest({
        targetAccountNumber: linkAccNo.trim(),
        relationship: linkRelation,
      });
      if (!res.success) {
        toast.error(res.error || "Could not send link request");
        return;
      }
      toast.success("Family link request sent! Waiting for approval from the other account.");
      setLinkAccNo("");
      refetchFamilyReqs();
    } finally {
      setSendingLinkReq(false);
    }
  };

  const handleRespondFamily = async (requestId: string, decision: "APPROVE" | "REJECT") => {
    const res = await respondFamilyLinkRequest({ requestId, decision });
    if (!res.success) {
      toast.error(res.error || "Action failed");
      return;
    }
    toast.success(decision === "APPROVE" ? "Family account linked!" : "Request declined.");
    refetchFamilyReqs();
    onRefresh();
  };

  const handleCancelOutgoing = async (requestId: string) => {
    const res = await cancelFamilyLinkRequest(requestId);
    if (!res.success) {
      toast.error(res.error || "Could not cancel request");
      return;
    }
    toast.success("Outgoing request cancelled.");
    refetchFamilyReqs();
  };

  const handleUnlinkFamily = async (memberId: string) => {
    const res = await removeFamilyMemberLink(user._id, memberId);
    if (!res.success) {
      toast.error(("error" in res && res.error) || "Could not unlink account");
      return;
    }
    toast.success("Family account unlinked.");
    onRefresh();
  };

  const handleToggleMasterFamilyCc = async (checked: boolean) => {
    setAllowFamilyEmailCc(checked);
    const res = await updateMasterFamilyEmailCc(checked);
    if (!res.success) {
      setAllowFamilyEmailCc(!checked);
      toast.error(("error" in res && res.error) || "Could not update family email CC setting");
      return;
    }
    toast.success(
      checked
        ? "Family-linked CC emails enabled."
        : "Family-linked CC emails disabled — emails will be sent individually."
    );
    onRefresh();
  };

  const handleTogglePerLinkCc = async (targetMemberId: string, nextCc: boolean) => {
    const res = await updateFamilyLinkEmailCc({ targetMemberId, ccEmails: nextCc });
    if (!res.success) {
      toast.error(("error" in res && res.error) || "Could not update link CC preference");
      return;
    }
    toast.success(
      nextCc
        ? "Email CC enabled for this family link."
        : "Email CC disabled for this family link (individual emails only)."
    );
    onRefresh();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const fd = new FormData();
      fd.append("name", name.trim());
      fd.append("nickname", nickname.trim());
      fd.append("phoneNumber", phoneNumber.trim());
      fd.append("allowFamilySwitch", String(allowFamilySwitch));
      if (avatarFile) fd.append("profileImage", avatarFile);

      const res = await updateUser(user._id, fd);
      if (!res.success) {
        toast.error(res.error || "Update failed");
        return;
      }
      setAvatarFile(null);
      setAvatarPreview(null);
      await updateSession();
      toast.success("Profile updated.");
      onRefresh();
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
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
      const res = await changeUserPassword(sessionUser?.id || user._id, currentPass, newPass);
      if (!res.success) {
        toast.error(res.error || "Password change failed");
        return;
      }
      setCurrentPass("");
      setNewPass("");
      setConfirmPass("");
      toast.success("Password updated.");
    } finally {
      setSavingPass(false);
    }
  };

  const handleTogglePref = async (key: "push" | "sms" | "email") => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    const res = await updateNotificationPreferences(user._id, next);
    if (!res.success) {
      setPrefs(prefs);
      toast.error("Could not save preference.");
    } else {
      toast.success("Notification preferences saved.");
    }
  };

  const handleSendDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disputeSubject.trim() || !disputeMsg.trim()) return;
    setSendingDispute(true);
    try {
      const res = await sendNotification({
        targetRole: "ADMIN",
        title: `Member Support: ${disputeSubject.trim()}`,
        message: `${user?.name} (#${user?.accountNumber}): ${disputeMsg.trim()}`,
        type: "WARNING",
      });
      if (!res.success) {
        toast.error(res.error || "Failed to send message");
        return;
      }
      setDisputeSubject("");
      setDisputeMsg("");
      toast.success("Message sent to your organization administrator.");
    } finally {
      setSendingDispute(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Account Settings</h1>
          <p className="text-xs text-slate-500">
            Account #{user?.accountNumber || sessionUser?.accountNumber || "—"} • {user?.email}
          </p>
        </div>
        <button
          type="button"
          onClick={() => signOut({ callbackUrl: "/login" })}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 text-xs font-semibold cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>

      {/* Family Account Linking (Mutual Approval From Both Accounts!) */}
      {!sessionUser?.isMinor && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-600" />
              Linked Family Accounts (Mutual Approval)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Link family accounts by Account # so you can switch profiles and bundle monthly
              deposits into one receipt without logging into multiple accounts. Both accounts must
              approve the link.
            </p>
          </div>

          {/* Send New Family Link Request */}
          <form onSubmit={handleSendFamilyRequest} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-5">
              <input
                type="text"
                required
                value={linkAccNo}
                onChange={(e) => setLinkAccNo(e.target.value)}
                placeholder="Family Member Account # (e.g. HB-104)"
                className="w-full h-10 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div className="sm:col-span-4">
              <select
                value={linkRelation}
                onChange={(e) => setLinkRelation(e.target.value)}
                aria-label="Relationship"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {["Spouse", "Father", "Mother", "Son", "Daughter", "Brother", "Sister", "Guardian", "Relative"].map(
                  (r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  )
                )}
              </select>
            </div>
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={sendingLinkReq}
                className="w-full h-10 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {sendingLinkReq ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5" />
                )}
                Request Link
              </button>
            </div>
          </form>

          {/* Pending Incoming & Outgoing Requests */}
          {((familyReqs?.incoming?.length || 0) > 0 || (familyReqs?.outgoing?.length || 0) > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {(familyReqs?.incoming?.length || 0) > 0 && (
                <div className="p-3.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 space-y-2">
                  <p className="font-bold text-indigo-900 dark:text-indigo-200">
                    Incoming Requests ({familyReqs!.incoming.length})
                  </p>
                  {familyReqs!.incoming.map((r: any) => (
                    <div
                      key={r._id}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200/70 dark:border-slate-800"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{r.requesterId?.name}</p>
                        <p className="text-slate-500">
                          #{r.requesterId?.accountNumber} • {r.inverseRelationship}
                        </p>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRespondFamily(r._id, "APPROVE")}
                          className="p-1.5 rounded-lg bg-emerald-600 text-white cursor-pointer"
                          title="Approve"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespondFamily(r._id, "REJECT")}
                          className="p-1.5 rounded-lg bg-rose-600 text-white cursor-pointer"
                          title="Decline"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(familyReqs?.outgoing?.length || 0) > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="font-bold text-slate-700 dark:text-slate-300">
                    Awaiting Their Approval ({familyReqs!.outgoing.length})
                  </p>
                  {familyReqs!.outgoing.map((r: any) => (
                    <div
                      key={r._id}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{r.targetId?.name}</p>
                        <p className="text-slate-500">
                          #{r.targetId?.accountNumber} • {r.relationship}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCancelOutgoing(r._id)}
                        className="text-rose-600 font-semibold hover:underline cursor-pointer shrink-0"
                      >
                        Cancel
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Master Family Email CC Setting */}
          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 cursor-pointer">
            <div>
              <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-emerald-600" />
                CC Linked Family Members on Cooperative Emails
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                When enabled, deposits and cooperative notices CC your linked family members (you
                can also toggle CC per relative below). Disable to receive all emails individually.
              </p>
            </div>
            <input
              type="checkbox"
              checked={allowFamilyEmailCc}
              onChange={(e) => handleToggleMasterFamilyCc(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 shrink-0"
            />
          </label>

          {/* Active Linked Accounts List */}
          {familyLinks.length > 0 && (
            <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap gap-2">
                {sessionUser?.id && (
                  <button
                    type="button"
                    onClick={() => onSwitchAccount(sessionUser.id!)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                      activeUserId === sessionUser.id
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    My Account ({sessionUser.name})
                  </button>
                )}
                {familyLinks.map((f: any) => {
                  const m = f.memberId;
                  if (!m?._id) return null;
                  const canSwitch = m.isMinor || m.allowFamilySwitch;
                  const ccOn = f.ccEmails !== false;
                  return (
                    <div
                      key={m._id}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                        activeUserId === m._id
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!canSwitch}
                        onClick={() => canSwitch && onSwitchAccount(m._id)}
                        className="cursor-pointer disabled:opacity-60"
                      >
                        {m.name} ({f.relationship || "Family"})
                        {m.isMinor ? " • Minor" : ""}
                      </button>
                      {!m.isMinor && activeUserId === sessionUser?.id && (
                        <button
                          type="button"
                          onClick={() => handleTogglePerLinkCc(m._id, !ccOn)}
                          title={
                            ccOn
                              ? "Click to disable CC emails with this member"
                              : "Click to enable CC emails with this member"
                          }
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold cursor-pointer ${
                            ccOn && allowFamilyEmailCc
                              ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                              : "bg-slate-200/80 dark:bg-slate-800 text-slate-500"
                          }`}
                        >
                          {ccOn && allowFamilyEmailCc ? "CC ON" : "CC OFF"}
                        </button>
                      )}
                      {!m.isMinor && (
                        <button
                          type="button"
                          onClick={() => handleUnlinkFamily(m._id)}
                          title="Unlink account"
                          className="p-0.5 rounded hover:bg-rose-500/20 text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile Form + Logged-In Change Email */}
        <div className="space-y-6">
        <form
          onSubmit={handleSaveProfile}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Personal Profile</h2>
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold text-lg flex items-center justify-center overflow-hidden shrink-0 border border-emerald-200 dark:border-emerald-500/30">
              {avatarPreview || user?.profileImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarPreview || user.profileImage}
                  alt={user?.name || "Profile"}
                  className="w-full h-full object-cover"
                />
              ) : (
                (user?.name || "M").charAt(0).toUpperCase()
              )}
            </div>
            <div>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                <Camera className="w-3.5 h-3.5 text-emerald-600" />
                Change Photo
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setAvatarFile(f);
                    setAvatarPreview(f ? URL.createObjectURL(f) : null);
                  }}
                />
              </label>
              <p className="text-[11px] text-slate-500 mt-1">
                {avatarFile ? avatarFile.name : "JPG, PNG or WebP (max 5 MB)"}
              </p>
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Full Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium mb-1">Nickname</label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Phone</label>
              <input
                type="text"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={allowFamilySwitch}
              onChange={(e) => setAllowFamilySwitch(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600"
            />
            <span>Allow linked family members to manage my account</span>
          </label>
          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Profile
          </button>
        </form>

        {user?.email && activeUserId === sessionUser?.id && (
          <ChangeEmailCard
            currentEmail={user.email}
            isMinor={Boolean(user?.isMinor)}
            onUpdated={onRefresh}
          />
        )}
        </div>

        {/* Security / Change Password + Biometric Passkey */}
        <div className="space-y-6">
          <form
            onSubmit={handleChangePassword}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs space-y-4"
          >
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-600" />
              Change Password
            </h2>
            <div>
              <label className="block text-sm font-medium mb-1">Current Password</label>
              <input
                type="password"
                required
                value={currentPass}
                onChange={(e) => setCurrentPass(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium mb-1">New Password</label>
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
                <label className="block text-sm font-medium mb-1">Confirm Password</label>
                <input
                  type="password"
                  required
                  value={confirmPass}
                  onChange={(e) => setConfirmPass(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={savingPass}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingPass ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              Update Password
            </button>
          </form>

          {activeUserId === sessionUser?.id && (
            <PasskeyManagerCard isMinor={Boolean(sessionUser?.isMinor)} />
          )}
        </div>

        {/* Preferences, Appearance & PWA Install */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
              <Bell className="w-4 h-4 text-emerald-600" />
              Notification Preferences
            </h2>
            <div className="space-y-2.5">
              {(
                [
                  ["push", "In-App Alerts"],
                  ["email", "Email Updates"],
                  ["sms", "SMS Reminders"],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between text-sm cursor-pointer"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={prefs[key]}
                    onChange={() => handleTogglePref(key)}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2">Appearance</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setTheme("light")}
                className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                  theme === "light"
                    ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700"
                    : "border-slate-200 dark:border-slate-700"
                }`}
              >
                <Sun className="w-4 h-4 text-amber-500" />
                Light Mode
              </button>
              <button
                type="button"
                onClick={() => setTheme("dark")}
                className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                  theme === "dark"
                    ? "border-emerald-500 bg-emerald-500/10 text-emerald-300"
                    : "border-slate-200 dark:border-slate-700"
                }`}
              >
                <Moon className="w-4 h-4 text-indigo-400" />
                Dark Mode
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-1">
              <Smartphone className="w-4 h-4 text-emerald-600" />
              Install Mobile App (PWA)
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Add Hamro Bachat to your home screen for one-tap access: on{" "}
              <strong>Android/Chrome</strong> tap the install banner or browser menu &rarr;{" "}
              <em>Install app</em>; on <strong>iPhone/Safari</strong> tap Share &rarr;{" "}
              <em>Add to Home Screen</em>.
            </p>
          </div>
        </div>

        {/* Contact Org Admin */}
        <form
          onSubmit={handleSendDispute}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-emerald-600" />
            Message Organization Admin
          </h2>
          <div>
            <label className="block text-sm font-medium mb-1">Subject</label>
            <input
              type="text"
              required
              value={disputeSubject}
              onChange={(e) => setDisputeSubject(e.target.value)}
              placeholder="e.g. Deposit verification inquiry"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Message</label>
            <textarea
              rows={3}
              required
              value={disputeMsg}
              onChange={(e) => setDisputeMsg(e.target.value)}
              placeholder="Describe your question or discrepancy..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={sendingDispute}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:opacity-90 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            {sendingDispute && <Loader2 className="w-4 h-4 animate-spin" />}
            Send to Admin
          </button>
        </form>
      </div>
    </div>
  );
}

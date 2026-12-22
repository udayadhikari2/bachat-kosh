"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import {
  User as UserIcon,
  Users,
  Activity,
  Phone,
  Mail,
  MapPin,
  Shield,
  FileText,
  ExternalLink,
  Plus,
  Trash2,
  Loader2,
  Wallet,
  Edit3,
  Link2,
  Image as ImageIcon,
  HandCoins,
} from "lucide-react";
import { AppModal } from "@/components/ui/Modal";
import { ProofViewerModal } from "@/components/ui/ProofViewerModal";
import { MemberOption, MemberSearchPicker } from "@/components/ui/MemberSearchPicker";
import { StatusBadge, formatRs } from "@/components/ui/Primitives";
import { formatNepaliDate } from "@/lib/domain/nepali-date";
import { useInvalidateFinance, useMember360Query } from "@/hooks/queries/useDashboardQueries";
import {
  addFamilyMemberLink,
  removeFamilyMemberLink,
  updateGuardianLink,
  updateUser,
} from "@/lib/actions/user";

const RELATIONSHIP_OPTIONS = [
  "Spouse",
  "Father",
  "Mother",
  "Son",
  "Daughter",
  "Brother",
  "Sister",
  "Guardian",
  "Dependent",
  "Relative",
];

export default function Member360Drawer({
  userId,
  allMembers,
  isPrimaryAdmin,
  onClose,
  onSelectMember,
  onEditMember,
  onAdjustAdvance,
}: {
  userId: string | null;
  allMembers: MemberOption[];
  isPrimaryAdmin: boolean;
  onClose: () => void;
  onSelectMember: (id: string) => void;
  onEditMember?: (member: any) => void;
  onAdjustAdvance?: (member: any) => void;
}) {
  const { data, isLoading, isError, refetch } = useMember360Query(userId);
  const invalidateFinance = useInvalidateFinance();

  const [activeTab, setActiveTab] = useState<"overview" | "relations" | "timeline">("overview");
  const [timelineFilter, setTimelineFilter] = useState<"ALL" | "DEPOSIT" | "LOAN" | "ADVANCE">(
    "ALL"
  );

  // Proof / ID viewer state
  const [proofDepositId, setProofDepositId] = useState<string | null>(null);
  const [directProofUrl, setDirectProofUrl] = useState<string | null>(null);
  const [proofTitle, setProofTitle] = useState("Document Viewer");

  // Relation editing states
  const [linkMemberId, setLinkMemberId] = useState("");
  const [linkRelationship, setLinkRelationship] = useState("Spouse");
  const [linking, setLinking] = useState(false);

  const [guardianPickerOpen, setGuardianPickerOpen] = useState(false);
  const [selectedGuardianId, setSelectedGuardianId] = useState("");
  const [savingGuardian, setSavingGuardian] = useState(false);

  const member = data?.member;
  const relations = data?.relations;
  const kpis = data?.kpis;
  const loans = data?.loans || [];
  const timeline = data?.timeline || [];

  const candidateMembers = allMembers.filter((m) => m._id !== userId);

  const linkedTotal =
    (relations?.familyMembers?.length || 0) +
    (relations?.guardedMinors?.length || 0) +
    (relations?.guardian ? 1 : 0);

  const filteredTimeline = timeline.filter((item: any) =>
    timelineFilter === "ALL" ? true : item.category === timelineFilter
  );

  const handleAddFamilyLink = async () => {
    if (!userId || !linkMemberId) {
      toast.error("Select a member to link.");
      return;
    }
    setLinking(true);
    try {
      const res = await addFamilyMemberLink(userId, linkMemberId, linkRelationship);
      if (!res.success) {
        toast.error(res.error || "Could not link family member");
        return;
      }
      toast.success("Family relation linked.");
      setLinkMemberId("");
      invalidateFinance();
      refetch();
    } finally {
      setLinking(false);
    }
  };

  const handleRemoveFamilyLink = async (targetId: string) => {
    if (!userId) return;
    const res = await removeFamilyMemberLink(userId, targetId);
    if (!res.success) {
      toast.error(("error" in res && res.error) || "Failed to remove link");
      return;
    }
    toast.success("Family link removed.");
    invalidateFinance();
    refetch();
  };

  const handleSaveGuardian = async (nextGuardianId: string | null) => {
    if (!userId) return;
    setSavingGuardian(true);
    try {
      const res = await updateGuardianLink(userId, nextGuardianId);
      if (!res.success) {
        toast.error(res.error || "Failed to update guardian");
        return;
      }
      toast.success(nextGuardianId ? "Guardian updated." : "Guardian cleared.");
      setGuardianPickerOpen(false);
      setSelectedGuardianId("");
      invalidateFinance();
      refetch();
    } finally {
      setSavingGuardian(false);
    }
  };

  const handleToggleFamilySwitch = async () => {
    if (!member) return;
    const fd = new FormData();
    fd.append("allowFamilySwitch", String(!member.allowFamilySwitch));
    const res = await updateUser(member._id, fd);
    if (!res.success) {
      toast.error(res.error || "Failed to update permission");
      return;
    }
    toast.success(
      !member.allowFamilySwitch
        ? "Family account switching enabled."
        : "Family account switching disabled."
    );
    invalidateFinance();
    refetch();
  };

  return (
    <>
      <AppModal
        open={Boolean(userId)}
        onClose={onClose}
        title={member ? `${member.name} — 360° Profile` : "Member 360° Profile"}
        subtitle={
          member
            ? `Account #${member.accountNumber || "—"} • ${member.email || ""}`
            : "Loading complete financial and family profile..."
        }
        maxWidth="max-w-4xl"
      >
        {isLoading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
            <span className="text-sm">Loading Member 360° profile...</span>
          </div>
        ) : isError || !member ? (
          <div className="py-12 text-center text-sm text-rose-600">
            Failed to load member profile. Please try again.
          </div>
        ) : (
          <div className="space-y-5">
            {/* Profile Hero Strip */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-14 h-14 rounded-2xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-extrabold text-xl flex items-center justify-center overflow-hidden shrink-0 border border-emerald-200 dark:border-emerald-500/30">
                  {member.profileImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={member.profileImage}
                      alt={member.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    (member.name || "?").charAt(0).toUpperCase()
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                      {member.name}
                    </h3>
                    <StatusBadge status={member.isActive ? "ACTIVE" : "DELETED"} />
                    {member.isMinor && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                        Minor
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1">
                    <span>#{member.accountNumber || "—"}</span>
                    {member.committeeRole && <span>• {member.committeeRole}</span>}
                    {member.isLoanApprover && (
                      <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold">
                        <Shield className="w-3 h-3" /> Approver
                      </span>
                    )}
                    {member.isSecondaryAdmin && (
                      <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                        Secondary Admin
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {isPrimaryAdmin && member.role === "USER" && onAdjustAdvance && (
                  <button
                    type="button"
                    onClick={() => onAdjustAdvance(member)}
                    className="h-8 px-3 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    Advance Wallet
                  </button>
                )}
                {onEditMember && (
                  <button
                    type="button"
                    onClick={() => onEditMember(member)}
                    className="h-8 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                )}
              </div>
            </div>

            {/* 4 Financial KPI Mini Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/20">
                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 uppercase">
                  Total Savings
                </p>
                <p className="text-lg font-extrabold tabular-nums text-emerald-900 dark:text-white mt-0.5">
                  {formatRs(kpis?.totalSavingsApproved || 0)}
                </p>
                <p className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                  {kpis?.approvedDepositsCount || 0} approved • {kpis?.pendingDepositsCount || 0}{" "}
                  pending
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200/70 dark:border-indigo-500/20">
                <p className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 uppercase">
                  Advance Wallet
                </p>
                <p className="text-lg font-extrabold tabular-nums text-indigo-900 dark:text-white mt-0.5">
                  {formatRs(kpis?.advanceBalance || 0)}
                </p>
                <p className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                  Available member credit
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/20">
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 uppercase">
                  Active Loan Due
                </p>
                <p className="text-lg font-extrabold tabular-nums text-amber-900 dark:text-white mt-0.5">
                  {formatRs(kpis?.activeLoanOutstanding || 0)}
                </p>
                <p className="text-[11px] text-amber-700/80 dark:text-amber-300/80">
                  {kpis?.activeLoanCount || 0} active • Borrowed{" "}
                  {formatRs(kpis?.totalBorrowedLifetime || 0)}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">
                  Linked Accounts
                </p>
                <p className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-white mt-0.5">
                  {linkedTotal}
                </p>
                <p className="text-[11px] text-slate-500">
                  {relations?.reverseLinks?.length || 0} incoming links
                </p>
              </div>
            </div>

            {/* Inner Tabs */}
            <div className="flex gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2">
              {(
                [
                  { id: "overview", label: "Overview & Documents", icon: UserIcon },
                  { id: "relations", label: `Relations & Family (${linkedTotal})`, icon: Users },
                  {
                    id: "timeline",
                    label: `Activity Timeline (${timeline.length})`,
                    icon: Activity,
                  },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      active
                        ? "bg-emerald-600 text-white"
                        : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* TAB 1: Overview & Documents */}
            {activeTab === "overview" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Contact & Identity */}
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5 text-sm">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Contact &amp; Demographics
                    </h4>
                    <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                      <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className="truncate">{member.email || "—"}</span>
                    </div>
                    <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                      <Phone className="w-4 h-4 text-slate-400 shrink-0" />
                      <span>{member.phoneNumber || "No phone recorded"}</span>
                    </div>
                    <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                      <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                      <span>
                        {[
                          member.address?.street,
                          member.address?.city,
                          member.address?.state,
                          member.address?.zip,
                        ]
                          .filter(Boolean)
                          .join(", ") || "No address recorded"}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                      <div>
                        <span className="text-slate-500">Gender:</span>{" "}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {member.gender || "—"}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500">DOB:</span>{" "}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {member.dateOfBirth ? formatNepaliDate(member.dateOfBirth) : "—"}
                        </strong>
                      </div>
                    </div>
                  </div>

                  {/* Documents */}
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5" />
                      Identity &amp; Profile Media
                    </h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                        <p className="text-[11px] font-semibold text-slate-500">Profile Photo</p>
                        {member.profileImage ? (
                          <button
                            type="button"
                            onClick={() => {
                              setProofDepositId(null);
                              setDirectProofUrl(member.profileImage);
                              setProofTitle(`${member.name} — Profile Photo`);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:underline cursor-pointer"
                          >
                            <ImageIcon className="w-3.5 h-3.5" /> View Full
                          </button>
                        ) : (
                          <p className="text-xs text-slate-400">Not uploaded</p>
                        )}
                      </div>
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                        <p className="text-[11px] font-semibold text-slate-500">ID / Citizenship</p>
                        {member.identityDocument ? (
                          <button
                            type="button"
                            onClick={() => {
                              setProofDepositId(null);
                              setDirectProofUrl(member.identityDocument);
                              setProofTitle(`${member.name} — Identity Document`);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" /> Inspect ID
                          </button>
                        ) : (
                          <p className="text-xs text-slate-400">Not uploaded</p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Member Loans Overview */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <HandCoins className="w-3.5 h-3.5" />
                    Loans Summary ({loans.length})
                  </h4>
                  {loans.length === 0 ? (
                    <p className="text-xs text-slate-500">No loan history for this member.</p>
                  ) : (
                    <div className="space-y-2">
                      {loans.slice(0, 5).map((l: any) => (
                        <div
                          key={l._id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {formatRs(l.principalAmount)} — {l.reason}
                            </p>
                            <p className="text-slate-500">
                              {l.activatedAt
                                ? `Activated ${formatNepaliDate(l.activatedAt)}`
                                : "Not yet disbursed"}
                              {l.dueDate ? ` • Due ${formatNepaliDate(l.dueDate)}` : ""}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="text-right">
                              <p className="text-[11px] text-slate-500">Outstanding</p>
                              <p className="font-bold tabular-nums text-slate-900 dark:text-white">
                                {formatRs(l.stats?.outstandingAmount ?? l.balanceAmount)}
                              </p>
                            </div>
                            <StatusBadge status={l.stats?.isOverdue ? "OVERDUE" : l.status} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: Relations & Linked Accounts */}
            {activeTab === "relations" && (
              <div className="space-y-4">
                {/* Family Switch Permission */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      Allow Linked Family Account Switching
                    </p>
                    <p className="text-xs text-slate-500">
                      When enabled, linked family members can switch into this member&apos;s portal
                      view.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleFamilySwitch}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                      member.allowFamilySwitch
                        ? "bg-emerald-600 text-white"
                        : "border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {member.allowFamilySwitch ? "Enabled" : "Disabled"}
                  </button>
                </div>

                {/* Guardian Link */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Assigned Guardian {member.isMinor ? "(Minor Account)" : "(Optional)"}
                    </h4>
                    <button
                      type="button"
                      onClick={() => setGuardianPickerOpen((v) => !v)}
                      className="text-xs font-semibold text-emerald-600 hover:underline cursor-pointer"
                    >
                      {relations?.guardian ? "Change Guardian" : "+ Assign Guardian"}
                    </button>
                  </div>

                  {relations?.guardian ? (
                    <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-amber-50/60 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/20">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          {relations.guardian.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          #{relations.guardian.accountNumber} • {relations.guardian.email}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectMember(relations.guardian._id)}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          360° <ExternalLink className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveGuardian(null)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                          title="Clear Guardian"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">No guardian assigned.</p>
                  )}

                  {guardianPickerOpen && (
                    <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div className="flex-1">
                        <MemberSearchPicker
                          members={candidateMembers}
                          selectedId={selectedGuardianId}
                          onSelect={(m) => setSelectedGuardianId(m?._id || "")}
                          placeholder="Search guardian member..."
                        />
                      </div>
                      <button
                        type="button"
                        disabled={!selectedGuardianId || savingGuardian}
                        onClick={() => handleSaveGuardian(selectedGuardianId)}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        {savingGuardian ? "Saving..." : "Save Guardian"}
                      </button>
                    </div>
                  )}
                </div>

                {/* Guarded Minors */}
                {relations?.guardedMinors?.length > 0 && (
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Minors Under This Member&apos;s Guardianship ({relations.guardedMinors.length}
                      )
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {relations.guardedMinors.map((minor: any) => (
                        <div
                          key={minor._id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {minor.name}
                            </p>
                            <p className="text-xs text-slate-500">
                              #{minor.accountNumber} • Minor
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onSelectMember(minor._id)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            360° <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Linked Family Members + Add Link Form */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5" />
                    Linked Family Members ({relations?.familyMembers?.length || 0})
                  </h4>

                  {relations?.familyMembers?.length === 0 ? (
                    <p className="text-xs text-slate-500">No linked family members yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {relations.familyMembers.map((f: any) => {
                        const fm = f.memberId;
                        if (!fm?._id) return null;
                        return (
                          <div
                            key={fm._id}
                            className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                  {fm.name}
                                </p>
                                <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                                  {f.relationship}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500">
                                #{fm.accountNumber} • Advance: {formatRs(fm.advanceBalance || 0)}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onSelectMember(fm._id)}
                                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                360° <ExternalLink className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveFamilyLink(fm._id)}
                                title="Remove family link"
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Add New Family Link */}
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-6">
                      <MemberSearchPicker
                        members={candidateMembers}
                        selectedId={linkMemberId}
                        onSelect={(m) => setLinkMemberId(m?._id || "")}
                        placeholder="Link another member..."
                        onlyActiveUsers={false}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <select
                        value={linkRelationship}
                        onChange={(e) => setLinkRelationship(e.target.value)}
                        aria-label="Family relationship"
                        className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                      >
                        {RELATIONSHIP_OPTIONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <button
                        type="button"
                        disabled={!linkMemberId || linking}
                        onClick={handleAddFamilyLink}
                        className="w-full h-10 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        {linking ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        Link Account
                      </button>
                    </div>
                  </div>
                </div>

                {/* Incoming / Reverse Family Links */}
                {relations?.reverseLinks?.length > 0 && (
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Linked By Other Accounts ({relations.reverseLinks.length})
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {relations.reverseLinks.map((rl: any) => (
                        <button
                          key={rl.member._id}
                          type="button"
                          onClick={() => onSelectMember(rl.member._id)}
                          className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 text-xs inline-flex items-center gap-2 cursor-pointer"
                        >
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {rl.member.name}
                          </span>
                          <span className="text-slate-500">
                            (lists as {rl.theirLabelForThisMember})
                          </span>
                          <ExternalLink className="w-3 h-3 text-emerald-600" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: Activity Timeline */}
            {activeTab === "timeline" && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {(["ALL", "DEPOSIT", "LOAN", "ADVANCE"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setTimelineFilter(f)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                        timelineFilter === f
                          ? "bg-slate-900 dark:bg-emerald-600 text-white"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>

                {filteredTimeline.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    No activity records match this filter.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 max-h-[45vh] overflow-y-auto">
                    {filteredTimeline.map((item: any) => (
                      <div
                        key={item.id}
                        className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white truncate">
                            {item.title}
                          </p>
                          <p className="text-slate-500 truncate">
                            {formatNepaliDate(item.date)} • {item.subtitle}
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          {item.hasProof && item.depositId && (
                            <button
                              type="button"
                              onClick={() => {
                                setDirectProofUrl(null);
                                setProofDepositId(item.depositId);
                                setProofTitle(item.title);
                              }}
                              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10 cursor-pointer"
                            >
                              Receipt
                            </button>
                          )}
                          <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                            {formatRs(item.amount)}
                          </span>
                          <StatusBadge status={item.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </AppModal>

      <ProofViewerModal
        depositId={proofDepositId}
        directUrl={directProofUrl}
        title={proofTitle}
        onClose={() => {
          setProofDepositId(null);
          setDirectProofUrl(null);
        }}
      />
    </>
  );
}

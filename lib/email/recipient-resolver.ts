import connectDB from "@/lib/db";
import User from "@/lib/models/User";

export interface ResolvedEmailRecipients {
  to: string | null;
  cc: string[];
  recipientName: string;
  minorBanner?: string;
  skippedReason?: string;
}

export function isValidEmailAddress(email?: string | null): boolean {
  if (!email) return false;
  const clean = String(email).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

/**
 * Pure helper (tested in Vitest) that resolves primary recipient + family CC list
 * according to Hamro Bachat's Minor & Family Link rules:
 *  - Minor accounts (`isMinor: true`) route directly to their Parent/Guardian email
 *    with a clear minor account banner (since minors share parent's email / switch-only).
 *  - Adult accounts respect `notificationPrefs.email` (except mandatory security emails).
 *  - Linked family members are CC'd ONLY when:
 *      1) Not a security email (OTPs/password/passkey alerts NEVER CC family!)
 *      2) `allowFamilyCc` is enabled for the event
 *      3) The primary user has `allowFamilyEmailCc !== false`
 *      4) The specific link entry has `ccEmails !== false`
 *      5) The linked relative is active, non-minor, has `allowFamilyEmailCc !== false`,
 *         and their own `notificationPrefs.email !== false`, and their reverse link doesn't disable CC.
 */
export function computeEmailRecipients(params: {
  target: {
    _id: string;
    name: string;
    accountNumber?: string;
    email?: string;
    isMinor?: boolean;
    isActive?: boolean;
    allowFamilyEmailCc?: boolean;
    notificationPrefs?: { email?: boolean };
    familyMembers?: Array<{
      memberId: string;
      ccEmails?: boolean;
    }>;
  };
  guardian?: {
    _id: string;
    name: string;
    email?: string;
    isActive?: boolean;
    notificationPrefs?: { email?: boolean };
  } | null;
  linkedMembers?: Array<{
    _id: string;
    name: string;
    email?: string;
    isMinor?: boolean;
    isActive?: boolean;
    allowFamilyEmailCc?: boolean;
    notificationPrefs?: { email?: boolean };
    familyMembers?: Array<{
      memberId: string;
      ccEmails?: boolean;
    }>;
  }>;
  allowFamilyCc?: boolean;
  isSecurityEmail?: boolean;
}): ResolvedEmailRecipients {
  const { target, guardian, linkedMembers = [], allowFamilyCc = true, isSecurityEmail = false } =
    params;

  if (target.isActive === false) {
    return {
      to: null,
      cc: [],
      recipientName: target.name,
      skippedReason: "Member account is inactive",
    };
  }

  // Minor account: always route to parent/guardian email (or shared minor email) with clear banner
  if (target.isMinor) {
    if (isSecurityEmail) {
      return {
        to: null,
        cc: [],
        recipientName: target.name,
        skippedReason: "Minor accounts cannot use direct login security flows",
      };
    }
    const guardianEmail =
      guardian && guardian.isActive !== false && isValidEmailAddress(guardian.email)
        ? guardian.email!.trim().toLowerCase()
        : null;
    const fallbackEmail = isValidEmailAddress(target.email)
      ? target.email!.trim().toLowerCase()
      : null;
    const primaryTo = guardianEmail || fallbackEmail;

    if (!primaryTo) {
      return {
        to: null,
        cc: [],
        recipientName: target.name,
        skippedReason: "No valid guardian or minor email address found",
      };
    }

    if (guardian && guardian.notificationPrefs?.email === false) {
      return {
        to: null,
        cc: [],
        recipientName: target.name,
        skippedReason: "Guardian disabled email notifications",
      };
    }

    return {
      to: primaryTo,
      cc: [],
      recipientName: guardian?.name || target.name,
      minorBanner: `Minor Account Notice: ${target.name} (#${target.accountNumber || "—"})`,
    };
  }

  // Adult account
  const primaryTo = isValidEmailAddress(target.email)
    ? target.email!.trim().toLowerCase()
    : null;

  if (!primaryTo) {
    return {
      to: null,
      cc: [],
      recipientName: target.name,
      skippedReason: "Member has no valid email address",
    };
  }

  if (!isSecurityEmail && target.notificationPrefs?.email === false) {
    return {
      to: null,
      cc: [],
      recipientName: target.name,
      skippedReason: "Member opted out of email notifications",
    };
  }

  // Family-Link CC Resolution (strictly disabled on security emails!)
  const ccSet = new Set<string>();
  if (!isSecurityEmail && allowFamilyCc && target.allowFamilyEmailCc !== false) {
    const linkMap = new Map<string, boolean>();
    for (const fm of target.familyMembers || []) {
      linkMap.set(String(fm.memberId), fm.ccEmails !== false);
    }

    for (const rel of linkedMembers) {
      const relId = String(rel._id);
      if (relId === String(target._id)) continue;
      if (rel.isMinor || rel.isActive === false) continue;
      if (linkMap.get(relId) === false) continue; // Sender disabled CC for this link
      if (rel.allowFamilyEmailCc === false) continue; // Relative disabled all family CC
      if (rel.notificationPrefs?.email === false) continue; // Relative opted out of email

      // Also check relative's reverse link toggle if present
      const reverseLink = (rel.familyMembers || []).find(
        (rf) => String(rf.memberId) === String(target._id)
      );
      if (reverseLink && reverseLink.ccEmails === false) continue;

      if (isValidEmailAddress(rel.email)) {
        const relEmail = rel.email!.trim().toLowerCase();
        if (relEmail !== primaryTo) {
          ccSet.add(relEmail);
        }
      }
    }
  }

  return {
    to: primaryTo,
    cc: Array.from(ccSet),
    recipientName: target.name,
  };
}

/**
 * DB-backed resolver wrapping `computeEmailRecipients`.
 */
export async function resolveRecipientsForUser(
  userId: string,
  options?: { allowFamilyCc?: boolean; isSecurityEmail?: boolean }
): Promise<ResolvedEmailRecipients> {
  await connectDB();
  const user = (await User.findById(userId)
    .select(
      "_id name accountNumber email isMinor isActive guardianId allowFamilyEmailCc notificationPrefs familyMembers"
    )
    .lean()) as {
    _id: { toString(): string };
    name: string;
    accountNumber?: string;
    email?: string;
    isMinor?: boolean;
    isActive?: boolean;
    guardianId?: { toString(): string };
    allowFamilyEmailCc?: boolean;
    notificationPrefs?: { email?: boolean };
    familyMembers?: Array<{ memberId: { toString(): string }; ccEmails?: boolean }>;
  } | null;

  if (!user) {
    return {
      to: null,
      cc: [],
      recipientName: "Member",
      skippedReason: "User not found",
    };
  }

  let guardianDoc: {
    _id: string;
    name: string;
    email?: string;
    isActive?: boolean;
    notificationPrefs?: { email?: boolean };
  } | null = null;

  if (user.isMinor && user.guardianId) {
    const g = (await User.findById(user.guardianId)
      .select("_id name email isActive notificationPrefs")
      .lean()) as {
      _id: { toString(): string };
      name: string;
      email?: string;
      isActive?: boolean;
      notificationPrefs?: { email?: boolean };
    } | null;
    if (g) {
      guardianDoc = {
        _id: g._id.toString(),
        name: g.name,
        email: g.email,
        isActive: g.isActive,
        notificationPrefs: g.notificationPrefs,
      };
    }
  }

  const familyIds =
    !user.isMinor && options?.isSecurityEmail !== true && options?.allowFamilyCc !== false
      ? (user.familyMembers || []).map((f) => f.memberId.toString())
      : [];

  let linkedMembers: Array<{
    _id: string;
    name: string;
    email?: string;
    isMinor?: boolean;
    isActive?: boolean;
    allowFamilyEmailCc?: boolean;
    notificationPrefs?: { email?: boolean };
    familyMembers?: Array<{ memberId: string; ccEmails?: boolean }>;
  }> = [];

  if (familyIds.length > 0) {
    const rawLinked = (await User.find({ _id: { $in: familyIds } })
      .select("_id name email isMinor isActive allowFamilyEmailCc notificationPrefs familyMembers")
      .lean()) as Array<{
      _id: { toString(): string };
      name: string;
      email?: string;
      isMinor?: boolean;
      isActive?: boolean;
      allowFamilyEmailCc?: boolean;
      notificationPrefs?: { email?: boolean };
      familyMembers?: Array<{ memberId: { toString(): string }; ccEmails?: boolean }>;
    }>;

    linkedMembers = rawLinked.map((r) => ({
      _id: r._id.toString(),
      name: r.name,
      email: r.email,
      isMinor: r.isMinor,
      isActive: r.isActive,
      allowFamilyEmailCc: r.allowFamilyEmailCc,
      notificationPrefs: r.notificationPrefs,
      familyMembers: (r.familyMembers || []).map((rf) => ({
        memberId: rf.memberId.toString(),
        ccEmails: rf.ccEmails,
      })),
    }));
  }

  return computeEmailRecipients({
    target: {
      _id: user._id.toString(),
      name: user.name,
      accountNumber: user.accountNumber,
      email: user.email,
      isMinor: user.isMinor,
      isActive: user.isActive,
      allowFamilyEmailCc: user.allowFamilyEmailCc,
      notificationPrefs: user.notificationPrefs,
      familyMembers: (user.familyMembers || []).map((f) => ({
        memberId: f.memberId.toString(),
        ccEmails: f.ccEmails,
      })),
    },
    guardian: guardianDoc,
    linkedMembers,
    allowFamilyCc: options?.allowFamilyCc ?? true,
    isSecurityEmail: options?.isSecurityEmail ?? false,
  });
}

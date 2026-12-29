"use server";

import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/db";
import { withTransaction } from "@/lib/db/transactions";
import User from "@/lib/models/User";
import Deposit from "@/lib/models/Deposit";
import Loan from "@/lib/models/Loan";
import AdminAudit from "@/lib/models/AdminAudit";
import Notification from "@/lib/models/Notification";
import AdvanceAdjustment from "@/lib/models/AdvanceAdjustment";
import {
  requireDeveloper,
  requireMemberAccess,
  requireOrgAdmin,
  requireSession,
  actionErrorResponse,
} from "@/lib/auth/guards";
import { uploadValidatedImage } from "@/lib/services/storage";
import { calculateAgeYears } from "@/lib/domain/nepali-date";
import Organization from "@/lib/models/Organization";
import { sendEmailToMember } from "@/lib/email/email-service";
import {
  buildWelcomeEmail,
  formatMoney,
  getPortalBaseUrl,
  renderDynamicEmail,
} from "@/lib/email/templates";

const SAFE_ORG_PROJECTION = "name isActive bankDetails.bankName";
const SAFE_FAMILY_PROJECTION =
  "name nickname accountNumber profileImage isMinor advanceBalance email phoneNumber allowFamilySwitch";

export async function createUser(formData: FormData) {
  try {
    const requestedOrgId = (formData.get("organizationId") as string) || undefined;
    const { user: actor, organizationId } = await requireOrgAdmin(requestedOrgId, {
      allowSecondary: true,
      allowDeveloper: true,
    });
    await connectDB();

    const name = String(formData.get("name") || "").trim();
    const nickname = String(formData.get("nickname") || "").trim() || undefined;
    let email = String(formData.get("email") || "").toLowerCase().trim();
    const password = String(formData.get("password") || "").trim() || "User@123";
    const requestedRole = String(formData.get("role") || "USER");
    const accountNumber = String(formData.get("accountNumber") || "").trim();
    const committeeRole = (formData.get("committeeRole") as string) || undefined;
    const isLoanApprover = formData.get("isLoanApprover") === "true";
    const isSecondaryAdmin = formData.get("isSecondaryAdmin") === "true";
    const phoneNumber = String(formData.get("phoneNumber") || "").trim() || undefined;
    const gender = (formData.get("gender") as string) || undefined;

    const dobStr = formData.get("dateOfBirth") as string;
    const dateOfBirth = dobStr ? new Date(dobStr) : undefined;
    const explicitMinor = formData.get("isMinor");
    let isMinor = explicitMinor === "true";
    if (dateOfBirth && !Number.isNaN(dateOfBirth.getTime()) && explicitMinor === null) {
      isMinor = calculateAgeYears(dateOfBirth) < 16;
    }

    const guardianId = (formData.get("guardianId") as string) || undefined;

    // Minor accounts may automatically inherit their Parent/Guardian's email
    if (isMinor && guardianId && !email) {
      const guardianDoc = await User.findById(guardianId).select("email").lean();
      if (guardianDoc?.email) {
        email = guardianDoc.email.toLowerCase().trim();
      }
    }

    if (!name || !email || !accountNumber) {
      return { success: false, error: "Name, email, and account number are required." };
    }

    // Enforce unique email strictly across Major/Adult accounts (minors can share Parent email!)
    if (!isMinor) {
      const emailConflict = await User.exists({ email, isMinor: { $ne: true } });
      if (emailConflict) {
        return { success: false, error: "Email already exists on another major account." };
      }
    }

    // Strict role escalation protection: only DEVELOPER can create ADMIN/DEVELOPER
    let role: "DEVELOPER" | "ADMIN" | "USER" = "USER";
    if (actor.role === "DEVELOPER") {
      if (requestedRole === "DEVELOPER") {
        const existingDev = await User.findOne({ role: "DEVELOPER" }).select("_id").lean();
        if (existingDev) {
          return { success: false, error: "Only one Developer account is allowed." };
        }
        role = "DEVELOPER";
      } else if (requestedRole === "ADMIN") {
        role = "ADMIN";
      }
    }

    const familyMembersStr = formData.get("familyMembers") as string;
    let familyMembers: { memberId: string; relationship: string }[] = [];
    if (familyMembersStr) {
      try {
        const parsed = JSON.parse(familyMembersStr);
        if (Array.isArray(parsed)) familyMembers = parsed;
      } catch {
        familyMembers = [];
      }
    }

    const address = {
      street: String(formData.get("street") || "").trim() || undefined,
      city: String(formData.get("city") || "").trim() || undefined,
      state: String(formData.get("state") || "").trim() || undefined,
      zip: String(formData.get("zip") || "").trim() || undefined,
    };

    const profileImageFile = formData.get("profileImage") as File | null;
    const identityDocumentFile = formData.get("identityDocument") as File | null;

    const [profileImage, identityDocument] = await Promise.all([
      uploadValidatedImage(profileImageFile, { organizationId, category: "profiles" }),
      uploadValidatedImage(identityDocumentFile, { organizationId, category: "documents" }),
    ]);

    const hashedPassword = await bcrypt.hash(password, 12);

    const newUser = await User.create({
      name,
      nickname,
      email,
      password: hashedPassword,
      role,
      organizationId,
      accountNumber,
      committeeRole: committeeRole || undefined,
      isLoanApprover: actor.role === "ADMIN" || actor.role === "DEVELOPER" ? isLoanApprover : false,
      isSecondaryAdmin:
        actor.role === "ADMIN" || actor.role === "DEVELOPER" ? isSecondaryAdmin : false,
      isActive: true,
      dateOfBirth,
      isMinor,
      guardianId,
      profileImage: profileImage || undefined,
      identityDocument: identityDocument || undefined,
      address,
      familyMembers,
      phoneNumber,
      gender: gender || undefined,
    });

    const sanitized = await User.findById(newUser._id).lean();
    revalidatePath("/dashboard/users");

    // Non-blocking Welcome Note email via Google SMTP:
    // For minors (who cannot log in directly), send immediately to Parent/Guardian.
    // Adult/major members receive their full Activated Welcome & Credentials Profile Note
    // immediately after confirming their email via First-Login Activation OTP!
    if (organizationId && newUser.isMinor && formData.get("sendWelcomeEmail") !== "false") {
      const orgDoc = await Organization.findById(organizationId)
        .select("config.monthlyDepositAmount")
        .lean();
      sendEmailToMember({
        organizationId,
        userId: newUser._id.toString(),
        category: "WELCOME",
        settingGate: "welcomeEmails",
        allowFamilyCc: false,
        build: ({ ctx, minorBanner }) =>
          buildWelcomeEmail({
            orgName: ctx.orgName,
            templateConfig: ctx.templateConfig,
            memberName: newUser.name,
            accountNumber: newUser.accountNumber,
            email: newUser.email,
            monthlyDepositAmount: orgDoc?.config?.monthlyDepositAmount ?? 1000,
            isMinor: Boolean(newUser.isMinor),
            minorBanner,
          }),
      }).catch(() => {});
    }

    return { success: true, data: JSON.parse(JSON.stringify(sanitized)) };
  } catch (error: unknown) {
    const err = error as { code?: number; keyValue?: Record<string, unknown> };
    if (err?.code === 11000) {
      if (err.keyValue?.email) return { success: false, error: "Email already exists" };
      if (err.keyValue?.accountNumber)
        return { success: false, error: "Account Number already exists" };
      return { success: false, error: "Duplicate entry detected" };
    }
    return actionErrorResponse(error);
  }
}

export async function updateUser(id: string, formData: FormData) {
  try {
    const { actor, isAdminActor } = await requireMemberAccess(id, { verifyActive: true });
    await connectDB();

    const target = await User.findById(id).select("organizationId role isMinor email").lean();
    if (!target) return { success: false, error: "User not found." };

    const updates: Record<string, unknown> = {};

    // Fields any authorized member/guardian can edit on their own profile
    const selfEditableFields = ["name", "nickname", "phoneNumber", "gender"];
    selfEditableFields.forEach((field) => {
      if (formData.has(field)) {
        const val = String(formData.get(field) || "").trim();
        updates[field] = val || undefined;
      }
    });

    if (formData.has("allowFamilySwitch")) {
      updates.allowFamilySwitch = formData.get("allowFamilySwitch") === "true";
    }

    const addressFields = ["street", "city", "state", "zip"];
    addressFields.forEach((field) => {
      if (formData.has(field)) {
        updates[`address.${field}`] = String(formData.get(field) || "").trim();
      }
    });

    // Admin-only editable fields (strictly prevents privilege escalation!)
    if (isAdminActor) {
      const adminFields = ["email", "accountNumber", "committeeRole"];
      adminFields.forEach((field) => {
        if (formData.has(field)) {
          const val = String(formData.get(field) || "").trim();
          updates[field] = field === "email" ? val.toLowerCase() : val || undefined;
        }
      });

      if (actor.role === "DEVELOPER" && formData.has("role")) {
        const nextRole = String(formData.get("role"));
        if (nextRole === "ADMIN" || nextRole === "USER") {
          updates.role = nextRole;
        }
      }

      if (actor.role === "ADMIN" || actor.role === "DEVELOPER") {
        if (formData.has("isLoanApprover")) {
          updates.isLoanApprover = formData.get("isLoanApprover") === "true";
        }
        if (formData.has("isSecondaryAdmin")) {
          updates.isSecondaryAdmin = formData.get("isSecondaryAdmin") === "true";
        }
      }

      if (formData.has("isMinor")) {
        updates.isMinor = formData.get("isMinor") === "true";
      }

      if (formData.has("guardianId")) {
        const gId = formData.get("guardianId");
        updates.guardianId = gId ? String(gId) : null;
      }

      if (formData.has("dateOfBirth")) {
        const dobRaw = String(formData.get("dateOfBirth") || "").trim();
        if (dobRaw) {
          const parsedDob = new Date(dobRaw);
          if (!Number.isNaN(parsedDob.getTime())) updates.dateOfBirth = parsedDob;
        }
      }

      const nextIsMinor =
        typeof updates.isMinor === "boolean" ? updates.isMinor : Boolean(target.isMinor);
      if (!nextIsMinor && typeof updates.email === "string" && updates.email) {
        const conflict = await User.exists({
          email: updates.email,
          isMinor: { $ne: true },
          _id: { $ne: id },
        });
        if (conflict) {
          return { success: false, error: "Email already exists on another major account." };
        }
        // If Admin changed a member's email to a new address, require first-login OTP confirmation again
        if (target.email && updates.email !== target.email.toLowerCase()) {
          updates.emailVerified = false;
          updates.emailVerifiedAt = null;
        }
      }

      if (actor.role === "DEVELOPER" && formData.has("organizationId")) {
        updates.organizationId = formData.get("organizationId");
      }

      const familyMembersStr = formData.get("familyMembers") as string | null;
      if (familyMembersStr !== null) {
        try {
          const parsed = familyMembersStr ? JSON.parse(familyMembersStr) : [];
          if (Array.isArray(parsed)) updates.familyMembers = parsed;
        } catch {
          // ignore malformed JSON
        }
      }

      const password = String(formData.get("password") || "").trim();
      if (password) {
        if (password.length < 8) {
          return { success: false, error: "Password must be at least 8 characters." };
        }
        updates.password = await bcrypt.hash(password, 12);
      }
    }

    const dobStr = formData.get("dateOfBirth") as string | null;
    if (dobStr) {
      const dateOfBirth = new Date(dobStr);
      if (!Number.isNaN(dateOfBirth.getTime())) {
        updates.dateOfBirth = dateOfBirth;
        if (!formData.has("isMinor")) {
          updates.isMinor = calculateAgeYears(dateOfBirth) < 16;
        }
      }
    }

    const orgIdForUpload = target.organizationId?.toString();
    const profileImageFile = formData.get("profileImage") as File | null;
    const identityDocumentFile = formData.get("identityDocument") as File | null;

    if (profileImageFile && profileImageFile instanceof File && profileImageFile.size > 0) {
      const profileImage = await uploadValidatedImage(profileImageFile, {
        organizationId: orgIdForUpload,
        category: "profiles",
      });
      if (profileImage) updates.profileImage = profileImage;
    }

    if (identityDocumentFile && identityDocumentFile instanceof File && identityDocumentFile.size > 0) {
      const identityDocument = await uploadValidatedImage(identityDocumentFile, {
        organizationId: orgIdForUpload,
        category: "documents",
      });
      if (identityDocument) updates.identityDocument = identityDocument;
    }

    await User.findByIdAndUpdate(id, { $set: updates });
    revalidatePath("/dashboard/users");
    return { success: true };
  } catch (error: unknown) {
    const err = error as { code?: number; keyValue?: Record<string, unknown> };
    if (err?.code === 11000) {
      if (err.keyValue?.email) return { success: false, error: "Email already exists" };
      if (err.keyValue?.accountNumber)
        return { success: false, error: "Account Number already exists" };
      return { success: false, error: "Duplicate entry detected" };
    }
    return actionErrorResponse(error);
  }
}

export async function updateNotificationPreferences(
  userId: string,
  prefs: { push: boolean; sms: boolean; email: boolean }
) {
  try {
    await requireMemberAccess(userId, { verifyActive: true });
    await connectDB();
    await User.findByIdAndUpdate(userId, {
      $set: {
        notificationPrefs: {
          push: Boolean(prefs.push),
          sms: Boolean(prefs.sms),
          email: Boolean(prefs.email),
        },
      },
    });
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getUsersByOrg(organizationId: string) {
  try {
    const actor = await requireSession();
    const effectiveOrgId =
      actor.role === "DEVELOPER" ? organizationId : actor.organizationId || "";

    if (!effectiveOrgId) {
      return { success: false, error: "Organization ID is required." };
    }
    if (actor.role !== "DEVELOPER" && effectiveOrgId !== actor.organizationId) {
      return { success: false, error: "Forbidden: Cross-organization access denied." };
    }

    await connectDB();
    const users = await User.find({ organizationId: effectiveOrgId })
      .populate("organizationId", SAFE_ORG_PROJECTION)
      .populate("familyMembers.memberId", SAFE_FAMILY_PROJECTION)
      .sort({ name: 1 })
      .lean();

    return { success: true, data: JSON.parse(JSON.stringify(users)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getAllUsers() {
  try {
    await requireDeveloper(false);
    await connectDB();
    const users = await User.find({})
      .populate("organizationId", SAFE_ORG_PROJECTION)
      .populate("familyMembers.memberId", SAFE_FAMILY_PROJECTION)
      .sort({ createdAt: -1 })
      .lean();
    return { success: true, data: JSON.parse(JSON.stringify(users)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function toggleUserStatus(id: string, currentStatus: boolean) {
  try {
    await connectDB();
    const targetUser = await User.findById(id).select("role organizationId").lean();
    if (!targetUser) return { success: false, error: "User not found" };
    if (targetUser.role === "DEVELOPER") {
      return { success: false, error: "The Developer account cannot be disabled." };
    }

    await requireOrgAdmin(targetUser.organizationId?.toString(), {
      allowSecondary: false,
      allowDeveloper: true,
    });

    await User.findByIdAndUpdate(id, { $set: { isActive: !currentStatus } });
    revalidatePath("/dashboard/users");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function deleteUser(id: string) {
  try {
    await requireDeveloper();
    await connectDB();

    const targetUser = await User.findById(id).select("role").lean();
    if (!targetUser) return { success: false, error: "User not found" };
    if (targetUser.role === "DEVELOPER") {
      return { success: false, error: "The Developer account is protected and cannot be deleted." };
    }

    // Protect financial referential integrity on live production data
    const [depCount, loanCount] = await Promise.all([
      Deposit.countDocuments({ userId: id }),
      Loan.countDocuments({ userId: id }),
    ]);
    if (depCount > 0 || loanCount > 0) {
      return {
        success: false,
        error: `Cannot delete member with ${depCount} deposits and ${loanCount} loans. Disable the account instead to preserve financial audit history.`,
      };
    }

    await User.findByIdAndDelete(id);
    revalidatePath("/dashboard/users");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * Verifies ONLY the currently authenticated Admin/Developer's own password
 * (eliminates arbitrary userId password-oracle vulnerability).
 */
export async function verifyAdminPassword(_ignoredUserId: string, targetPass: string) {
  try {
    const actor = await requireSession({ verifyActive: true });
    if (actor.role !== "ADMIN" && actor.role !== "DEVELOPER") {
      return { success: false, error: "Primary Administrator privileges required." };
    }
    await connectDB();
    const user = await User.findById(actor.id).select("+password").lean();
    if (!user || !user.password) {
      return { success: false, error: "Credentials not found." };
    }
    const isValid = await bcrypt.compare(targetPass, user.password);
    return { success: isValid, error: isValid ? null : "Invalid administrator password." };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getMemberAdvanceAudit(targetUserId: string) {
  try {
    await connectDB();
    const target = await User.findById(targetUserId)
      .select("name accountNumber organizationId advanceBalance")
      .lean();
    if (!target || !target.organizationId) {
      return { success: false, error: "Member not found." };
    }

    await requireOrgAdmin(target.organizationId.toString(), {
      allowSecondary: true,
      allowDeveloper: true,
      verifyActive: false,
    });

    const userObjId = new mongoose.Types.ObjectId(targetUserId);
    const orgObjId = new mongoose.Types.ObjectId(target.organizationId.toString());

    const [depAgg, loanAgg, adjustments] = await Promise.all([
      Deposit.aggregate([
        { $match: { userId: userObjId, organizationId: orgObjId, status: "APPROVED" } },
        {
          $group: {
            _id: null,
            depositAdvanceInflow: { $sum: { $ifNull: ["$advancedPayment", 0] } },
            depositCreditUsed: { $sum: { $ifNull: ["$creditUsed", 0] } },
          },
        },
      ]),
      Loan.aggregate([
        {
          $match: {
            userId: userObjId,
            organizationId: orgObjId,
            status: { $nin: ["DELETED", "REJECTED"] },
          },
        },
        { $unwind: "$payments" },
        { $match: { "payments.verified": true, "payments.type": "ADVANCE" } },
        { $group: { _id: null, loanAdvanceInflow: { $sum: "$payments.amount" } } },
      ]),
      AdvanceAdjustment.find({ userId: userObjId, organizationId: orgObjId })
        .populate("adminId", "name email")
        .sort({ createdAt: -1 })
        .limit(25)
        .lean(),
    ]);

    const depositAdvanceInflow = depAgg[0]?.depositAdvanceInflow || 0;
    const depositCreditUsed = depAgg[0]?.depositCreditUsed || 0;
    const loanAdvanceInflow = loanAgg[0]?.loanAdvanceInflow || 0;
    const priorAdjustmentsDelta = adjustments.reduce((s, a) => s + (a.delta || 0), 0);

    const computedFromTransactions = depositAdvanceInflow + loanAdvanceInflow - depositCreditUsed;
    const expectedWithAdjustments = computedFromTransactions + priorAdjustmentsDelta;
    const storedBalance = target.advanceBalance || 0;

    return {
      success: true,
      data: JSON.parse(
        JSON.stringify({
          member: {
            _id: target._id.toString(),
            name: target.name,
            accountNumber: target.accountNumber,
            storedBalance,
          },
          breakdown: {
            depositAdvanceInflow,
            loanAdvanceInflow,
            depositCreditUsed,
            computedFromTransactions,
            priorAdjustmentsDelta,
            expectedWithAdjustments,
            unexplainedDrift: storedBalance - expectedWithAdjustments,
          },
          adjustments,
        })
      ),
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * Audited NON-LEDGER member advance balance editor.
 * Strictly updates ONLY `User.advanceBalance` + `AdvanceAdjustment` + `AdminAudit`.
 * GUARANTEED ZERO impact on BankLedger, Deposits, Loans, Aggregations, or Financial Statements.
 */
export async function adjustMemberAdvanceBalance(params: {
  targetUserId: string;
  newBalance: number;
  reason: string;
}) {
  try {
    await connectDB();
    const target = await User.findById(params.targetUserId)
      .select("organizationId advanceBalance name accountNumber")
      .lean();
    if (!target || !target.organizationId) {
      return { success: false, error: "Member not found." };
    }

    const { user: actor, organizationId } = await requireOrgAdmin(
      target.organizationId.toString(),
      { allowSecondary: false, allowDeveloper: true }
    );

    const newBalance = Number(params.newBalance);
    if (!Number.isFinite(newBalance) || newBalance < 0) {
      return { success: false, error: "New advance balance must be zero or a positive number." };
    }

    const reason = String(params.reason || "").trim();
    if (reason.length < 5) {
      return {
        success: false,
        error: "Please provide a clear audit reason (at least 5 characters).",
      };
    }

    const result = await withTransaction(async (session) => {
      const userDoc = await User.findById(params.targetUserId).session(session || null);
      if (!userDoc) throw new Error("Member not found.");

      const previousBalance = userDoc.advanceBalance || 0;
      const delta = newBalance - previousBalance;

      userDoc.advanceBalance = newBalance;
      await userDoc.save({ session });

      const [adjustment] = await AdvanceAdjustment.create(
        [
          {
            organizationId: new mongoose.Types.ObjectId(organizationId),
            userId: userDoc._id,
            adminId: new mongoose.Types.ObjectId(actor.id),
            previousBalance,
            newBalance,
            delta,
            reason: reason.slice(0, 500),
            affectsAccounts: false,
          },
        ],
        { session }
      );

      await AdminAudit.create(
        [
          {
            adminId: actor.id,
            organizationId,
            action: "NON_LEDGER_ADVANCE_ADJUST",
            previousValues: {
              targetUserId: params.targetUserId,
              memberName: userDoc.name,
              advanceBalance: previousBalance,
            },
            newValues: {
              targetUserId: params.targetUserId,
              memberName: userDoc.name,
              advanceBalance: newBalance,
              delta,
              reason,
              affectsAccounts: false,
            },
            status: "SUCCESS",
          },
        ],
        { session }
      );

      await Notification.create(
        [
          {
            organizationId: new mongoose.Types.ObjectId(organizationId),
            senderId: new mongoose.Types.ObjectId(actor.id),
            recipientId: userDoc._id,
            category: "DEPOSIT",
            actionUrl: "/dashboard?tab=deposit",
            title: "Advance Credit Wallet Updated",
            message: `Your advance credit wallet was updated from Rs. ${previousBalance.toLocaleString()} to Rs. ${newBalance.toLocaleString()}. Reason: ${reason}`,
            type: "INFO",
            isRead: false,
          },
        ],
        { session }
      );

      return adjustment;
    });

    revalidatePath("/dashboard/users");
    revalidatePath("/dashboard");

    // Non-blocking Advance Wallet email receipt
    sendEmailToMember({
      organizationId,
      userId: params.targetUserId,
      category: "DEPOSIT",
      settingGate: "depositNotifications",
      allowFamilyCc: true,
      build: ({ ctx, recipientName, minorBanner }) => {
        const rendered = renderDynamicEmail({
          orgName: ctx.orgName,
          templateConfig: ctx.templateConfig,
          recipientName,
          minorBanner,
          badgeText: "Advance Wallet Updated",
          badgeTone: "indigo",
          headline: "Your Advance Credit Balance Was Updated",
          introText: `Your cooperative advance credit wallet has been adjusted by the administrator. Reason: ${reason}`,
          rows: [
            { label: "Previous Advance Balance", value: formatMoney(result.previousBalance) },
            {
              label: "Adjustment",
              value: `${result.delta >= 0 ? "+" : ""}${formatMoney(result.delta)}`,
            },
            {
              label: "New Advance Balance",
              value: formatMoney(result.newBalance),
              highlight: true,
            },
          ],
          ctaLabel: "View My Wallet",
          ctaUrl: `${getPortalBaseUrl()}/dashboard?tab=deposit`,
        });
        return {
          subject: `Advance Wallet Updated — Balance ${formatMoney(result.newBalance)}`,
          ...rendered,
        };
      },
    }).catch(() => {});

    return { success: true, data: JSON.parse(JSON.stringify(result)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function updateUserAdvanceBalance(
  targetUserId: string,
  newAmount: number,
  _adminId: string,
  adminPassword: string
) {
  try {
    const authCheck = await verifyAdminPassword("", adminPassword);
    if (!authCheck.success) {
      return { success: false, error: "Invalid administrator password." };
    }
    return adjustMemberAdvanceBalance({
      targetUserId,
      newBalance: newAmount,
      reason: "Manual advance balance adjustment",
    });
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function addFamilyMemberLink(
  userId: string,
  targetMemberId: string,
  relationship: string
) {
  try {
    await requireMemberAccess(userId, { verifyActive: true });
    await connectDB();

    if (!userId || !targetMemberId || userId === targetMemberId) {
      return { success: false, error: "Please select a different member to link." };
    }
    const cleanRel = String(relationship || "").trim();
    if (!cleanRel) {
      return { success: false, error: "Relationship label is required." };
    }

    const [sourceUser, targetUser] = await Promise.all([
      User.findById(userId).select("organizationId familyMembers"),
      User.findById(targetMemberId).select("organizationId name").lean(),
    ]);

    if (!sourceUser || !targetUser) {
      return { success: false, error: "Member account not found." };
    }
    if (
      sourceUser.organizationId?.toString() !== targetUser.organizationId?.toString()
    ) {
      return {
        success: false,
        error: "Linked family accounts must belong to the same organization.",
      };
    }

    const existing = (sourceUser.familyMembers || []).find(
      (f) => f.memberId.toString() === targetMemberId
    );
    if (existing) {
      existing.relationship = cleanRel.slice(0, 60);
    } else {
      sourceUser.familyMembers.push({
        memberId: new mongoose.Types.ObjectId(targetMemberId),
        relationship: cleanRel.slice(0, 60),
      });
    }

    await sourceUser.save();
    revalidatePath("/dashboard/users");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function updateGuardianLink(userId: string, guardianId: string | null) {
  try {
    await connectDB();
    const target = await User.findById(userId).select("organizationId").lean();
    if (!target || !target.organizationId) {
      return { success: false, error: "Member not found." };
    }

    await requireOrgAdmin(target.organizationId.toString(), {
      allowSecondary: true,
      allowDeveloper: true,
    });

    if (guardianId) {
      if (guardianId === userId) {
        return { success: false, error: "A member cannot be their own guardian." };
      }
      const guardian = await User.findById(guardianId).select("organizationId").lean();
      if (!guardian) {
        return { success: false, error: "Selected guardian not found." };
      }
      if (guardian.organizationId?.toString() !== target.organizationId.toString()) {
        return { success: false, error: "Guardian must belong to the same organization." };
      }
      await User.findByIdAndUpdate(userId, {
        $set: { guardianId: new mongoose.Types.ObjectId(guardianId) },
      });
    } else {
      await User.findByIdAndUpdate(userId, { $set: { guardianId: null } });
    }

    revalidatePath("/dashboard/users");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function removeFamilyMemberLink(userId: string, targetMemberId: string) {
  try {
    await requireMemberAccess(userId, { verifyActive: true });
    await connectDB();
    await User.findByIdAndUpdate(userId, {
      $pull: { familyMembers: { memberId: targetMemberId } },
    });
    revalidatePath("/dashboard/users");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getUserBalance(userId: string) {
  try {
    await requireMemberAccess(userId);
    await connectDB();
    const user = await User.findById(userId).select("advanceBalance").lean();
    return { success: true, balance: user?.advanceBalance || 0 };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function bulkImportUsers(
  usersData: Array<Record<string, unknown>>,
  organizationId: string
) {
  try {
    const { organizationId: scopedOrgId } = await requireOrgAdmin(organizationId, {
      allowSecondary: false,
      allowDeveloper: true,
    });
    await connectDB();

    if (!Array.isArray(usersData) || usersData.length === 0) {
      return { success: false, error: "No users to import." };
    }

    const hashedPassword = await bcrypt.hash("User@123", 12);

    // Explicitly whitelist fields to prevent mass assignment (role escalation / advanceBalance injection)
    const usersToInsert = usersData.map((u) => {
      const dob = u.dateOfBirth ? new Date(String(u.dateOfBirth)) : undefined;
      const validDob = dob && !Number.isNaN(dob.getTime()) ? dob : undefined;
      const isMinor = validDob ? calculateAgeYears(validDob) < 16 : false;

      return {
        name: String(u.name || "").trim(),
        nickname: u.nickname ? String(u.nickname).trim() : undefined,
        email: String(u.email || "").toLowerCase().trim(),
        accountNumber: String(u.accountNumber || "").trim(),
        phoneNumber: u.phoneNumber ? String(u.phoneNumber).trim() : undefined,
        gender:
          u.gender === "Male" || u.gender === "Female" || u.gender === "Other"
            ? u.gender
            : undefined,
        committeeRole:
          u.committeeRole === "Adhyaksha" ||
          u.committeeRole === "Upadhyaksha" ||
          u.committeeRole === "Sachib" ||
          u.committeeRole === "Sadasya"
            ? u.committeeRole
            : "Sadasya",
        dateOfBirth: validDob,
        isMinor,
        password: hashedPassword,
        organizationId: scopedOrgId,
        isActive: true,
        role: "USER",
        isLoanApprover: false,
        isSecondaryAdmin: false,
        advanceBalance: 0,
        address: {
          street: u.street ? String(u.street).trim() : undefined,
          city: u.city ? String(u.city).trim() : undefined,
          state: u.state ? String(u.state).trim() : undefined,
          zip: u.zip ? String(u.zip).trim() : undefined,
        },
      };
    });

    const result = await User.insertMany(usersToInsert, { ordered: false });
    revalidatePath("/dashboard/users");
    return { success: true, count: result.length };
  } catch (error: unknown) {
    const err = error as { name?: string; code?: number; result?: { nInserted?: number } };
    if (err?.name === "BulkWriteError" || err?.code === 11000) {
      const insertedCount = err.result?.nInserted || 0;
      if (insertedCount > 0) {
        revalidatePath("/dashboard/users");
        return {
          success: true,
          count: insertedCount,
          warning: "Some records were skipped due to duplicate email or account numbers.",
        };
      }
      return {
        success: false,
        error: "Bulk import failed. Duplicate emails or account numbers detected.",
      };
    }
    return actionErrorResponse(error);
  }
}

export async function getLinkedAccounts(userId: string) {
  try {
    await requireMemberAccess(userId);
    await connectDB();

    const [user, guardedMinors] = await Promise.all([
      User.findById(userId)
        .select("familyMembers")
        .populate("familyMembers.memberId", SAFE_FAMILY_PROJECTION)
        .lean(),
      User.find({ guardianId: userId, isActive: true })
        .select(SAFE_FAMILY_PROJECTION)
        .lean(),
    ]);

    const familyList = (user?.familyMembers || []).filter((f) => Boolean(f.memberId));
    const existingIds = new Set(
      familyList.map((f) => (f.memberId as unknown as { _id: { toString(): string } })._id.toString())
    );

    const combined = [
      ...familyList,
      ...guardedMinors
        .filter((m) => !existingIds.has(m._id.toString()))
        .map((m) => ({ memberId: m, relationship: "Minor (Guardian)" })),
    ];

    return {
      success: true,
      familyMembers: JSON.parse(JSON.stringify(combined)),
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function changeUserPassword(id: string, currentPass: string, newPass: string) {
  try {
    const actor = await requireSession({ verifyActive: true });
    if (actor.id !== id && actor.role !== "DEVELOPER") {
      return { success: false, error: "Forbidden: You can only change your own password." };
    }
    if (!newPass || newPass.length < 8) {
      return { success: false, error: "New password must be at least 8 characters long." };
    }

    await connectDB();
    const user = await User.findById(id).select("+password");
    if (!user) return { success: false, error: "User not found" };

    if (user.password && actor.id === id) {
      const isMatch = await bcrypt.compare(currentPass, user.password);
      if (!isMatch) {
        return { success: false, error: "Current password is incorrect." };
      }
    }

    user.password = await bcrypt.hash(newPass, 12);
    await user.save();
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

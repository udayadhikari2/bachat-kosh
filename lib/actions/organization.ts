"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";
import User from "@/lib/models/User";
import Deposit from "@/lib/models/Deposit";
import Loan from "@/lib/models/Loan";
import {
  requireDeveloper,
  requireOrgAdmin,
  requireSession,
  actionErrorResponse,
} from "@/lib/auth/guards";
import { uploadValidatedImage } from "@/lib/services/storage";

const parseNum = (val: FormDataEntryValue | null, fallback: number): number => {
  if (val === null || val === "") return fallback;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export async function createOrganization(formData: FormData) {
  try {
    await requireDeveloper();
    await connectDB();

    const name = String(formData.get("name") || "").trim();
    const bankName = String(formData.get("bankName") || "").trim();
    const accountNo = String(formData.get("accountNo") || "").trim();
    const accountName = String(formData.get("accountName") || "").trim();

    if (!name || !bankName || !accountNo || !accountName) {
      return { success: false, error: "Organization name and bank details are required." };
    }

    const bankQrFile = formData.get("bankQr") as File | null;
    const bankQr =
      bankQrFile && bankQrFile instanceof File && bankQrFile.size > 0
        ? (await uploadValidatedImage(bankQrFile, { category: "qr" })) || ""
        : "";

    const newOrg = await Organization.create({
      name,
      bankDetails: { bankName, accountNo, accountName },
      bankQr,
      config: {
        monthlyDepositAmount: parseNum(formData.get("depositAmount"), 1000),
        lateFee: parseNum(formData.get("lateFee"), 30),
        interestRate: parseNum(formData.get("interestRate"), 12),
        penaltyRate: parseNum(formData.get("penaltyRate"), 20),
        deadlineDay: parseNum(formData.get("deadlineDay"), 30),
        renewalPeriod: parseNum(formData.get("renewalPeriod"), 180),
        serviceChargeRate: parseNum(formData.get("serviceChargeRate"), 0.5),
        renewalChargeRate: parseNum(formData.get("renewalChargeRate"), 0.5),
        showLiquidityWarning:
          formData.get("showLiquidityWarning") === "on" ||
          formData.get("showLiquidityWarning") === "true",
        liquidityReservePercentage: parseNum(formData.get("liquidityReservePercentage"), 10),
      },
      isActive: true,
    });

    revalidatePath("/dashboard/organizations");
    return { success: true, data: JSON.parse(JSON.stringify(newOrg)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getOrganizations() {
  try {
    await requireDeveloper(false);
    await connectDB();
    const orgs = await Organization.find({}).sort({ createdAt: -1 }).lean();
    return { success: true, data: JSON.parse(JSON.stringify(orgs)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function updateOrganization(id: string, formData: FormData) {
  try {
    // Allowed for DEVELOPER or Primary ADMIN of that organization
    await requireOrgAdmin(id, { allowSecondary: false, allowDeveloper: true });
    await connectDB();

    const existing = await Organization.findById(id);
    if (!existing) return { success: false, error: "Organization not found" };

    // Use dot-notation $set so existing renewalPeriod, serviceChargeRate, renewalChargeRate & financials are NEVER wiped!
    const setFields: Record<string, unknown> = {
      name: String(formData.get("name") || existing.name).trim(),
      "bankDetails.bankName": String(
        formData.get("bankName") || existing.bankDetails.bankName
      ).trim(),
      "bankDetails.accountNo": String(
        formData.get("accountNo") || existing.bankDetails.accountNo
      ).trim(),
      "bankDetails.accountName": String(
        formData.get("accountName") || existing.bankDetails.accountName
      ).trim(),
      "config.monthlyDepositAmount": parseNum(
        formData.get("depositAmount"),
        existing.config.monthlyDepositAmount
      ),
      "config.lateFee": parseNum(formData.get("lateFee"), existing.config.lateFee),
      "config.interestRate": parseNum(formData.get("interestRate"), existing.config.interestRate),
      "config.penaltyRate": parseNum(formData.get("penaltyRate"), existing.config.penaltyRate),
      "config.renewalPeriod": parseNum(
        formData.get("renewalPeriod"),
        existing.config.renewalPeriod ?? 180
      ),
      "config.serviceChargeRate": parseNum(
        formData.get("serviceChargeRate"),
        existing.config.serviceChargeRate ?? 0.5
      ),
      "config.renewalChargeRate": parseNum(
        formData.get("renewalChargeRate"),
        existing.config.renewalChargeRate ?? 0.5
      ),
      "config.showLiquidityWarning":
        formData.get("showLiquidityWarning") === "on" ||
        formData.get("showLiquidityWarning") === "true",
      "config.liquidityReservePercentage": parseNum(
        formData.get("liquidityReservePercentage"),
        existing.config.liquidityReservePercentage ?? 10
      ),
    };

    const bankQrFile = formData.get("bankQr") as File | null;
    if (bankQrFile && bankQrFile instanceof File && bankQrFile.size > 0) {
      const qrUrl = await uploadValidatedImage(bankQrFile, {
        organizationId: id,
        category: "qr",
      });
      if (qrUrl) setFields.bankQr = qrUrl;
    }

    await Organization.findByIdAndUpdate(id, { $set: setFields });
    revalidatePath("/dashboard/organizations");
    revalidatePath("/dashboard/settings");
    return { success: true as const };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * Uploads the Organization's System & PWA Logo (displayed in Sidebar, Member Header,
 * Login page, Browser Favicon, PWA Home Screen App Icon, and optionally Email Templates).
 */
export async function uploadOrganizationLogo(formData: FormData) {
  try {
    const requestedOrgId = (formData.get("organizationId") as string) || undefined;
    const { organizationId } = await requireOrgAdmin(requestedOrgId, {
      allowSecondary: false,
      allowDeveloper: true,
    });
    const file = formData.get("logo") as File | null;
    if (!file || !(file instanceof File) || file.size <= 0) {
      return {
        success: false as const,
        error: "Please select a valid square logo image (PNG, JPG, or WebP, max 5 MB).",
      };
    }

    const uploadedUrl = await uploadValidatedImage(file, {
      organizationId,
      category: "logos",
    });
    if (!uploadedUrl) {
      return {
        success: false as const,
        error: "Logo upload failed. Check image format (PNG/JPG/WebP) and size (max 5 MB).",
      };
    }

    const syncEmailLogo = formData.get("syncEmailLogo") !== "false";
    await connectDB();

    const setFields: Record<string, unknown> = { logoUrl: uploadedUrl };
    if (syncEmailLogo) {
      setFields["emailTemplateConfig.logoUrl"] = uploadedUrl;
    }

    await Organization.findByIdAndUpdate(organizationId, { $set: setFields });

    revalidatePath("/");
    revalidatePath("/login");
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/settings");
    revalidatePath("/manifest.webmanifest");
    return { success: true as const, logoUrl: uploadedUrl };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function removeOrganizationLogo(organizationId?: string) {
  try {
    const { organizationId: scopedOrgId } = await requireOrgAdmin(organizationId, {
      allowSecondary: false,
      allowDeveloper: true,
    });
    await connectDB();
    await Organization.findByIdAndUpdate(scopedOrgId, {
      $set: { logoUrl: "" },
    });
    revalidatePath("/");
    revalidatePath("/login");
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/settings");
    revalidatePath("/manifest.webmanifest");
    return { success: true as const };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function updateOrganizationNotificationSettings(
  id: string,
  settings: {
    broadcastLoanDisbursedToAll: boolean;
    broadcastMonthlyReportPublished: boolean;
    broadcastRateRevisionToAll: boolean;
    autoMonthlyDepositReminder: boolean;
    autoLoanDueReminder: boolean;
    loanReminderDaysBefore: number;
  }
) {
  try {
    await requireOrgAdmin(id, { allowSecondary: false, allowDeveloper: true });
    await connectDB();

    const leadDays = Math.max(1, Math.min(60, Number(settings.loanReminderDaysBefore) || 15));
    await Organization.findByIdAndUpdate(id, {
      $set: {
        notificationSettings: {
          broadcastLoanDisbursedToAll: Boolean(settings.broadcastLoanDisbursedToAll),
          broadcastMonthlyReportPublished: Boolean(settings.broadcastMonthlyReportPublished),
          broadcastRateRevisionToAll: Boolean(settings.broadcastRateRevisionToAll),
          autoMonthlyDepositReminder: Boolean(settings.autoMonthlyDepositReminder),
          autoLoanDueReminder: Boolean(settings.autoLoanDueReminder),
          loanReminderDaysBefore: leadDays,
        },
      },
    });

    revalidatePath("/dashboard/settings");
    return { success: true as const };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function deleteOrganization(id: string) {
  try {
    await requireDeveloper();
    await connectDB();

    // Prevent accidental deletion of organizations with live financial records
    const [depCount, loanCount] = await Promise.all([
      Deposit.countDocuments({ organizationId: id }),
      Loan.countDocuments({ organizationId: id }),
    ]);

    if (depCount > 0 || loanCount > 0) {
      return {
        success: false,
        error: `Cannot delete organization with ${depCount} deposits and ${loanCount} loans. Disable the organization instead to preserve audit history.`,
      };
    }

    await Organization.findByIdAndDelete(id);
    revalidatePath("/dashboard/organizations");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function toggleOrganizationStatus(id: string, currentStatus: boolean) {
  try {
    await requireDeveloper();
    await connectDB();
    await Organization.findByIdAndUpdate(id, { $set: { isActive: !currentStatus } });
    revalidatePath("/dashboard/organizations");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getOrganization(id: string) {
  try {
    const actor = await requireSession();
    if (actor.role !== "DEVELOPER" && actor.organizationId !== id) {
      return { success: false, error: "Forbidden: Cross-organization access denied." };
    }

    await connectDB();
    const org = await Organization.findById(id).lean();
    if (!org) return { success: false, error: "Organization not found" };
    return { success: true, data: JSON.parse(JSON.stringify(org)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function assignOrgAdmin(
  orgId: string,
  name: string,
  email: string,
  password: string
) {
  try {
    await requireDeveloper();
    await connectDB();

    const org = await Organization.findById(orgId);
    if (!org) return { success: false, error: "Organization not found" };

    if (!password || password.length < 8) {
      return { success: false, error: "Password must be at least 8 characters long." };
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const emailLower = email.toLowerCase().trim();

    if (org.adminId) {
      await User.findByIdAndUpdate(org.adminId, {
        $set: { name: name.trim(), email: emailLower, password: hashedPassword },
      });
      revalidatePath("/dashboard/organizations");
      return { success: true, updated: true };
    }

    const existing = await User.findOne({ email: emailLower }).select("_id").lean();
    if (existing) {
      return { success: false, error: "Email is already in use by another account" };
    }

    const admin = await User.create({
      name: name.trim(),
      email: emailLower,
      password: hashedPassword,
      role: "ADMIN",
      organizationId: org._id,
      accountNumber: `ADMIN-${org._id.toString().slice(-6).toUpperCase()}`,
      isLoanApprover: true,
      isSecondaryAdmin: false,
      isActive: true,
      isMinor: false,
      advanceBalance: 0,
      familyMembers: [],
    });

    await Organization.findByIdAndUpdate(orgId, { $set: { adminId: admin._id } });
    revalidatePath("/dashboard/organizations");
    return { success: true, updated: false };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function updateOrgAdminCredentials(
  orgId: string,
  newName?: string,
  newEmail?: string,
  newPassword?: string
) {
  try {
    await requireDeveloper();
    await connectDB();

    const org = await Organization.findById(orgId);
    if (!org) return { success: false, error: "Organization not found" };
    if (!org.adminId) return { success: false, error: "No admin assigned yet" };

    const updates: Record<string, unknown> = {};
    if (newName) updates.name = newName.trim();
    if (newEmail) updates.email = newEmail.toLowerCase().trim();
    if (newPassword) {
      if (newPassword.length < 8) {
        return { success: false, error: "Password must be at least 8 characters long." };
      }
      updates.password = await bcrypt.hash(newPassword, 12);
    }

    await User.findByIdAndUpdate(org.adminId, { $set: updates });
    revalidatePath("/dashboard/organizations");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getOrgAdminInfo(orgId: string) {
  try {
    await requireDeveloper(false);
    await connectDB();

    const org = (await Organization.findById(orgId).select("adminId").lean()) as {
      adminId?: string;
    } | null;
    if (!org || !org.adminId) return { success: true, admin: null };

    const admin = await User.findById(org.adminId).select("name email isActive").lean();
    return { success: true, admin: admin ? JSON.parse(JSON.stringify(admin)) : null };
  } catch (error) {
    return { ...actionErrorResponse(error), admin: null };
  }
}

"use server";

import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/db";
import { withTransaction } from "@/lib/db/transactions";
import User from "@/lib/models/User";
import Aggregation from "@/lib/models/Aggregation";
import Deposit from "@/lib/models/Deposit";
import AdminAudit from "@/lib/models/AdminAudit";
import Notification from "@/lib/models/Notification";
import Organization from "@/lib/models/Organization";
import { requireOrgAdmin, actionErrorResponse } from "@/lib/auth/guards";
import {
  getCurrentNepaliDate,
  getNepaliMonthEndAd,
  getNextNepaliMonth,
  parseNepaliMonth,
} from "@/lib/domain/nepali-date";
import { reconcileFromMonth } from "@/lib/services/ledger-service";
import { sendEmailToMember } from "@/lib/email/email-service";
import { buildWelcomeEmail } from "@/lib/email/templates";

export interface EnrollMemberWithEntryNavInput {
  organizationId?: string;
  enrollmentType: "NEW_MEMBER" | "EXISTING_MEMBER";
  // Existing member selector
  existingMemberId?: string;
  // New member details
  name?: string;
  email?: string;
  accountNumber?: string;
  phoneNumber?: string;
  password?: string;
  // Valuation & financial parameters
  entryNavAmount: number;
  valuationMode: "FAIR_MARKET" | "REALIZED_CASH";
  joiningMonth: string;
  startingMonthlyDepositMonth?: string;
  includeCurrentMonthDeposit?: boolean;
  currentMonthDepositAmount?: number;
  admissionFee?: number;
  paymentDate?: Date | string;
  remarks?: string;
}

/**
 * Atomically enrolls a new (or existing) member with their Entry NAV capital contribution:
 * 1. Creates the User (with `joinedMonth` so no false past-unpaid months are generated) OR updates an existing member.
 * 2. Records an `Aggregation` entry of type `"NAV"` so BankLedger & Cooperative Equity increase cleanly.
 * 3. Optionally books an Admission Fee (`MISCELLANEOUS`) and/or the joining month's regular `MONTHLY` deposit.
 * 4. Logs `ENROLL_MEMBER_ENTRY_NAV` in `AdminAudit` and sends a private welcome Notification to the member.
 * 5. Reconciles BankLedger from `joiningMonth` onward.
 */
export async function enrollMemberWithEntryNav(params: EnrollMemberWithEntryNavInput) {
  try {
    const { user: admin, organizationId } = await requireOrgAdmin(params.organizationId, {
      allowSecondary: false,
      allowDeveloper: true,
    });
    await connectDB();

    const entryNavAmount = Math.round(Number(params.entryNavAmount) || 0);
    if (!Number.isFinite(entryNavAmount) || entryNavAmount <= 0) {
      return { success: false as const, error: "Entry NAV amount must be greater than zero." };
    }

    const parsedJoining = parseNepaliMonth(params.joiningMonth);
    if (!parsedJoining.valid) {
      return { success: false as const, error: "Valid joining BS month is required." };
    }

    const includeCurrentMonthDeposit = Boolean(params.includeCurrentMonthDeposit);
    const defaultStartMonth = includeCurrentMonthDeposit
      ? parsedJoining.normalized
      : getNextNepaliMonth(parsedJoining.normalized);

    const parsedStart = parseNepaliMonth(params.startingMonthlyDepositMonth || defaultStartMonth);
    const startingMonthlyDepositMonth = parsedStart.valid
      ? parsedStart.normalized
      : defaultStartMonth;

    const admissionFee = Math.max(0, Math.round(Number(params.admissionFee) || 0));
    const org = await Organization.findById(organizationId)
      .select("name config.monthlyDepositAmount")
      .lean();
    if (!org) {
      return { success: false as const, error: "Organization not found." };
    }

    const monthlyDepositAmount = includeCurrentMonthDeposit
      ? Math.max(
          0,
          Math.round(
            Number(params.currentMonthDepositAmount) || org.config?.monthlyDepositAmount || 1000
          )
        )
      : 0;

    // Validate date falls cleanly on past month end if backdated
    const currentNepali = getCurrentNepaliDate();
    let finalDate = params.paymentDate ? new Date(params.paymentDate) : new Date();
    if (Number.isNaN(finalDate.getTime())) finalDate = new Date();
    const isPastMonth =
      parsedJoining.year < currentNepali.year ||
      (parsedJoining.year === currentNepali.year && parsedJoining.month < currentNepali.month);
    if (isPastMonth && !params.paymentDate) {
      finalDate = getNepaliMonthEndAd(parsedJoining.year, parsedJoining.month);
    }

    // Pre-validate New Member fields before opening DB transaction
    let hashedPassword = "";
    const trimmedName = String(params.name || "").trim();
    const trimmedEmail = String(params.email || "").toLowerCase().trim();
    const trimmedAcc = String(params.accountNumber || "").trim();
    const trimmedPhone = String(params.phoneNumber || "").trim() || undefined;

    if (params.enrollmentType === "NEW_MEMBER") {
      if (!trimmedName || !trimmedEmail || !trimmedAcc) {
        return {
          success: false as const,
          error: "Full name, email, and account number are required to onboard a new member.",
        };
      }
      const rawPassword = String(params.password || "").trim() || "User@123";
      hashedPassword = await bcrypt.hash(rawPassword, 12);
    } else if (!params.existingMemberId) {
      return {
        success: false as const,
        error: "Please select an existing member to record Entry NAV for.",
      };
    }

    const orgObjId = new mongoose.Types.ObjectId(organizationId);
    const adminObjId = new mongoose.Types.ObjectId(admin.id);
    const modeLabel =
      params.valuationMode === "REALIZED_CASH" ? "Realized Cash NAV" : "Full Fair-Market NAV";

    const result = await withTransaction(async (session) => {
      let memberDoc: {
        _id: mongoose.Types.ObjectId;
        name: string;
        accountNumber: string;
        email: string;
      };

      if (params.enrollmentType === "NEW_MEMBER") {
        const [createdUser] = await User.create(
          [
            {
              name: trimmedName,
              email: trimmedEmail,
              password: hashedPassword,
              role: "USER",
              organizationId: orgObjId,
              accountNumber: trimmedAcc,
              phoneNumber: trimmedPhone,
              isActive: true,
              advanceBalance: 0,
              joinedMonth: startingMonthlyDepositMonth,
              entryNavPaid: entryNavAmount,
            },
          ],
          { session }
        );
        memberDoc = {
          _id: createdUser._id,
          name: createdUser.name,
          accountNumber: createdUser.accountNumber,
          email: createdUser.email,
        };
      } else {
        const existingUser = await User.findOneAndUpdate(
          {
            _id: new mongoose.Types.ObjectId(params.existingMemberId!),
            organizationId: orgObjId,
            role: "USER",
          },
          {
            $inc: { entryNavPaid: entryNavAmount },
            $set: { joinedMonth: startingMonthlyDepositMonth, isActive: true },
          },
          { session, new: true }
        );
        if (!existingUser) {
          throw new Error("Selected member not found in your organization.");
        }
        memberDoc = {
          _id: existingUser._id,
          name: existingUser.name,
          accountNumber: existingUser.accountNumber,
          email: existingUser.email,
        };
      }

      const navRemarkParts = [
        `Entry NAV Buy-In (${modeLabel})`,
        `Effective ${parsedJoining.normalized}`,
        `Monthly savings start: ${startingMonthlyDepositMonth}`,
        params.remarks ? String(params.remarks).trim() : "",
      ].filter(Boolean);

      const [navAgg] = await Aggregation.create(
        [
          {
            organizationId: orgObjId,
            adminId: adminObjId,
            type: "NAV",
            memberId: memberDoc._id,
            amount: entryNavAmount,
            month: parsedJoining.normalized,
            date: finalDate,
            remarks: navRemarkParts.join(" • ").slice(0, 500),
          },
        ],
        { session }
      );

      let feeAggId: mongoose.Types.ObjectId | null = null;
      if (admissionFee > 0) {
        const [feeAgg] = await Aggregation.create(
          [
            {
              organizationId: orgObjId,
              adminId: adminObjId,
              type: "MISCELLANEOUS",
              memberId: memberDoc._id,
              amount: admissionFee,
              month: parsedJoining.normalized,
              date: finalDate,
              remarks: `New Member Admission Fee — ${memberDoc.name} (#${memberDoc.accountNumber})`,
            },
          ],
          { session }
        );
        feeAggId = feeAgg._id;
      }

      let initialDepositId: mongoose.Types.ObjectId | null = null;
      if (includeCurrentMonthDeposit && monthlyDepositAmount > 0) {
        const existingMonthDep = await Deposit.findOne({
          organizationId: orgObjId,
          userId: memberDoc._id,
          depositType: "MONTHLY",
          month: parsedJoining.normalized,
          status: { $in: ["APPROVED", "PENDING"] },
        })
          .session(session || null)
          .lean();

        if (!existingMonthDep) {
          const [dep] = await Deposit.create(
            [
              {
                userId: memberDoc._id,
                organizationId: orgObjId,
                amount: monthlyDepositAmount,
                advancedPayment: 0,
                creditUsed: 0,
                month: parsedJoining.normalized,
                depositType: "MONTHLY",
                depositDate: finalDate,
                status: "APPROVED",
                fineApplied: 0,
                remarks: `Initial Monthly Deposit on Entry NAV Enrollment (${parsedJoining.normalized})`,
                verifiedBy: adminObjId,
              },
            ],
            { session }
          );
          initialDepositId = dep._id;
        }
      }

      await AdminAudit.create(
        [
          {
            adminId: admin.id,
            organizationId,
            action: "ENROLL_MEMBER_ENTRY_NAV",
            newValues: {
              enrollmentType: params.enrollmentType,
              memberId: memberDoc._id,
              memberName: memberDoc.name,
              accountNumber: memberDoc.accountNumber,
              entryNavAmount,
              admissionFee,
              monthlyDepositAmount,
              valuationMode: params.valuationMode,
              joiningMonth: parsedJoining.normalized,
              startingMonthlyDepositMonth,
              navAggregationId: navAgg._id,
              feeAggregationId: feeAggId,
              initialDepositId,
            },
            status: "SUCCESS",
          },
        ],
        { session }
      );

      // Strictly private welcome notification for the enrolled member
      const totalPaid = entryNavAmount + admissionFee + monthlyDepositAmount;
      await Notification.create(
        [
          {
            organizationId: orgObjId,
            senderId: adminObjId,
            recipientId: memberDoc._id,
            relatedId: navAgg._id,
            category: "ACCOUNT",
            actionUrl: "/dashboard",
            title: `Welcome to ${org.name} — Equal Member Share Active`,
            message: `Your Entry NAV capital of Rs. ${entryNavAmount.toLocaleString()} (total Rs. ${totalPaid.toLocaleString()}) has been verified for ${parsedJoining.normalized}. Your regular monthly deposits begin from ${startingMonthlyDepositMonth}.`,
            type: "SUCCESS",
            isRead: false,
            readBy: [],
          },
        ],
        { session }
      );

      return {
        memberId: memberDoc._id.toString(),
        memberName: memberDoc.name,
        accountNumber: memberDoc.accountNumber,
        entryNavAmount,
        admissionFee,
        monthlyDepositAmount,
        totalPaid,
        joiningMonth: parsedJoining.normalized,
        startingMonthlyDepositMonth,
      };
    });

    await reconcileFromMonth(organizationId, parsedJoining.normalized).catch((err) =>
      console.error("[NAV_ENTRY_RECONCILE_WARN]:", err)
    );

    // Non-blocking Entry NAV Welcome Email
    sendEmailToMember({
      organizationId,
      userId: result.memberId,
      category: "WELCOME",
      settingGate: "welcomeEmails",
      allowFamilyCc: false,
      build: ({ ctx, minorBanner }) =>
        buildWelcomeEmail({
          orgName: ctx.orgName,
          templateConfig: ctx.templateConfig,
          memberName: result.memberName,
          accountNumber: result.accountNumber,
          email: trimmedEmail || "",
          monthlyDepositAmount: org.config?.monthlyDepositAmount ?? 1000,
          entryNavPaid: result.entryNavAmount,
          joinedMonth: result.startingMonthlyDepositMonth,
          minorBanner,
        }),
    }).catch(() => {});

    revalidatePath("/dashboard");
    revalidatePath("/dashboard/nav-entry");
    revalidatePath("/dashboard/users");
    revalidatePath("/dashboard/deposits/aggregation");
    revalidatePath("/dashboard/bank-ledger");
    revalidatePath("/dashboard/reports");

    return { success: true as const, data: result };
  } catch (error: unknown) {
    const err = error as { code?: number; keyValue?: Record<string, unknown> };
    if (err?.code === 11000) {
      if (err.keyValue?.email) {
        return { success: false as const, error: "A user with this email already exists." };
      }
      if (err.keyValue?.accountNumber) {
        return { success: false as const, error: "This account number is already in use." };
      }
      return { success: false as const, error: "Duplicate member entry detected." };
    }
    return actionErrorResponse(error);
  }
}

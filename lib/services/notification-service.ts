import mongoose from "mongoose";
import connectDB from "@/lib/db";
import Notification, { type NotificationCategory } from "@/lib/models/Notification";
import Organization, { type INotificationSettings } from "@/lib/models/Organization";
import User from "@/lib/models/User";
import Deposit from "@/lib/models/Deposit";
import Loan from "@/lib/models/Loan";
import AdminAudit from "@/lib/models/AdminAudit";
import {
  compareNepaliMonths,
  escapeRegex,
  formatNepaliDate,
  getCurrentNepaliDate,
  getCurrentNepaliMonthStr,
  getUnpaidNepaliMonths,
  isInLastDaysOfBsMonth,
  parseNepaliMonth,
} from "@/lib/domain/nepali-date";
import { calculateLoanStats, DEFAULT_LOAN_PERIOD_DAYS } from "@/lib/domain/loan-math";
import { sendBatchOrgEmails, sendEmailToMember } from "@/lib/email/email-service";
import {
  buildAuditReportEmail,
  buildDepositReminderEmail,
  buildLoanReminderEmail,
} from "@/lib/email/templates";

export const DEFAULT_NOTIFICATION_SETTINGS: INotificationSettings = {
  broadcastLoanDisbursedToAll: false,
  broadcastMonthlyReportPublished: true,
  broadcastRateRevisionToAll: true,
  autoMonthlyDepositReminder: true,
  autoLoanDueReminder: true,
  loanReminderDaysBefore: 15,
};

export function resolveNotificationSettings(
  raw?: Partial<INotificationSettings> | null
): INotificationSettings {
  return {
    broadcastLoanDisbursedToAll: Boolean(
      raw?.broadcastLoanDisbursedToAll ?? DEFAULT_NOTIFICATION_SETTINGS.broadcastLoanDisbursedToAll
    ),
    broadcastMonthlyReportPublished:
      raw?.broadcastMonthlyReportPublished !== undefined
        ? Boolean(raw.broadcastMonthlyReportPublished)
        : DEFAULT_NOTIFICATION_SETTINGS.broadcastMonthlyReportPublished,
    broadcastRateRevisionToAll:
      raw?.broadcastRateRevisionToAll !== undefined
        ? Boolean(raw.broadcastRateRevisionToAll)
        : DEFAULT_NOTIFICATION_SETTINGS.broadcastRateRevisionToAll,
    autoMonthlyDepositReminder:
      raw?.autoMonthlyDepositReminder !== undefined
        ? Boolean(raw.autoMonthlyDepositReminder)
        : DEFAULT_NOTIFICATION_SETTINGS.autoMonthlyDepositReminder,
    autoLoanDueReminder:
      raw?.autoLoanDueReminder !== undefined
        ? Boolean(raw.autoLoanDueReminder)
        : DEFAULT_NOTIFICATION_SETTINGS.autoLoanDueReminder,
    loanReminderDaysBefore: Math.max(
      1,
      Math.min(60, Number(raw?.loanReminderDaysBefore) || DEFAULT_NOTIFICATION_SETTINGS.loanReminderDaysBefore)
    ),
  };
}

/**
 * Pure helper for loan due reminder milestones (tested in Vitest with dummy fixtures).
 */
export function getLoanReminderBucket(
  daysRemaining: number,
  leadDays = 15
): "OVERDUE" | "DUE_3D" | "DUE_7D" | "DUE_SOON" | null {
  if (daysRemaining < 0) return "OVERDUE";
  if (daysRemaining <= 3) return "DUE_3D";
  if (daysRemaining <= 7) return "DUE_7D";
  if (daysRemaining <= leadDays) return "DUE_SOON";
  return null;
}

async function createDeduplicatedNotification(params: {
  organizationId: mongoose.Types.ObjectId;
  senderId: mongoose.Types.ObjectId;
  recipientId?: mongoose.Types.ObjectId;
  targetRole?: "ADMIN" | "USER" | "ALL";
  relatedId?: mongoose.Types.ObjectId;
  category: NotificationCategory;
  dedupeKey: string;
  actionUrl?: string;
  title: string;
  message: string;
  type: "INFO" | "WARNING" | "SUCCESS";
}): Promise<boolean> {
  const exists = await Notification.exists({ dedupeKey: params.dedupeKey });
  if (exists) return false;

  await Notification.create({
    organizationId: params.organizationId,
    senderId: params.senderId,
    ...(params.recipientId ? { recipientId: params.recipientId } : {}),
    ...(params.targetRole && !params.recipientId ? { targetRole: params.targetRole } : {}),
    ...(params.relatedId ? { relatedId: params.relatedId } : {}),
    category: params.category,
    dedupeKey: params.dedupeKey,
    actionUrl: params.actionUrl,
    title: params.title,
    message: params.message,
    type: params.type,
    isRead: false,
    readBy: [],
  });
  return true;
}

/**
 * Idempotent, strictly private auto-reminders for a single member on dashboard load:
 * 1) Unpaid monthly deposit reminder (strictly ONLY for this member!)
 * 2) Active loan due-soon / overdue reminder (strictly ONLY for this borrower!)
 */
export async function ensureMemberAutoReminders(userId: string): Promise<number> {
  try {
    await connectDB();
    const user = await User.findById(userId)
      .select("_id name accountNumber organizationId role isActive joinedMonth")
      .lean();
    if (!user || !user.isActive || !user.organizationId || user.role !== "USER") return 0;

    const orgIdObj = new mongoose.Types.ObjectId(user.organizationId.toString());
    const userIdObj = new mongoose.Types.ObjectId(user._id.toString());
    const org = await Organization.findById(orgIdObj)
      .select("name config financials rateHistory notificationSettings adminId")
      .lean();
    if (!org) return 0;

    const settings = resolveNotificationSettings(org.notificationSettings);
    if (!settings.autoMonthlyDepositReminder && !settings.autoLoanDueReminder) return 0;

    const senderId = org.adminId || userIdObj;
    const todayBs = getCurrentNepaliDate();
    const currentMonthStr = getCurrentNepaliMonthStr();
    let createdCount = 0;

    // 1. Private Monthly Deposit Reminder (ONLY if genuinely unpaid!)
    if (settings.autoMonthlyDepositReminder && currentMonthStr) {
      const paidOrPending = await Deposit.find({
        organizationId: orgIdObj,
        userId: userIdObj,
        depositType: "MONTHLY",
        status: { $in: ["APPROVED", "PENDING"] },
      })
        .select("month")
        .lean();

      // Exclude the opening balance snapshot month (e.g. Poush 2082) when initial opening
      // balance / framework baseline is set — individual monthly tracking starts the next month!
      const excludeBaselineMonth = Boolean(
        org.financials?.isFrameworkLocked ||
          Number(org.financials?.initialOpeningBalance || 0) > 0 ||
          Number(org.financials?.initialMonthlyCollection || 0) > 0
      );

      const unpaidMonths = getUnpaidNepaliMonths(
        org.financials?.initialOpeningMonth,
        org.financials?.initialOpeningYear,
        paidOrPending.map((d) => d.month),
        currentMonthStr,
        user.joinedMonth,
        { excludeBaselineMonth }
      );

      const pastUnpaidMonths = unpaidMonths.filter(
        (m) => m.toLowerCase() !== currentMonthStr.toLowerCase()
      );
      const currentIsUnpaid = unpaidMonths.some(
        (m) => m.toLowerCase() === currentMonthStr.toLowerCase()
      );
      const hasPastUnpaid = pastUnpaidMonths.length > 0;

      // Current month reminder ONLY in the last 5 days of the Nepali BS month!
      const { inWindow: isInLast5Days, daysLeftInMonth } = isInLastDaysOfBsMonth(todayBs, 5);

      if (hasPastUnpaid || (currentIsUnpaid && isInLast5Days)) {
        const monthlyAmt = org.config?.monthlyDepositAmount ?? 1000;
        const lateFee = org.config?.lateFee ?? 30;
        // Never count current (not-yet-due) month inside the overdue past-months list!
        const monthsToNotify = hasPastUnpaid ? pastUnpaidMonths : [currentMonthStr];
        const dedupeKey = hasPastUnpaid
          ? `auto-dep-overdue:${user._id.toString()}:${currentMonthStr.toLowerCase()}`
          : `auto-dep-eom5:${user._id.toString()}:${currentMonthStr.toLowerCase()}`;

        const dueLabel =
          daysLeftInMonth === 0
            ? "due today (month-end)"
            : `due in ${daysLeftInMonth} day${daysLeftInMonth === 1 ? "" : "s"} (month-end)`;

        const created = await createDeduplicatedNotification({
          organizationId: orgIdObj,
          senderId,
          recipientId: userIdObj,
          category: "REMINDER",
          dedupeKey,
          actionUrl: "/dashboard?tab=deposit",
          title: hasPastUnpaid
            ? `Monthly Deposit Overdue (${pastUnpaidMonths.length} month${pastUnpaidMonths.length > 1 ? "s" : ""})`
            : `Monthly Deposit Reminder — ${currentMonthStr}`,
          message: hasPastUnpaid
            ? `You have ${pastUnpaidMonths.length} unpaid past monthly deposit(s): ${pastUnpaidMonths.slice(0, 3).join(", ")}. Standard amount is Rs. ${monthlyAmt.toLocaleString()} (+ Rs. ${lateFee} flat late fee per past month). If you have already made this payment, please ignore this reminder.`
            : `Friendly reminder: Your monthly savings deposit of Rs. ${monthlyAmt.toLocaleString()} for ${currentMonthStr} is ${dueLabel} (avoid Rs. ${lateFee} late fee). If you have already made this payment, please ignore this reminder.`,
          type: hasPastUnpaid ? "WARNING" : "INFO",
        });
        if (created) createdCount++;

        // Deduplicated Google SMTP Deposit Reminder (safe & non-blocking)
        sendEmailToMember({
          organizationId: orgIdObj.toString(),
          userId: user._id.toString(),
          category: "REMINDER",
          settingGate: "depositReminders",
          allowFamilyCc: true,
          dedupeKey: `email:${dedupeKey}`,
          build: ({ ctx, minorBanner }) =>
            buildDepositReminderEmail({
              orgName: ctx.orgName,
              templateConfig: ctx.templateConfig,
              memberName: user.name,
              accountNumber: user.accountNumber || "",
              unpaidMonths: monthsToNotify,
              monthlyAmount: monthlyAmt,
              lateFee,
              hasPastUnpaid,
              minorBanner,
            }),
        }).catch(() => {});
      }
    }

    // 2. Private Loan Due / Overdue Reminder (strictly ONLY for this borrower!)
    if (settings.autoLoanDueReminder) {
      const activeLoans = await Loan.find({
        organizationId: orgIdObj,
        userId: userIdObj,
        status: { $in: ["ACTIVE", "OVERDUE"] },
      }).lean();

      const renewalPeriod = org.config?.renewalPeriod || DEFAULT_LOAN_PERIOD_DAYS;
      const rateHistory = org.rateHistory || [];
      const bsMonthStamp = `${todayBs.year}-${todayBs.month}`;

      for (const loan of activeLoans) {
        const st = calculateLoanStats(loan as any, undefined, {
          defaultRenewalPeriod: renewalPeriod,
          rateHistory: rateHistory as any,
        });
        const bucket = getLoanReminderBucket(st.daysRemaining, settings.loanReminderDaysBefore);
        if (!bucket) continue;

        const dedupeKey =
          bucket === "OVERDUE"
            ? `auto-loan:${loan._id.toString()}:OVERDUE:${bsMonthStamp}`
            : `auto-loan:${loan._id.toString()}:${bucket}:${loan.renewalCount || 0}`;

        const created = await createDeduplicatedNotification({
          organizationId: orgIdObj,
          senderId,
          recipientId: userIdObj,
          relatedId: loan._id,
          category: "REMINDER",
          dedupeKey,
          actionUrl: "/dashboard?tab=loans",
          title:
            bucket === "OVERDUE"
              ? `Loan Overdue by ${Math.abs(st.daysRemaining)} Days`
              : `Loan Due in ${st.daysRemaining} Day${st.daysRemaining === 1 ? "" : "s"}`,
          message:
            bucket === "OVERDUE"
              ? `Your loan (Due ${formatNepaliDate(loan.dueDate)}) is overdue. Current payable balance is Rs. ${st.outstandingAmount.toLocaleString()}. Pay interest + renewal fee or settle to avoid additional penalty.`
              : `Your loan of Rs. ${loan.principalAmount.toLocaleString()} is due on ${formatNepaliDate(loan.dueDate)}. Current payable amount is Rs. ${st.outstandingAmount.toLocaleString()}.`,
          type: bucket === "OVERDUE" || bucket === "DUE_3D" ? "WARNING" : "INFO",
        });
        if (created) createdCount++;

        // Deduplicated Google SMTP Loan Remaining-Days & Live Outstanding Reminder
        const renewalFeeRate = org.config?.renewalChargeRate ?? 0.5;
        const estRenewalFee = Math.ceil((st.principalOutstanding * renewalFeeRate) / 100);
        const unpaidInterestTotal = Math.max(0, st.unpaidBaseInterest + st.unpaidPenaltyInterest);
        sendEmailToMember({
          organizationId: orgIdObj.toString(),
          userId: user._id.toString(),
          category: "REMINDER",
          settingGate: "loanDueReminders",
          allowFamilyCc: true,
          dedupeKey: `email:${dedupeKey}`,
          build: ({ ctx }) =>
            buildLoanReminderEmail({
              orgName: ctx.orgName,
              templateConfig: ctx.templateConfig,
              borrowerName: user.name,
              accountNumber: user.accountNumber || "",
              principalBalance: st.principalOutstanding,
              accruedInterest: st.unpaidBaseInterest,
              accruedPenalty: st.unpaidPenaltyInterest,
              renewalFee: estRenewalFee,
              totalToRenew: unpaidInterestTotal + estRenewalFee,
              totalToSettle: st.outstandingAmount,
              daysRemaining: st.daysRemaining,
              dueDate: loan.dueDate ? new Date(loan.dueDate) : new Date(),
            }),
        }).catch(() => {});
      }
    }

    return createdCount;
  } catch {
    return 0;
  }
}

/**
 * Admin 1-Click Automated Reminders Dispatch:
 * Sends strictly private reminders ONLY to unpaid members and due-soon/overdue borrowers.
 */
export async function dispatchOrgReminders(organizationId: string, adminId: string) {
  await connectDB();
  const orgIdObj = new mongoose.Types.ObjectId(organizationId);
  const adminObjId = new mongoose.Types.ObjectId(adminId);

  const [org, activeMembers, activeLoans] = await Promise.all([
    Organization.findById(orgIdObj)
      .select("name config financials rateHistory notificationSettings")
      .lean(),
    User.find({ organizationId: orgIdObj, role: "USER", isActive: true })
      .select("_id name accountNumber joinedMonth")
      .lean(),
    Loan.find({ organizationId: orgIdObj, status: { $in: ["ACTIVE", "OVERDUE"] } }).lean(),
  ]);

  if (!org) return { success: false as const, error: "Organization not found." };

  const settings = resolveNotificationSettings(org.notificationSettings);
  const todayBs = getCurrentNepaliDate();
  const currentMonthStr = getCurrentNepaliMonthStr();
  const monthExactRegex = new RegExp(`^${escapeRegex(currentMonthStr)}$`, "i");

  const paidCurrentMonth = await Deposit.find({
    organizationId: orgIdObj,
    depositType: "MONTHLY",
    month: { $regex: monthExactRegex },
    status: { $in: ["APPROVED", "PENDING"] },
  })
    .select("userId")
    .lean();

  const paidUserSet = new Set(paidCurrentMonth.map((d) => d.userId.toString()));
  const monthlyAmt = org.config?.monthlyDepositAmount ?? 1000;
  const lateFee = org.config?.lateFee ?? 30;
  const dayKey = `${todayBs.year}-${todayBs.month}-${todayBs.day}`;

  let depositRemindersSent = 0;
  for (const m of activeMembers) {
    if (paidUserSet.has(m._id.toString())) continue;
    if (m.joinedMonth) {
      const parsedJoined = parseNepaliMonth(m.joinedMonth);
      if (parsedJoined.valid && compareNepaliMonths(currentMonthStr, parsedJoined.normalized) < 0) {
        continue;
      }
    }
    const created = await createDeduplicatedNotification({
      organizationId: orgIdObj,
      senderId: adminObjId,
      recipientId: m._id,
      category: "REMINDER",
      dedupeKey: `admin-dep-rem:${m._id.toString()}:${currentMonthStr.toLowerCase()}:${dayKey}`,
      actionUrl: "/dashboard?tab=deposit",
      title: `Monthly Deposit Reminder — ${currentMonthStr}`,
      message: `Hello ${m.name}, your monthly savings deposit of Rs. ${monthlyAmt.toLocaleString()} for ${currentMonthStr} is due before month-end (late fee Rs. ${lateFee}). If you have already made this payment, please ignore this reminder.`,
      type: "WARNING",
    });
    if (created) depositRemindersSent++;

    sendEmailToMember({
      organizationId,
      userId: m._id.toString(),
      category: "REMINDER",
      settingGate: "depositReminders",
      allowFamilyCc: true,
      dedupeKey: `email:admin-dep-rem:${m._id.toString()}:${currentMonthStr.toLowerCase()}:${dayKey}`,
      build: ({ ctx, minorBanner }) =>
        buildDepositReminderEmail({
          orgName: ctx.orgName,
          templateConfig: ctx.templateConfig,
          memberName: m.name,
          accountNumber: m.accountNumber || "",
          unpaidMonths: [currentMonthStr],
          monthlyAmount: monthlyAmt,
          lateFee,
          hasPastUnpaid: false,
          minorBanner,
        }),
    }).catch(() => {});
  }

  let loanRemindersSent = 0;
  const renewalPeriod = org.config?.renewalPeriod || DEFAULT_LOAN_PERIOD_DAYS;
  const rateHistory = org.rateHistory || [];

  for (const loan of activeLoans) {
    const st = calculateLoanStats(loan as any, undefined, {
      defaultRenewalPeriod: renewalPeriod,
      rateHistory: rateHistory as any,
    });
    const bucket = getLoanReminderBucket(st.daysRemaining, settings.loanReminderDaysBefore);
    if (!bucket) continue;

    const created = await createDeduplicatedNotification({
      organizationId: orgIdObj,
      senderId: adminObjId,
      recipientId: loan.userId,
      relatedId: loan._id,
      category: "REMINDER",
      dedupeKey: `admin-loan-rem:${loan._id.toString()}:${dayKey}`,
      actionUrl: "/dashboard?tab=loans",
      title:
        bucket === "OVERDUE"
          ? `Loan Payment Overdue (${Math.abs(st.daysRemaining)}d)`
          : `Loan Due Soon (${st.daysRemaining}d remaining)`,
      message: `Your loan (Due ${formatNepaliDate(loan.dueDate)}) has a current payable balance of Rs. ${st.outstandingAmount.toLocaleString()}. Please submit payment or renew via your Loans tab.`,
      type: "WARNING",
    });
    if (created) loanRemindersSent++;

    const borrowerInfo = activeMembers.find((m) => m._id.toString() === loan.userId.toString());
    const renewalFeeRate = org.config?.renewalChargeRate ?? 0.5;
    const estRenewalFee = Math.ceil((st.principalOutstanding * renewalFeeRate) / 100);
    sendEmailToMember({
      organizationId,
      userId: loan.userId.toString(),
      category: "REMINDER",
      settingGate: "loanDueReminders",
      allowFamilyCc: true,
      dedupeKey: `email:admin-loan-rem:${loan._id.toString()}:${dayKey}`,
      build: ({ ctx }) =>
        buildLoanReminderEmail({
          orgName: ctx.orgName,
          templateConfig: ctx.templateConfig,
          borrowerName: borrowerInfo?.name || "Member",
          accountNumber: borrowerInfo?.accountNumber || "",
          principalBalance: st.principalOutstanding,
          accruedInterest: st.unpaidBaseInterest,
          accruedPenalty: st.unpaidPenaltyInterest,
          renewalFee: estRenewalFee,
          totalToRenew: Math.max(0, st.unpaidBaseInterest + st.unpaidPenaltyInterest) + estRenewalFee,
          totalToSettle: st.outstandingAmount,
          daysRemaining: st.daysRemaining,
          dueDate: loan.dueDate ? new Date(loan.dueDate) : new Date(),
        }),
    }).catch(() => {});
  }

  return {
    success: true as const,
    depositRemindersSent,
    loanRemindersSent,
    month: currentMonthStr,
  };
}

/**
 * Marks a BS month & year as the official published audit cutoff for members,
 * logs the publication in AdminAudit, and broadcasts to all org members when enabled.
 */
export async function publishMonthlyReportBroadcast(
  organizationId: string,
  monthStr: string,
  adminId: string
) {
  await connectDB();
  const parsed = parseNepaliMonth(monthStr);
  if (!parsed.valid) {
    return { success: false as const, error: "Invalid Nepali month." };
  }

  const orgIdObj = new mongoose.Types.ObjectId(organizationId);
  const adminObjId = new mongoose.Types.ObjectId(adminId);
  const org = await Organization.findById(orgIdObj)
    .select("name notificationSettings publishedAudit")
    .lean();
  if (!org) return { success: false as const, error: "Organization not found." };

  const now = new Date();
  const prevHistory = org.publishedAudit?.history || [];
  const nextHistory = [
    ...prevHistory.filter((h) => h.monthStr.toLowerCase() !== parsed.normalized.toLowerCase()),
    { monthStr: parsed.normalized, publishedAt: now, publishedBy: adminObjId },
  ].slice(-36);

  await Organization.findByIdAndUpdate(orgIdObj, {
    $set: {
      "publishedAudit.latestPublishedMonth": parsed.monthName,
      "publishedAudit.latestPublishedYear": parsed.year,
      "publishedAudit.publishedAt": now,
      "publishedAudit.publishedBy": adminObjId,
      "publishedAudit.history": nextHistory,
    },
  });

  await AdminAudit.create({
    adminId,
    organizationId,
    action: "PUBLISH_AUDIT_REPORT",
    previousValues: {
      latestPublishedMonth: org.publishedAudit?.latestPublishedMonth || "",
      latestPublishedYear: org.publishedAudit?.latestPublishedYear || 0,
    },
    newValues: {
      latestPublishedMonth: parsed.monthName,
      latestPublishedYear: parsed.year,
    },
    status: "SUCCESS",
  });

  const settings = resolveNotificationSettings(org.notificationSettings);
  let notifiedMembers = false;
  if (settings.broadcastMonthlyReportPublished) {
    await Notification.create({
      organizationId: orgIdObj,
      senderId: adminObjId,
      targetRole: "USER",
      category: "REPORT",
      actionUrl: "/dashboard?tab=reports",
      title: `Audited Monthly Report Published — ${parsed.normalized}`,
      message: `${org.name} has officially published the audited financial statement up to ${parsed.normalized}. Open the Reports tab to review and download your PDF copy.`,
      type: "SUCCESS",
      isRead: false,
      readBy: [],
    });
    notifiedMembers = true;

    // Non-blocking Google SMTP Broadcast for Published Audited Report
    sendBatchOrgEmails({
      organizationId,
      targetRole: "USER",
      category: "REPORT",
      settingGate: "auditReportEmails",
      dedupeKeyPrefix: `audit-pub:${parsed.normalized.toLowerCase()}`,
      buildForUser: ({ ctx, user }) =>
        buildAuditReportEmail({
          orgName: ctx.orgName,
          templateConfig: ctx.templateConfig,
          recipientName: user.name,
          monthStr: parsed.normalized,
        }),
    }).catch(() => {});
  }

  return {
    success: true as const,
    publishedMonthStr: parsed.normalized,
    notifiedMembers,
  };
}

/**
 * Allows Primary Admin to roll back or clear the published audit cutoff for members.
 */
export async function setPublishedAuditCutoff(
  organizationId: string,
  monthStr: string | null,
  adminId: string
) {
  await connectDB();
  const orgIdObj = new mongoose.Types.ObjectId(organizationId);
  const adminObjId = new mongoose.Types.ObjectId(adminId);

  if (!monthStr) {
    await Organization.findByIdAndUpdate(orgIdObj, {
      $set: {
        "publishedAudit.latestPublishedMonth": "",
        "publishedAudit.latestPublishedYear": 0,
      },
    });
    await AdminAudit.create({
      adminId,
      organizationId,
      action: "UNPUBLISH_AUDIT_REPORT",
      newValues: { latestPublishedMonth: "", latestPublishedYear: 0 },
      status: "SUCCESS",
    });
    return { success: true as const, publishedMonthStr: "" };
  }

  const parsed = parseNepaliMonth(monthStr);
  if (!parsed.valid) return { success: false as const, error: "Invalid Nepali month." };

  await Organization.findByIdAndUpdate(orgIdObj, {
    $set: {
      "publishedAudit.latestPublishedMonth": parsed.monthName,
      "publishedAudit.latestPublishedYear": parsed.year,
      "publishedAudit.publishedAt": new Date(),
      "publishedAudit.publishedBy": adminObjId,
    },
  });

  return { success: true as const, publishedMonthStr: parsed.normalized };
}

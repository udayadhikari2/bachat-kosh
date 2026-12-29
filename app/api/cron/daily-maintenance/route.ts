import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";
import Loan from "@/lib/models/Loan";
import User from "@/lib/models/User";
import { calculateAgeYears, getNepaliCalendarDays } from "@/lib/domain/nepali-date";
import { ensureMemberAutoReminders } from "@/lib/services/notification-service";
import {
  getNptDateKey,
  sendEmailToMember,
  sendEmailToOrgAdmins,
} from "@/lib/email/email-service";
import {
  buildBirthdayEmail,
  getPortalBaseUrl,
  renderDynamicEmail,
} from "@/lib/email/templates";

/**
 * Daily Maintenance Automation Endpoint (Vercel Cron / External Scheduler).
 *
 * Secured strictly with `CRON_SECRET` (`Authorization: Bearer <CRON_SECRET>`).
 * Runs idempotently once per day at 00:00 NPT (18:15 UTC):
 *  1. Marks active loans strictly past their Nepal calendar due date as `OVERDUE`.
 *  2. Dispatches deduplicated private loan-due (remaining days + live outstanding)
 *     and unpaid monthly-deposit in-app + Google SMTP reminders.
 *  3. Auto-sends branded Birthday Wishes via Google SMTP to members celebrating today (NPT).
 *  4. Sends Minor-Turning-16 milestone notices to Admins & Guardians for account upgrade review.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");

  if (!secret || authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    await connectDB();
    const now = new Date();
    const nptTodayKey = getNptDateKey(now); // YYYY-MM-DD in NPT
    const [nptYearStr, nptMonthStr, nptDayStr] = nptTodayKey.split("-");
    const nptMonth = Number(nptMonthStr);
    const nptDay = Number(nptDayStr);

    const activeOrgs = await Organization.find({ isActive: { $ne: false } })
      .select("_id name emailSettings")
      .lean();

    let totalLoansMarkedOverdue = 0;
    let totalRemindersCreated = 0;
    let totalBirthdaysSent = 0;
    let totalMinor16Alerts = 0;

    for (const org of activeOrgs) {
      const orgIdStr = org._id.toString();

      // 1. Update ACTIVE loans strictly past dueDate (by NPT calendar day) -> OVERDUE
      const activeLoans = await Loan.find({
        organizationId: org._id,
        status: "ACTIVE",
        balanceAmount: { $gt: 0 },
        dueDate: { $ne: null },
      })
        .select("_id dueDate")
        .lean();

      const overdueIds = activeLoans
        .filter((l) => l.dueDate && getNepaliCalendarDays(l.dueDate, now) > 0)
        .map((l) => l._id);

      if (overdueIds.length > 0) {
        await Loan.updateMany(
          { _id: { $in: overdueIds }, status: "ACTIVE" },
          { $set: { status: "OVERDUE" } }
        );
        totalLoansMarkedOverdue += overdueIds.length;
      }

      // 2. Idempotent private member reminders + Birthday Wishes + Minor-turning-16 checks
      const activeMembers = await User.find({
        organizationId: org._id,
        role: "USER",
        isActive: true,
      })
        .select("_id name accountNumber dateOfBirth isMinor guardianId")
        .lean();

      for (const m of activeMembers) {
        totalRemindersCreated += await ensureMemberAutoReminders(m._id.toString());

        if (m.dateOfBirth) {
          const dob = new Date(m.dateOfBirth);
          if (!Number.isNaN(dob.getTime())) {
            // Check Birthday match (UTC month/day of stored birth date against today's NPT date)
            const dobMonth = dob.getUTCMonth() + 1;
            const dobDay = dob.getUTCDate();
            if (dobMonth === nptMonth && dobDay === nptDay) {
              const bRes = await sendEmailToMember({
                organizationId: orgIdStr,
                userId: m._id.toString(),
                category: "BIRTHDAY",
                settingGate: "birthdayWishes",
                allowFamilyCc: true,
                dedupeKey: `bday:${m._id.toString()}:${nptYearStr}`,
                build: ({ ctx, minorBanner }) =>
                  buildBirthdayEmail({
                    orgName: ctx.orgName,
                    templateConfig: ctx.templateConfig,
                    memberName: m.name,
                    customMessage: ctx.emailSettings.birthdayCustomMessage,
                    minorBanner,
                  }),
              });
              if (bRes.sent) totalBirthdaysSent++;
            }

            // Check Minor turning 16 milestone
            if (m.isMinor && calculateAgeYears(dob, now) >= 16) {
              const m16Res = await sendEmailToOrgAdmins({
                organizationId: orgIdStr,
                category: "SYSTEM",
                settingGate: "minorAge16Alerts",
                dedupeKeyPrefix: `minor16:${m._id.toString()}`,
                build: ({ ctx, adminName }) => {
                  const rendered = renderDynamicEmail({
                    orgName: ctx.orgName,
                    templateConfig: ctx.templateConfig,
                    recipientName: adminName,
                    badgeText: "Minor Milestone (Age 16+)",
                    badgeTone: "indigo",
                    headline: `${m.name} (#${m.accountNumber}) Has Reached Age 16`,
                    introText: `${m.name} is currently marked as a Minor account and has now reached 16 years of age. You may review and upgrade this profile to an independent adult account with their own login email when ready.`,
                    ctaLabel: "Open Members Directory",
                    ctaUrl: `${getPortalBaseUrl()}/dashboard/users`,
                  });
                  return {
                    subject: `Minor Turning 16 Review: ${m.name} (#${m.accountNumber})`,
                    ...rendered,
                  };
                },
              });
              if (m16Res.sentCount > 0) totalMinor16Alerts++;
            }
          }
        }
      }
    }

    return NextResponse.json({
      success: true,
      organizationsProcessed: activeOrgs.length,
      loansMarkedOverdue: totalLoansMarkedOverdue,
      remindersCreated: totalRemindersCreated,
      birthdaysSent: totalBirthdaysSent,
      minor16Alerts: totalMinor16Alerts,
      ranAt: now.toISOString(),
    });
  } catch (error) {
    console.error("[CRON_DAILY_MAINTENANCE_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "Daily maintenance failed." },
      { status: 500 }
    );
  }
}

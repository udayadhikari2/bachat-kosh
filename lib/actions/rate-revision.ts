"use server";

import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/db";
import { withTransaction } from "@/lib/db/transactions";
import Organization from "@/lib/models/Organization";
import Loan from "@/lib/models/Loan";
import Notification from "@/lib/models/Notification";
import AdminAudit from "@/lib/models/AdminAudit";
import { requireOrgAdmin, actionErrorResponse } from "@/lib/auth/guards";
import { adToBs, bsToAd, formatNepaliDate } from "@/lib/domain/nepali-date";
import {
  calculateLoanStats,
  DEFAULT_LOAN_PERIOD_DAYS,
  resolveEffectiveRates,
} from "@/lib/domain/loan-math";
import { sendBatchOrgEmails } from "@/lib/email/email-service";
import { getPortalBaseUrl, renderDynamicEmail } from "@/lib/email/templates";

export interface RateRevisionInput {
  effectiveFrom: Date | string;
  interestRate: number;
  penaltyRate: number;
  serviceChargeRate: number;
  renewalChargeRate: number;
  remarks?: string;
  applyServiceChargeToUnpaidSinceEffective?: boolean;
}

function normalizeToNptStartOfDay(input: Date | string): { date: Date; bsLabel: string } {
  const bs = adToBs(input);
  if (!bs.year || !bs.monthName) {
    throw new Error("Invalid effective date.");
  }
  const nptMidnight = bsToAd(bs.year, bs.month, bs.day);
  return {
    date: nptMidnight,
    bsLabel: `${bs.monthName} ${bs.day}, ${bs.year}`,
  };
}

export async function getRateHistory(organizationId?: string) {
  try {
    const { organizationId: scopedOrgId } = await requireOrgAdmin(organizationId, {
      allowSecondary: true,
      allowDeveloper: true,
      verifyActive: false,
    });
    await connectDB();

    const org = await Organization.findById(scopedOrgId)
      .select("config rateHistory")
      .populate("rateHistory.createdBy", "name")
      .lean();
    if (!org) return { success: false, error: "Organization not found." };

    const sorted = [...(org.rateHistory || [])].sort(
      (a, b) => new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime()
    );

    return {
      success: true,
      data: JSON.parse(
        JSON.stringify({
          config: org.config,
          rateHistory: sorted,
        })
      ),
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * Read-only Live Impact Preview before committing a rate revision.
 * Shows exact affected active loans, any loans disbursed on/after `effectiveFrom`
 * with unpaid service charges, and locked completed loans that will stay untouched.
 */
export async function previewRateRevision(
  organizationId: string | undefined,
  input: RateRevisionInput
) {
  try {
    const { organizationId: scopedOrgId } = await requireOrgAdmin(organizationId, {
      allowSecondary: false,
      allowDeveloper: false,
    });
    await connectDB();

    const { date: effDate, bsLabel } = normalizeToNptStartOfDay(input.effectiveFrom);
    const interestRate = Number(input.interestRate);
    const penaltyRate = Number(input.penaltyRate);
    const serviceChargeRate = Number(input.serviceChargeRate);
    const renewalChargeRate = Number(input.renewalChargeRate);

    if (
      !Number.isFinite(interestRate) ||
      interestRate < 0 ||
      !Number.isFinite(penaltyRate) ||
      penaltyRate < 0 ||
      !Number.isFinite(serviceChargeRate) ||
      serviceChargeRate < 0 ||
      !Number.isFinite(renewalChargeRate) ||
      renewalChargeRate < 0
    ) {
      return { success: false, error: "All rates must be valid non-negative numbers." };
    }

    const orgObjId = new mongoose.Types.ObjectId(scopedOrgId);
    const [org, activeLoans, lockedCompletedCount] = await Promise.all([
      Organization.findById(orgObjId).select("config rateHistory").lean(),
      Loan.find({
        organizationId: orgObjId,
        status: { $in: ["ACTIVE", "OVERDUE"] },
      })
        .populate("userId", "name accountNumber")
        .lean(),
      Loan.countDocuments({
        organizationId: orgObjId,
        status: "COMPLETED",
        completedAt: { $gte: effDate },
      }),
    ]);

    if (!org) return { success: false, error: "Organization not found." };

    const renewalPeriod = org.config?.renewalPeriod || DEFAULT_LOAN_PERIOD_DAYS;
    const existingHistory = org.rateHistory || [];
    const simulatedHistory = [
      ...existingHistory.filter((r) => r.effectiveBsDate !== bsLabel),
      {
        effectiveFrom: effDate,
        effectiveBsDate: bsLabel,
        interestRate,
        penaltyRate,
        serviceChargeRate,
        renewalChargeRate,
        createdAt: new Date(),
      },
    ];

    const now = new Date();
    const sampleImpacts: Array<Record<string, unknown>> = [];
    const unpaidServiceChargeLoans: Array<Record<string, unknown>> = [];

    for (const loan of activeLoans) {
      if (loan.useCustomRates) continue;

      const beforeStats = calculateLoanStats(loan, now, {
        defaultRenewalPeriod: renewalPeriod,
        rateHistory: existingHistory,
      });
      const afterStats = calculateLoanStats(loan, now, {
        defaultRenewalPeriod: renewalPeriod,
        rateHistory: simulatedHistory,
      });

      const u = loan.userId as unknown as { name?: string; accountNumber?: string } | null;
      const diff = afterStats.totalInterest - beforeStats.totalInterest;

      sampleImpacts.push({
        loanId: loan._id.toString(),
        memberName: u?.name || "Unknown",
        accountNumber: u?.accountNumber || "N/A",
        activatedBs: formatNepaliDate(loan.activatedAt),
        principalOutstanding: beforeStats.principalOutstanding,
        interestBefore: beforeStats.totalInterest,
        interestAfter: afterStats.totalInterest,
        interestDelta: diff,
      });

      // Check loans disbursed on/after effectiveFrom whose service charge is still unpaid
      if (
        loan.activatedAt &&
        new Date(loan.activatedAt).getTime() >= effDate.getTime() &&
        (loan.serviceChargePaid || 0) === 0
      ) {
        const newSC = Math.ceil((loan.principalAmount * serviceChargeRate) / 100);
        if (newSC !== (loan.serviceChargeAmount || 0)) {
          unpaidServiceChargeLoans.push({
            loanId: loan._id.toString(),
            memberName: u?.name || "Unknown",
            accountNumber: u?.accountNumber || "N/A",
            activatedBs: formatNepaliDate(loan.activatedAt),
            oldServiceCharge: loan.serviceChargeAmount || 0,
            newServiceCharge: newSC,
          });
        }
      }
    }

    return {
      success: true,
      data: {
        effectiveBsDate: bsLabel,
        effectiveFrom: effDate.toISOString(),
        isBackdated: effDate.getTime() < now.getTime(),
        activeLoansAffected: sampleImpacts.length,
        lockedCompletedCount,
        unpaidServiceChargeLoans,
        sampleImpacts: sampleImpacts.slice(0, 15),
      },
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * Commits an effective-dated rate revision to `Organization.rateHistory[]` inside
 * a MongoDB transaction with full `AdminAudit` logging.
 */
export async function addRateRevision(
  organizationId: string | undefined,
  input: RateRevisionInput
) {
  try {
    const { user: admin, organizationId: scopedOrgId } = await requireOrgAdmin(organizationId, {
      allowSecondary: false,
      allowDeveloper: false,
    });

    const { date: effDate, bsLabel } = normalizeToNptStartOfDay(input.effectiveFrom);
    const interestRate = Number(input.interestRate);
    const penaltyRate = Number(input.penaltyRate);
    const serviceChargeRate = Number(input.serviceChargeRate);
    const renewalChargeRate = Number(input.renewalChargeRate);

    if (
      !Number.isFinite(interestRate) ||
      interestRate < 0 ||
      !Number.isFinite(penaltyRate) ||
      penaltyRate < 0 ||
      !Number.isFinite(serviceChargeRate) ||
      serviceChargeRate < 0 ||
      !Number.isFinite(renewalChargeRate) ||
      renewalChargeRate < 0
    ) {
      return { success: false, error: "All rates must be valid non-negative numbers." };
    }

    const result = await withTransaction(async (session) => {
      const org = await Organization.findById(scopedOrgId).session(session || null);
      if (!org) throw new Error("Organization not found.");

      const previousHistory = [...(org.rateHistory || [])];
      const previousConfig = { ...org.config };

      // Replace only if an entry already exists for the exact same BS date; otherwise append
      const filtered = (org.rateHistory || []).filter((r) => r.effectiveBsDate !== bsLabel);
      filtered.push({
        effectiveFrom: effDate,
        effectiveBsDate: bsLabel,
        interestRate,
        penaltyRate,
        serviceChargeRate,
        renewalChargeRate,
        remarks: input.remarks ? String(input.remarks).trim().slice(0, 400) : undefined,
        createdBy: new mongoose.Types.ObjectId(admin.id),
        createdAt: new Date(),
      });

      filtered.sort(
        (a, b) => new Date(a.effectiveFrom).getTime() - new Date(b.effectiveFrom).getTime()
      );
      org.rateHistory = filtered;

      // Sync current org.config to whichever revision is active TODAY
      const todayRates = resolveEffectiveRates(new Date(), filtered, org.config);
      org.config.interestRate = todayRates.interestRate;
      org.config.penaltyRate = todayRates.penaltyRate;
      org.config.serviceChargeRate = todayRates.serviceChargeRate;
      org.config.renewalChargeRate = todayRates.renewalChargeRate;

      org.markModified("rateHistory");
      org.markModified("config");
      await org.save({ session });

      let updatedServiceChargeCount = 0;
      if (input.applyServiceChargeToUnpaidSinceEffective) {
        const eligibleLoans = await Loan.find({
          organizationId: org._id,
          status: { $in: ["ACTIVE", "OVERDUE"] },
          useCustomRates: { $ne: true },
          activatedAt: { $gte: effDate },
          serviceChargePaid: { $lte: 0 },
        }).session(session || null);

        for (const loan of eligibleLoans) {
          loan.serviceCharge = serviceChargeRate;
          loan.serviceChargeAmount = Math.ceil((loan.principalAmount * serviceChargeRate) / 100);
          await loan.save({ session });
          updatedServiceChargeCount++;
        }
      }

      await AdminAudit.create(
        [
          {
            adminId: admin.id,
            organizationId: scopedOrgId,
            action: "ADD_RATE_REVISION",
            previousValues: { config: previousConfig, rateHistoryCount: previousHistory.length },
            newValues: {
              effectiveBsDate: bsLabel,
              effectiveFrom: effDate,
              interestRate,
              penaltyRate,
              serviceChargeRate,
              renewalChargeRate,
              remarks: input.remarks,
              updatedServiceChargeCount,
            },
            status: "SUCCESS",
          },
        ],
        { session }
      );

      if (org.notificationSettings?.broadcastRateRevisionToAll !== false) {
        await Notification.create(
          [
            {
              organizationId: org._id,
              senderId: new mongoose.Types.ObjectId(admin.id),
              targetRole: "USER",
              category: "SYSTEM",
              actionUrl: "/dashboard?tab=loans",
              title: `Loan Rates Revised (Effective ${bsLabel})`,
              message: `New cooperative rates effective from ${bsLabel}: Base Interest ${interestRate}%, Overdue Penalty ${penaltyRate}%, Service Charge ${serviceChargeRate}%, Renewal ${renewalChargeRate}%.`,
              type: "INFO",
              isRead: false,
              readBy: [],
            },
          ],
          { session }
        );
      }

      return { effectiveBsDate: bsLabel, updatedServiceChargeCount };
    });

    revalidatePath("/dashboard/settings");
    revalidatePath("/dashboard/loans");
    revalidatePath("/dashboard");

    // Non-blocking Rate Revision broadcast via Google SMTP
    sendBatchOrgEmails({
      organizationId: scopedOrgId,
      targetRole: "USER",
      category: "SYSTEM",
      settingGate: "rateRevisionEmails",
      dedupeKeyPrefix: `rate-rev:${result.effectiveBsDate}`,
      buildForUser: ({ ctx, user }) => {
        const rendered = renderDynamicEmail({
          orgName: ctx.orgName,
          templateConfig: ctx.templateConfig,
          recipientName: user.name,
          badgeText: "Policy Rate Revision",
          badgeTone: "indigo",
          headline: `Loan & Service Rates Revised — Effective ${result.effectiveBsDate}`,
          introText:
            "Our cooperative has updated its interest and fee schedule. All existing loans preserve prior rates up to the effective date and apply the revised rates piecewise from the effective date onward.",
          rows: [
            { label: "Effective Date (BS)", value: result.effectiveBsDate, highlight: true },
            { label: "Base Loan Interest", value: `${interestRate}% p.a.` },
            { label: "Overdue Penalty Rate", value: `${penaltyRate}% p.a.` },
            { label: "Service Charge", value: `${serviceChargeRate}%` },
            { label: "Renewal Charge", value: `${renewalChargeRate}%` },
          ],
          ctaLabel: "View My Loans",
          ctaUrl: `${getPortalBaseUrl()}/dashboard?tab=loans`,
        });
        return {
          subject: `Cooperative Rate Revision Effective ${result.effectiveBsDate} — ${ctx.orgName}`,
          ...rendered,
        };
      },
    }).catch(() => {});

    return { success: true, data: result };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import User from "@/lib/models/User";
import Deposit from "@/lib/models/Deposit";
import Loan from "@/lib/models/Loan";
import Organization from "@/lib/models/Organization";
import AdvanceAdjustment from "@/lib/models/AdvanceAdjustment";
import { requireMemberAccess, apiErrorResponse } from "@/lib/auth/guards";
import { calculateLoanStats } from "@/lib/domain/loan-math";

const SAFE_MEMBER_SELECT =
  "name nickname accountNumber email phoneNumber profileImage isMinor isActive allowFamilySwitch committeeRole role advanceBalance";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get("userId");
    if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
      return NextResponse.json(
        { success: false, error: "Valid userId parameter is required." },
        { status: 400 }
      );
    }

    await requireMemberAccess(userId, { verifyActive: false });
    await connectDB();

    const userObjId = new mongoose.Types.ObjectId(userId);

    const member = await User.findById(userObjId)
      .populate("guardianId", SAFE_MEMBER_SELECT)
      .populate("familyMembers.memberId", SAFE_MEMBER_SELECT)
      .lean();

    if (!member) {
      return NextResponse.json({ success: false, error: "Member not found." }, { status: 404 });
    }

    const orgId = member.organizationId?.toString();

    const [org, guardedMinors, linkedByOthers, deposits, loans, advanceAdjustments] =
      await Promise.all([
        orgId
          ? Organization.findById(orgId)
              .select("name config financials rateHistory bankDetails.bankName")
              .lean()
          : null,
        User.find({ guardianId: userObjId }).select(SAFE_MEMBER_SELECT).lean(),
        User.find({ "familyMembers.memberId": userObjId })
          .select(`${SAFE_MEMBER_SELECT} familyMembers`)
          .lean(),
        Deposit.aggregate([
          { $match: { userId: userObjId } },
          { $sort: { depositDate: -1, createdAt: -1 } },
          { $limit: 150 },
          {
            $addFields: {
              hasProof: {
                $gt: [{ $strLenCP: { $ifNull: ["$proof", ""] } }, 0],
              },
            },
          },
          { $project: { proof: 0 } },
        ]),
        Loan.find({ userId: userObjId, status: { $ne: "DELETED" } })
          .sort({ createdAt: -1 })
          .lean(),
        AdvanceAdjustment.find({ userId: userObjId })
          .populate("adminId", "name email")
          .sort({ createdAt: -1 })
          .limit(30)
          .lean(),
      ]);

    const rateHistory = org?.rateHistory || [];
    const defaultRenewalPeriod = org?.config?.renewalPeriod || 180;

    // Enrich loans with accurate cumulative stats & strip any huge base64 payment proofs
    const enrichedLoans = loans.map((l) => {
      const stats = calculateLoanStats(l as any, undefined, {
        defaultRenewalPeriod,
        rateHistory: rateHistory as any,
      });
      const sanitizedPayments = (l.payments || []).map((p: any) => ({
        ...p,
        hasProof: Boolean(p.proof),
        proof: typeof p.proof === "string" && p.proof.length <= 600 ? p.proof : undefined,
      }));
      return {
        ...l,
        payments: sanitizedPayments,
        stats,
      };
    });

    // Reverse family links (other accounts that list this member in their familyMembers)
    const reverseLinks = linkedByOthers
      .filter((other) => other._id.toString() !== userId)
      .map((other) => {
        const entry = (other.familyMembers || []).find(
          (fm: any) => fm.memberId?.toString() === userId
        );
        return {
          member: {
            _id: other._id,
            name: other.name,
            nickname: other.nickname,
            accountNumber: other.accountNumber,
            email: other.email,
            phoneNumber: other.phoneNumber,
            profileImage: other.profileImage,
            isMinor: other.isMinor,
            isActive: other.isActive,
            allowFamilySwitch: other.allowFamilySwitch,
          },
          theirLabelForThisMember: entry?.relationship || "Family",
        };
      });

    // Aggregate Member KPIs
    let totalSavingsApproved = 0;
    let totalFinesPaid = 0;
    let pendingDepositsCount = 0;
    let approvedDepositsCount = 0;

    for (const d of deposits) {
      if (d.status === "APPROVED") {
        approvedDepositsCount++;
        totalSavingsApproved += Number(d.amount) || 0;
        totalFinesPaid += Number(d.fineApplied) || 0;
      } else if (d.status === "PENDING") {
        pendingDepositsCount++;
      }
    }

    let activeLoanCount = 0;
    let activeLoanOutstanding = 0;
    let totalBorrowedLifetime = 0;
    let totalLoanInterestAndFeesPaid = 0;

    for (const l of enrichedLoans) {
      if (l.status === "ACTIVE" || l.status === "OVERDUE") {
        activeLoanCount++;
        activeLoanOutstanding += l.stats.outstandingAmount;
      }
      if (l.status !== "PENDING" && l.status !== "REJECTED") {
        totalBorrowedLifetime += Number(l.principalAmount) || 0;
      }
      totalLoanInterestAndFeesPaid +=
        (l.stats.interestPaid || 0) +
        (l.stats.penaltyPaid || 0) +
        (l.stats.serviceChargePaid || 0) +
        (l.stats.renewalPaid || 0);
    }

    // Unified chronological activity timeline
    const timeline: Array<{
      id: string;
      category: "DEPOSIT" | "LOAN" | "ADVANCE";
      title: string;
      subtitle: string;
      date: string;
      amount: number;
      status: string;
      depositId?: string;
      hasProof?: boolean;
      loanId?: string;
    }> = [];

    for (const d of deposits) {
      timeline.push({
        id: `dep-${d._id.toString()}`,
        category: "DEPOSIT",
        title: `${d.depositType || "MONTHLY"} Deposit${d.month ? ` — ${d.month}` : ""}`,
        subtitle:
          [
            d.fineApplied ? `Fine Rs. ${d.fineApplied}` : "",
            d.advancedPayment ? `Adv +Rs. ${d.advancedPayment}` : "",
            d.creditUsed ? `Credit -Rs. ${d.creditUsed}` : "",
            d.remarks || "",
          ]
            .filter(Boolean)
            .join(" • ") || "Member contribution",
        date: (d.depositDate || d.createdAt || new Date()).toISOString(),
        amount:
          (Number(d.amount) || 0) +
          (Number(d.fineApplied) || 0) +
          (Number(d.advancedPayment) || 0),
        status: d.status,
        depositId: d._id.toString(),
        hasProof: Boolean(d.hasProof),
      });
    }

    for (const l of enrichedLoans) {
      timeline.push({
        id: `loan-${l._id.toString()}`,
        category: "LOAN",
        title: `Loan Application — ${l.reason || "Member Loan"}`,
        subtitle: `Principal Rs. ${l.principalAmount} • Rate ${l.interestRate}%`,
        date: (l.activatedAt || l.createdAt || new Date()).toISOString(),
        amount: Number(l.principalAmount) || 0,
        status: l.stats.isOverdue ? "OVERDUE" : l.status,
        loanId: l._id.toString(),
      });

      for (const p of l.payments || []) {
        timeline.push({
          id: `pay-${l._id.toString()}-${p._id?.toString() || Math.random()}`,
          category: "LOAN",
          title: `Loan Payment (${p.type})`,
          subtitle: p.remarks || `Loan #${l._id.toString().slice(-6).toUpperCase()}`,
          date: (p.date || new Date()).toISOString(),
          amount: Number(p.amount) || 0,
          status: p.verified ? "APPROVED" : "PENDING",
          loanId: l._id.toString(),
        });
      }
    }

    for (const adj of advanceAdjustments) {
      const adminName = (adj.adminId as unknown as { name?: string })?.name || "Admin";
      timeline.push({
        id: `adj-${adj._id.toString()}`,
        category: "ADVANCE",
        title: `Advance Wallet Adjusted (${adj.delta >= 0 ? "+" : ""}${adj.delta})`,
        subtitle: `${adj.reason} (by ${adminName}) — Non-Ledger`,
        date: (adj.createdAt || new Date()).toISOString(),
        amount: Math.abs(Number(adj.delta) || 0),
        status: "APPROVED",
      });
    }

    timeline.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    return NextResponse.json({
      success: true,
      data: JSON.parse(
        JSON.stringify({
          member,
          organization: org,
          relations: {
            guardian: member.guardianId || null,
            familyMembers: (member.familyMembers || []).filter((f: any) => Boolean(f.memberId)),
            guardedMinors,
            reverseLinks,
          },
          kpis: {
            totalSavingsApproved,
            totalFinesPaid,
            approvedDepositsCount,
            pendingDepositsCount,
            advanceBalance: member.advanceBalance || 0,
            activeLoanCount,
            activeLoanOutstanding,
            totalBorrowedLifetime,
            totalLoanInterestAndFeesPaid,
          },
          deposits,
          loans: enrichedLoans,
          advanceAdjustments,
          timeline: timeline.slice(0, 120),
        })
      ),
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

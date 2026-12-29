import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import Loan from "@/lib/models/Loan";
import Organization from "@/lib/models/Organization";
import AdminAudit from "@/lib/models/AdminAudit";
import { requireMemberAccess, requireSession, apiErrorResponse } from "@/lib/auth/guards";
import { calculateLoanStats } from "@/lib/domain/loan-math";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireSession();
    const { searchParams } = new URL(req.url);
    const loanId = searchParams.get("loanId");

    if (!loanId || !mongoose.Types.ObjectId.isValid(loanId)) {
      return NextResponse.json(
        { success: false, error: "Valid loanId parameter is required." },
        { status: 400 }
      );
    }

    await connectDB();

    const loan = await Loan.findById(loanId)
      .populate("userId", "name email accountNumber phoneNumber profileImage advanceBalance")
      .populate("approvedByIds", "name committeeRole email")
      .populate("verifiedById", "name email")
      .populate("renewalHistory.adminId", "name email")
      .lean();

    if (!loan) {
      return NextResponse.json({ success: false, error: "Loan not found." }, { status: 404 });
    }

    const loanOrgId = loan.organizationId?.toString();
    const loanUserId =
      (loan.userId as unknown as { _id?: { toString(): string } })?._id?.toString() ||
      loan.userId?.toString() ||
      "";

    const isSameOrgAdmin =
      actor.role === "DEVELOPER" ||
      ((actor.role === "ADMIN" || actor.isSecondaryAdmin) &&
        actor.organizationId === loanOrgId);

    if (!isSameOrgAdmin) {
      await requireMemberAccess(loanUserId, { allowFamilySwitch: true, verifyActive: false });
    }

    const [org, audits] = await Promise.all([
      loanOrgId
        ? Organization.findById(loanOrgId)
            .select("name config rateHistory bankDetails.bankName")
            .lean()
        : null,
      isSameOrgAdmin
        ? AdminAudit.find({
            organizationId: loanOrgId,
            $or: [{ "previousValues.loanId": loanId }, { "newValues.loanId": loanId }],
          })
            .populate("adminId", "name email")
            .sort({ createdAt: -1 })
            .limit(20)
            .lean()
        : Promise.resolve([]),
    ]);

    const rateHistory = org?.rateHistory || [];
    const defaultRenewalPeriod = org?.config?.renewalPeriod || 180;
    const stats = calculateLoanStats(loan as any, undefined, {
      defaultRenewalPeriod,
      rateHistory: rateHistory as any,
    });

    return NextResponse.json({
      success: true,
      data: JSON.parse(
        JSON.stringify({
          loan,
          stats,
          organization: org,
          audits,
        })
      ),
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

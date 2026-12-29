"use server";

import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/db";
import { withTransaction } from "@/lib/db/transactions";
import User from "@/lib/models/User";
import FamilyLinkRequest from "@/lib/models/FamilyLinkRequest";
import Notification from "@/lib/models/Notification";
import { requireSession, actionErrorResponse } from "@/lib/auth/guards";
import { escapeRegex } from "@/lib/domain/nepali-date";
import { sendEmailToMember } from "@/lib/email/email-service";
import { getPortalBaseUrl, renderDynamicEmail } from "@/lib/email/templates";

const INVERSE_REL_MAP: Record<string, string> = {
  Spouse: "Spouse",
  Father: "Child",
  Mother: "Child",
  Son: "Parent",
  Daughter: "Parent",
  Brother: "Sibling",
  Sister: "Sibling",
  Guardian: "Dependent",
  Dependent: "Guardian",
  Relative: "Relative",
};

const SAFE_USER_FIELDS = "name nickname accountNumber profileImage email phoneNumber isMinor";

/**
 * Initiates a mutual-approval Family Account Link Request by Account Number (or User ID).
 * Neither account gains access until the target member explicitly approves!
 */
export async function sendFamilyLinkRequest(params: {
  targetAccountNumber: string;
  relationship: string;
  inverseRelationship?: string;
}) {
  try {
    const actor = await requireSession({ verifyActive: true });
    if (!actor.organizationId) {
      return { success: false, error: "Organization membership required." };
    }

    const cleanAcc = String(params.targetAccountNumber || "").trim();
    const cleanRel = String(params.relationship || "").trim().slice(0, 60);
    if (!cleanAcc || !cleanRel) {
      return { success: false, error: "Family member account number and relationship are required." };
    }

    await connectDB();
    const orgIdObj = new mongoose.Types.ObjectId(actor.organizationId);
    const requesterObjId = new mongoose.Types.ObjectId(actor.id);

    const [requester, target] = await Promise.all([
      User.findById(requesterObjId).select("name accountNumber familyMembers isMinor").lean(),
      User.findOne({
        organizationId: orgIdObj,
        isActive: true,
        accountNumber: new RegExp(`^${escapeRegex(cleanAcc)}$`, "i"),
      })
        .select("_id name accountNumber familyMembers")
        .lean(),
    ]);

    if (!requester) return { success: false, error: "Your account was not found." };
    if (requester.isMinor) {
      return { success: false, error: "Minor accounts cannot initiate family link requests." };
    }
    if (!target) {
      return {
        success: false,
        error: `No active member found in your organization with Account # "${cleanAcc}".`,
      };
    }
    if (target._id.toString() === actor.id) {
      return { success: false, error: "You cannot send a family link request to yourself." };
    }

    const alreadyLinked = (requester.familyMembers || []).some(
      (f) => f.memberId.toString() === target._id.toString()
    );
    if (alreadyLinked) {
      return { success: false, error: `${target.name} is already linked to your account.` };
    }

    const existingPending = await FamilyLinkRequest.findOne({
      organizationId: orgIdObj,
      status: "PENDING",
      $or: [
        { requesterId: requesterObjId, targetId: target._id },
        { requesterId: target._id, targetId: requesterObjId },
      ],
    })
      .select("_id")
      .lean();

    if (existingPending) {
      return {
        success: false,
        error: `A pending family link request already exists between you and ${target.name}.`,
      };
    }

    const inverseRel =
      String(params.inverseRelationship || "").trim().slice(0, 60) ||
      INVERSE_REL_MAP[cleanRel] ||
      "Family";

    const reqDoc = await FamilyLinkRequest.create({
      organizationId: orgIdObj,
      requesterId: requesterObjId,
      targetId: target._id,
      relationship: cleanRel,
      inverseRelationship: inverseRel,
      status: "PENDING",
    });

    await Notification.create({
      organizationId: orgIdObj,
      senderId: requesterObjId,
      recipientId: target._id,
      relatedId: reqDoc._id,
      category: "FAMILY",
      actionUrl: "/dashboard?tab=settings",
      title: "Family Account Link Request",
      message: `${requester.name} (#${requester.accountNumber}) wants to link as your "${inverseRel}" so you can switch and bundle family deposits. Open Settings or your Home banner to Approve or Decline.`,
      type: "INFO",
      isRead: false,
    });

    // Non-blocking SMTP alert to target member (strictly private, no CC!)
    sendEmailToMember({
      organizationId: actor.organizationId,
      userId: target._id.toString(),
      category: "FAMILY",
      settingGate: "familyLinkEmails",
      allowFamilyCc: false,
      build: ({ ctx, recipientName }) => {
        const rendered = renderDynamicEmail({
          orgName: ctx.orgName,
          templateConfig: ctx.templateConfig,
          recipientName,
          badgeText: "Family Link Request",
          badgeTone: "indigo",
          headline: `${requester.name} Wants to Link Family Accounts`,
          introText: `${requester.name} (#${requester.accountNumber}) sent you a request to link as your "${inverseRel}". Once approved, you can switch profiles, bundle monthly deposits, and optionally CC each other on cooperative emails.`,
          ctaLabel: "Review & Approve / Decline",
          ctaUrl: `${getPortalBaseUrl()}/dashboard?tab=settings`,
        });
        return {
          subject: `Family Link Request from ${requester.name} — ${ctx.orgName}`,
          ...rendered,
        };
      },
    }).catch(() => {});

    revalidatePath("/dashboard");
    return { success: true, data: JSON.parse(JSON.stringify(reqDoc)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * Target member approves or declines a Family Account Link Request.
 * Approval atomically links BOTH accounts and enables mutual `allowFamilySwitch`!
 */
export async function respondFamilyLinkRequest(params: {
  requestId: string;
  decision: "APPROVE" | "REJECT";
}) {
  try {
    const actor = await requireSession({ verifyActive: true });
    await connectDB();

    const reqDoc = await FamilyLinkRequest.findById(params.requestId).lean();
    if (!reqDoc) return { success: false, error: "Family link request not found." };
    if (reqDoc.status !== "PENDING") {
      return { success: false, error: `This request was already ${reqDoc.status.toLowerCase()}.` };
    }

    const isTarget = reqDoc.targetId.toString() === actor.id;
    const isSameOrgAdmin =
      (actor.role === "ADMIN" || actor.isSecondaryAdmin) &&
      actor.organizationId === reqDoc.organizationId.toString();

    if (!isTarget && !isSameOrgAdmin) {
      return { success: false, error: "Forbidden: Only the invited account can approve or decline." };
    }

    await withTransaction(async (session) => {
      const liveReq = await FamilyLinkRequest.findById(params.requestId).session(session || null);
      if (!liveReq || liveReq.status !== "PENDING") {
        throw new Error("Request is no longer pending.");
      }

      const [requesterUser, targetUser] = await Promise.all([
        User.findById(liveReq.requesterId).session(session || null),
        User.findById(liveReq.targetId).session(session || null),
      ]);
      if (!requesterUser || !targetUser) {
        throw new Error("One of the member accounts no longer exists.");
      }

      liveReq.status = params.decision === "APPROVE" ? "APPROVED" : "REJECTED";
      liveReq.respondedAt = new Date();
      await liveReq.save({ session });

      if (params.decision === "APPROVE") {
        // Bidirectional link on BOTH accounts + mutual allowFamilySwitch = true!
        const hasTargetOnReq = (requesterUser.familyMembers || []).some(
          (f) => f.memberId.toString() === targetUser._id.toString()
        );
        if (!hasTargetOnReq) {
          requesterUser.familyMembers.push({
            memberId: targetUser._id,
            relationship: liveReq.relationship,
            ccEmails: true,
          });
        }
        requesterUser.allowFamilySwitch = true;
        await requesterUser.save({ session });

        const hasReqOnTarget = (targetUser.familyMembers || []).some(
          (f) => f.memberId.toString() === requesterUser._id.toString()
        );
        if (!hasReqOnTarget) {
          targetUser.familyMembers.push({
            memberId: requesterUser._id,
            relationship: liveReq.inverseRelationship,
            ccEmails: true,
          });
        }
        targetUser.allowFamilySwitch = true;
        await targetUser.save({ session });
      }

      await Notification.create(
        [
          {
            organizationId: liveReq.organizationId,
            senderId: targetUser._id,
            recipientId: requesterUser._id,
            relatedId: liveReq._id,
            category: "FAMILY",
            actionUrl: "/dashboard",
            title:
              params.decision === "APPROVE"
                ? "Family Account Linked!"
                : "Family Link Request Declined",
            message:
              params.decision === "APPROVE"
                ? `${targetUser.name} (#${targetUser.accountNumber}) approved your family link request. You can now switch accounts and bundle monthly deposits together.`
                : `${targetUser.name} declined your family link request.`,
            type: params.decision === "APPROVE" ? "SUCCESS" : "WARNING",
            isRead: false,
          },
        ],
        { session }
      );
    });

    revalidatePath("/dashboard");

    // Non-blocking SMTP confirmation to requester
    sendEmailToMember({
      organizationId: reqDoc.organizationId.toString(),
      userId: reqDoc.requesterId.toString(),
      category: "FAMILY",
      settingGate: "familyLinkEmails",
      allowFamilyCc: false,
      build: ({ ctx, recipientName }) => {
        const approved = params.decision === "APPROVE";
        const rendered = renderDynamicEmail({
          orgName: ctx.orgName,
          templateConfig: ctx.templateConfig,
          recipientName,
          badgeText: approved ? "Family Linked" : "Link Declined",
          badgeTone: approved ? "emerald" : "amber",
          headline: approved
            ? "Your Family Account Link Was Approved!"
            : "Family Account Link Request Declined",
          introText: approved
            ? "Your family link is now active. You can switch profiles, bundle monthly deposits, and manage Family Email CC preferences anytime in Settings."
            : "Your family account link request was declined.",
          ctaLabel: "Manage Family Settings",
          ctaUrl: `${getPortalBaseUrl()}/dashboard?tab=settings`,
        });
        return {
          subject: approved
            ? `Family Link Approved — ${ctx.orgName}`
            : `Family Link Request Declined — ${ctx.orgName}`,
          ...rendered,
        };
      },
    }).catch(() => {});

    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function cancelFamilyLinkRequest(requestId: string) {
  try {
    const actor = await requireSession({ verifyActive: true });
    await connectDB();

    const updated = await FamilyLinkRequest.findOneAndUpdate(
      { _id: requestId, requesterId: actor.id, status: "PENDING" },
      { $set: { status: "CANCELLED", respondedAt: new Date() } },
      { new: true }
    );
    if (!updated) {
      return { success: false, error: "Pending request not found." };
    }
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getMyFamilyLinkRequests() {
  try {
    const actor = await requireSession();
    await connectDB();

    const uid = new mongoose.Types.ObjectId(actor.id);
    const [incoming, outgoing] = await Promise.all([
      FamilyLinkRequest.find({ targetId: uid, status: "PENDING" })
        .populate("requesterId", SAFE_USER_FIELDS)
        .sort({ createdAt: -1 })
        .lean(),
      FamilyLinkRequest.find({ requesterId: uid, status: "PENDING" })
        .populate("targetId", SAFE_USER_FIELDS)
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    return {
      success: true,
      data: JSON.parse(JSON.stringify({ incoming, outgoing })),
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * Toggle email CC on/off for a specific linked family member on the logged-in user's account.
 */
export async function updateFamilyLinkEmailCc(params: {
  targetMemberId: string;
  ccEmails: boolean;
}) {
  try {
    const actor = await requireSession({ verifyActive: true });
    if (actor.isMinor) {
      return { success: false, error: "Minor accounts follow their Parent/Guardian email settings." };
    }
    await connectDB();

    const res = await User.updateOne(
      {
        _id: new mongoose.Types.ObjectId(actor.id),
        "familyMembers.memberId": new mongoose.Types.ObjectId(params.targetMemberId),
      },
      { $set: { "familyMembers.$.ccEmails": Boolean(params.ccEmails) } }
    );

    if (res.matchedCount === 0) {
      return { success: false, error: "Linked family member not found on your account." };
    }

    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

/**
 * Master toggle to enable or disable Family-Linked CC emails across the account.
 */
export async function updateMasterFamilyEmailCc(allowFamilyEmailCc: boolean) {
  try {
    const actor = await requireSession({ verifyActive: true });
    await connectDB();
    await User.findByIdAndUpdate(actor.id, {
      $set: { allowFamilyEmailCc: Boolean(allowFamilyEmailCc) },
    });
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

"use server";

import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/db";
import Notification from "@/lib/models/Notification";
import User from "@/lib/models/User";
import { requireOrgAdmin, requireSession, actionErrorResponse } from "@/lib/auth/guards";
import {
  dispatchOrgReminders,
  ensureMemberAutoReminders,
  publishMonthlyReportBroadcast,
  setPublishedAuditCutoff,
} from "@/lib/services/notification-service";
import { sendBatchOrgEmails } from "@/lib/email/email-service";
import { buildOccasionEmail } from "@/lib/email/templates";

export async function sendNotification(data: {
  senderId?: string;
  recipientIds?: string[];
  targetRole?: "ADMIN" | "USER" | "ALL";
  title: string;
  message: string;
  type?: "INFO" | "WARNING" | "SUCCESS";
  organizationId?: string;
  sendEmail?: boolean;
  isFestive?: boolean;
}) {
  try {
    const actor = await requireSession({ verifyActive: true });
    await connectDB();

    const title = String(data.title || "").trim().slice(0, 140);
    const message = String(data.message || "").trim().slice(0, 2000);
    if (!title || !message) {
      return { success: false, error: "Title and message are required." };
    }

    const type =
      data.type === "WARNING" || data.type === "SUCCESS" ? data.type : "INFO";

    // Resolve organization scope strictly from session unless DEVELOPER
    const orgIdStr =
      actor.role === "DEVELOPER" ? data.organizationId : actor.organizationId;
    const orgIdObj = orgIdStr ? new mongoose.Types.ObjectId(orgIdStr) : undefined;

    // Regular members can only send support/dispute alerts to their own org ADMINs
    if (actor.role === "USER" && !actor.isSecondaryAdmin) {
      if (!orgIdObj) {
        return { success: false, error: "No organization assigned." };
      }
      await Notification.create({
        organizationId: orgIdObj,
        senderId: new mongoose.Types.ObjectId(actor.id),
        targetRole: "ADMIN",
        title,
        message,
        type: "WARNING",
        isRead: false,
        readBy: [],
      });
      return { success: true };
    }

    if (data.recipientIds && data.recipientIds.length > 0) {
      // Enforce org isolation for ADMIN / Secondary Admin
      const validRecipients = await User.find({
        _id: { $in: data.recipientIds },
        ...(actor.role !== "DEVELOPER" && orgIdObj
          ? {
              $or: [{ organizationId: orgIdObj }, { role: "DEVELOPER" }],
            }
          : {}),
      })
        .select("_id organizationId")
        .lean();

      if (validRecipients.length === 0) {
        return { success: false, error: "No valid recipients found." };
      }

      const docs = validRecipients.map((u) => ({
        organizationId: u.organizationId || orgIdObj,
        senderId: new mongoose.Types.ObjectId(actor.id),
        recipientId: u._id,
        // CRITICAL: Never set targetRole on directed notifications!
        title,
        message,
        type,
        isRead: false,
        readBy: [],
      }));

      await Notification.insertMany(docs);
    } else {
      const targetRole =
        data.targetRole === "ADMIN" || data.targetRole === "USER" || data.targetRole === "ALL"
          ? data.targetRole
          : "USER";

      if (actor.role !== "DEVELOPER" && !orgIdObj) {
        return { success: false, error: "Organization scope required for broadcasts." };
      }

      await Notification.create({
        organizationId: orgIdObj,
        senderId: new mongoose.Types.ObjectId(actor.id),
        targetRole,
        title,
        message,
        type,
        isRead: false,
        readBy: [],
      });
    }

    revalidatePath("/dashboard");

    let emailSummary: { sentCount: number; failedCount: number; skippedCount: number } | undefined;
    if (data.sendEmail && orgIdStr) {
      emailSummary = await sendBatchOrgEmails({
        organizationId: orgIdStr,
        userIds: data.recipientIds && data.recipientIds.length > 0 ? data.recipientIds : undefined,
        targetRole:
          data.recipientIds && data.recipientIds.length > 0
            ? undefined
            : data.targetRole === "ADMIN" || data.targetRole === "USER" || data.targetRole === "ALL"
              ? data.targetRole
              : "USER",
        category: data.isFestive ? "OCCASION" : "SYSTEM",
        buildForUser: ({ ctx, user }) =>
          buildOccasionEmail({
            orgName: ctx.orgName,
            templateConfig: ctx.templateConfig,
            recipientName: user.name,
            title,
            message,
            isFestive: Boolean(data.isFestive),
          }),
      });
    }

    return { success: true, emailSummary };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function sendAutomatedOrgReminders(organizationId?: string) {
  try {
    const { user, organizationId: scopedOrgId } = await requireOrgAdmin(organizationId, {
      allowSecondary: true,
      allowDeveloper: true,
    });
    const res = await dispatchOrgReminders(scopedOrgId, user.id);
    if (!res.success) return res;
    revalidatePath("/dashboard/notifications");
    return res;
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function publishMonthlyReportNotice(monthStr: string, organizationId?: string) {
  try {
    const { user, organizationId: scopedOrgId } = await requireOrgAdmin(organizationId, {
      allowSecondary: true,
      allowDeveloper: true,
    });
    const res = await publishMonthlyReportBroadcast(scopedOrgId, monthStr, user.id);
    if (!res.success) return res;
    revalidatePath("/dashboard/reports");
    revalidatePath("/dashboard");
    return res;
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function updatePublishedAuditCutoff(
  monthStr: string | null,
  organizationId?: string
) {
  try {
    const { user, organizationId: scopedOrgId } = await requireOrgAdmin(organizationId, {
      allowSecondary: false,
      allowDeveloper: true,
    });
    const res = await setPublishedAuditCutoff(scopedOrgId, monthStr, user.id);
    if (!res.success) return res;
    revalidatePath("/dashboard/reports");
    revalidatePath("/dashboard");
    return res;
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function getNotifications(limit = 30) {
  try {
    const actor = await requireSession();
    await connectDB();

    // Idempotently ensure private monthly-due & loan-due reminders for regular members
    if (actor.role === "USER") {
      await ensureMemberAutoReminders(actor.id);
    }

    const userIdObj = new mongoose.Types.ObjectId(actor.id);
    const orgIdObj = actor.organizationId
      ? new mongoose.Types.ObjectId(actor.organizationId)
      : null;

    const orFilters: Record<string, unknown>[] = [{ recipientId: userIdObj }];

    if (orgIdObj) {
      const roleTargets =
        actor.role === "ADMIN" || actor.isSecondaryAdmin
          ? ["ADMIN", "ALL"]
          : ["USER", "ALL"];
      orFilters.push({
        organizationId: orgIdObj,
        recipientId: { $exists: false },
        targetRole: { $in: roleTargets },
      });
    } else if (actor.role === "DEVELOPER") {
      orFilters.push({
        organizationId: { $exists: false },
        recipientId: { $exists: false },
        targetRole: "ALL",
      });
    }

    const notifications = await Notification.find({
      $or: orFilters,
      deletedBy: { $ne: userIdObj },
    })
      .sort({ createdAt: -1 })
      .limit(Math.min(100, Math.max(1, limit)))
      .lean();

    const mapped = notifications.map((n) => {
      const isBroadcast = !n.recipientId;
      const readByIds = (n.readBy || []).map((id) => id.toString());
      const read = isBroadcast ? readByIds.includes(actor.id) : Boolean(n.isRead);
      return {
        ...n,
        _id: n._id.toString(),
        isRead: read,
        isBroadcast,
        category: n.category || (isBroadcast ? "ANNOUNCEMENT" : "SYSTEM"),
      };
    });

    const unreadCount = mapped.filter((n) => !n.isRead).length;

    return {
      success: true,
      data: JSON.parse(JSON.stringify(mapped)),
      unreadCount,
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function markAsRead(notificationId: string) {
  try {
    const actor = await requireSession();
    await connectDB();

    const userIdObj = new mongoose.Types.ObjectId(actor.id);
    const notif = await Notification.findById(notificationId);
    if (!notif) return { success: false, error: "Notification not found" };

    if (notif.recipientId) {
      if (notif.recipientId.toString() !== actor.id) {
        return { success: false, error: "Forbidden" };
      }
      notif.isRead = true;
      await notif.save();
    } else {
      // Broadcast notification: per-user read tracking
      await Notification.findByIdAndUpdate(notificationId, {
        $addToSet: { readBy: userIdObj },
      });
    }

    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function markAllNotificationsAsRead() {
  try {
    const actor = await requireSession();
    await connectDB();

    const userIdObj = new mongoose.Types.ObjectId(actor.id);
    const orgIdObj = actor.organizationId
      ? new mongoose.Types.ObjectId(actor.organizationId)
      : null;

    await Notification.updateMany(
      { recipientId: userIdObj, isRead: false },
      { $set: { isRead: true } }
    );

    if (orgIdObj) {
      const roleTargets =
        actor.role === "ADMIN" || actor.isSecondaryAdmin
          ? ["ADMIN", "ALL"]
          : ["USER", "ALL"];
      await Notification.updateMany(
        {
          organizationId: orgIdObj,
          recipientId: { $exists: false },
          targetRole: { $in: roleTargets },
        },
        { $addToSet: { readBy: userIdObj } }
      );
    }

    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function deleteNotification(id: string) {
  try {
    const actor = await requireSession();
    await connectDB();

    const userIdObj = new mongoose.Types.ObjectId(actor.id);
    const notif = await Notification.findById(id);
    if (!notif) return { success: false, error: "Notification not found" };

    if (notif.recipientId) {
      if (notif.recipientId.toString() !== actor.id && actor.role !== "DEVELOPER") {
        return { success: false, error: "Forbidden" };
      }
      await Notification.findByIdAndDelete(id);
    } else {
      // Per-user dismiss on broadcast so other recipients keep seeing it
      await Notification.findByIdAndUpdate(id, {
        $addToSet: { deletedBy: userIdObj },
      });
    }

    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

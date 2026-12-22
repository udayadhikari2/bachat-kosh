"use server";

import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/db";
import { withTransaction } from "@/lib/db/transactions";
import Aggregation from "@/lib/models/Aggregation";
import AdminAudit from "@/lib/models/AdminAudit";
import User from "@/lib/models/User";
import Deposit from "@/lib/models/Deposit";
import Notification from "@/lib/models/Notification";
import {
  requireMemberAccess,
  requireOrgAdmin,
  actionErrorResponse,
} from "@/lib/auth/guards";
import {
  escapeRegex,
  getCurrentNepaliDate,
  getNepaliMonthEndAd,
  parseNepaliMonth,
} from "@/lib/domain/nepali-date";
import { reconcileFromMonth } from "@/lib/services/ledger-service";

export async function getAggregations(params: {
  organizationId: string;
  page?: number;
  limit?: number;
  search?: string;
  month?: string;
}) {
  try {
    const { organizationId } = await requireOrgAdmin(params.organizationId, {
      allowSecondary: true,
      allowDeveloper: true,
      verifyActive: false,
    });
    await connectDB();

    const page = Math.max(1, params.page || 1);
    const limit = Math.min(200, Math.max(1, params.limit || 15));
    const query: Record<string, unknown> = {
      organizationId: new mongoose.Types.ObjectId(organizationId),
    };

    if (params.month && params.month !== "all") {
      const parsed = parseNepaliMonth(params.month);
      query.month = parsed.valid
        ? new RegExp(`^${escapeRegex(parsed.normalized)}$`, "i")
        : params.month;
    }

    if (params.search && params.search.trim()) {
      query.remarks = { $regex: escapeRegex(params.search.trim()), $options: "i" };
    }

    const [data, total] = await Promise.all([
      Aggregation.find(query)
        .populate("memberId", "name accountNumber advanceBalance profileImage")
        .sort({ date: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Aggregation.countDocuments(query),
    ]);

    return {
      success: true,
      data: JSON.parse(JSON.stringify(data)),
      pagination: {
        total,
        pages: Math.ceil(total / limit),
        currentPage: page,
      },
    };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function createAggregation(data: {
  organizationId?: string;
  type: "NAV" | "MISCELLANEOUS" | "ADVANCE";
  memberId?: string;
  amount: number;
  month: string;
  date?: Date | string;
  remarks?: string;
}) {
  try {
    const { user, organizationId } = await requireOrgAdmin(data.organizationId, {
      allowSecondary: true,
      allowDeveloper: false,
    });

    const amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { success: false, error: "Amount must be greater than zero." };
    }

    const parsed = parseNepaliMonth(data.month);
    if (!parsed.valid) {
      return { success: false, error: "Invalid Nepali month." };
    }

    const currentNepali = getCurrentNepaliDate();
    let finalDate = data.date ? new Date(data.date) : new Date();
    const isPastMonth =
      parsed.year < currentNepali.year ||
      (parsed.year === currentNepali.year && parsed.month < currentNepali.month);
    if (isPastMonth) {
      finalDate = getNepaliMonthEndAd(parsed.year, parsed.month);
    }

    const validType =
      data.type === "NAV" || data.type === "MISCELLANEOUS" || data.type === "ADVANCE"
        ? data.type
        : null;
    if (!validType) return { success: false, error: "Invalid aggregation type." };
    if (validType === "ADVANCE" && !data.memberId) {
      return { success: false, error: "Member is required for ADVANCE aggregation." };
    }

    const agg = await withTransaction(async (session) => {
      const [createdAgg] = await Aggregation.create(
        [
          {
            organizationId: new mongoose.Types.ObjectId(organizationId),
            adminId: new mongoose.Types.ObjectId(user.id),
            type: validType,
            memberId: data.memberId ? new mongoose.Types.ObjectId(data.memberId) : undefined,
            amount,
            month: parsed.normalized,
            date: finalDate,
            remarks: data.remarks ? String(data.remarks).trim().slice(0, 500) : undefined,
          },
        ],
        { session }
      );

      if (validType === "ADVANCE" && data.memberId) {
        const targetMember = await User.findOneAndUpdate(
          {
            _id: new mongoose.Types.ObjectId(data.memberId),
            organizationId: new mongoose.Types.ObjectId(organizationId),
          },
          { $inc: { advanceBalance: amount } },
          { session, new: true }
        );
        if (!targetMember) {
          throw new Error("Target member not found in your organization.");
        }

        await Deposit.create(
          [
            {
              userId: targetMember._id,
              organizationId: new mongoose.Types.ObjectId(organizationId),
              amount: 0,
              advancedPayment: amount,
              creditUsed: 0,
              month: parsed.normalized,
              depositType: "ADVANCE",
              depositDate: finalDate,
              status: "APPROVED",
              remarks: `[AGGREGATION CREDIT] ${data.remarks || ""}`.trim(),
              verifiedBy: new mongoose.Types.ObjectId(user.id),
              aggregationId: createdAgg._id,
            },
          ],
          { session }
        );
      }

      await AdminAudit.create(
        [
          {
            adminId: user.id,
            organizationId,
            action: "CREATE_AGGREGATION",
            newValues: createdAgg.toObject(),
            status: "SUCCESS",
          },
        ],
        { session }
      );

      return createdAgg;
    });

    await reconcileFromMonth(organizationId, parsed.normalized).catch((err) =>
      console.error("[AGG_RECONCILE_WARN]:", err)
    );

    revalidatePath("/dashboard/deposits/aggregation");
    return { success: true, data: JSON.parse(JSON.stringify(agg)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function updateAggregation(
  id: string,
  data: {
    type: "NAV" | "MISCELLANEOUS" | "ADVANCE";
    memberId?: string | { _id?: string };
    amount: number;
    month: string;
    date?: Date | string;
    remarks?: string;
  }
) {
  try {
    await connectDB();
    const existing = await Aggregation.findById(id).lean();
    if (!existing) return { success: false, error: "Aggregation record not found" };

    const { user, organizationId } = await requireOrgAdmin(existing.organizationId.toString(), {
      allowSecondary: true,
      allowDeveloper: false,
    });

    const amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { success: false, error: "Amount must be greater than zero." };
    }

    const parsed = parseNepaliMonth(data.month);
    if (!parsed.valid) return { success: false, error: "Invalid Nepali month." };

    const resolvedMemberId =
      typeof data.memberId === "string"
        ? data.memberId
        : data.memberId && typeof data.memberId === "object"
          ? data.memberId._id
          : undefined;

    const currentNepali = getCurrentNepaliDate();
    let finalDate = data.date ? new Date(data.date) : existing.date || new Date();
    const isPastMonth =
      parsed.year < currentNepali.year ||
      (parsed.year === currentNepali.year && parsed.month < currentNepali.month);
    if (isPastMonth) {
      finalDate = getNepaliMonthEndAd(parsed.year, parsed.month);
    }

    const updated = await withTransaction(async (session) => {
      const oldVal = await Aggregation.findById(id).session(session || null);
      if (!oldVal) throw new Error("Aggregation record not found");
      const oldSnapshot = oldVal.toObject();

      const oldIsAdvance = oldVal.type === "ADVANCE" && Boolean(oldVal.memberId);
      const newIsAdvance = data.type === "ADVANCE" && Boolean(resolvedMemberId);

      oldVal.type = data.type;
      oldVal.memberId = resolvedMemberId ? new mongoose.Types.ObjectId(resolvedMemberId) : undefined;
      oldVal.amount = amount;
      oldVal.month = parsed.normalized;
      oldVal.date = finalDate;
      oldVal.remarks = data.remarks ? String(data.remarks).trim().slice(0, 500) : undefined;
      await oldVal.save({ session });

      if (!oldIsAdvance && newIsAdvance && resolvedMemberId) {
        await User.findOneAndUpdate(
          { _id: resolvedMemberId, organizationId },
          { $inc: { advanceBalance: amount } },
          { session }
        );
        await Deposit.create(
          [
            {
              userId: new mongoose.Types.ObjectId(resolvedMemberId),
              organizationId: oldVal.organizationId,
              amount: 0,
              advancedPayment: amount,
              creditUsed: 0,
              month: parsed.normalized,
              depositType: "ADVANCE",
              depositDate: finalDate,
              status: "APPROVED",
              remarks: `[AGGREGATION CREDIT] ${oldVal.remarks || ""}`.trim(),
              verifiedBy: new mongoose.Types.ObjectId(user.id),
              aggregationId: oldVal._id,
            },
          ],
          { session }
        );
      } else if (oldIsAdvance && !newIsAdvance && oldSnapshot.memberId) {
        await User.findByIdAndUpdate(
          oldSnapshot.memberId,
          { $inc: { advanceBalance: -oldSnapshot.amount } },
          { session }
        );
        await Deposit.findOneAndDelete({ aggregationId: oldVal._id }, { session });
      } else if (oldIsAdvance && newIsAdvance && oldSnapshot.memberId && resolvedMemberId) {
        if (oldSnapshot.memberId.toString() !== resolvedMemberId) {
          await User.findByIdAndUpdate(
            oldSnapshot.memberId,
            { $inc: { advanceBalance: -oldSnapshot.amount } },
            { session }
          );
          await User.findOneAndUpdate(
            { _id: resolvedMemberId, organizationId },
            { $inc: { advanceBalance: amount } },
            { session }
          );
        } else {
          const diff = amount - oldSnapshot.amount;
          if (diff !== 0) {
            await User.findByIdAndUpdate(
              resolvedMemberId,
              { $inc: { advanceBalance: diff } },
              { session }
            );
          }
        }

        await Deposit.findOneAndUpdate(
          { aggregationId: oldVal._id },
          {
            $set: {
              userId: new mongoose.Types.ObjectId(resolvedMemberId),
              amount: 0,
              advancedPayment: amount,
              month: parsed.normalized,
              depositType: "ADVANCE",
              depositDate: finalDate,
              status: "APPROVED",
              remarks: `[AGGREGATION CREDIT] ${oldVal.remarks || ""}`.trim(),
              verifiedBy: new mongoose.Types.ObjectId(user.id),
            },
          },
          { session, upsert: true }
        );
      }

      await AdminAudit.create(
        [
          {
            adminId: user.id,
            organizationId,
            action: "UPDATE_AGGREGATION",
            previousValues: oldSnapshot,
            newValues: oldVal.toObject(),
            status: "SUCCESS",
          },
        ],
        { session }
      );

      return oldVal;
    });

    const earliest =
      existing.month && existing.month !== parsed.normalized ? existing.month : parsed.normalized;
    await reconcileFromMonth(organizationId, earliest).catch((err) =>
      console.error("[AGG_UPDATE_RECONCILE_WARN]:", err)
    );

    revalidatePath("/dashboard/deposits/aggregation");
    return { success: true, data: JSON.parse(JSON.stringify(updated)) };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function deleteAggregation(id: string) {
  try {
    await connectDB();
    const existing = await Aggregation.findById(id).lean();
    if (!existing) return { success: false, error: "Aggregation record not found" };

    // Primary ADMIN only for deletion
    const { user, organizationId } = await requireOrgAdmin(existing.organizationId.toString(), {
      allowSecondary: false,
      allowDeveloper: false,
    });

    await withTransaction(async (session) => {
      const oldVal = await Aggregation.findByIdAndDelete(id, { session });
      if (!oldVal) throw new Error("Aggregation record not found");

      if (oldVal.type === "ADVANCE" && oldVal.memberId) {
        await User.findByIdAndUpdate(
          oldVal.memberId,
          { $inc: { advanceBalance: -oldVal.amount } },
          { session }
        );
        await Deposit.findOneAndDelete({ aggregationId: oldVal._id }, { session });
      }

      await AdminAudit.create(
        [
          {
            adminId: user.id,
            organizationId,
            action: "DELETE_AGGREGATION",
            previousValues: oldVal.toObject(),
            status: "SUCCESS",
          },
        ],
        { session }
      );
    });

    await reconcileFromMonth(organizationId, existing.month).catch((err) =>
      console.error("[AGG_DELETE_RECONCILE_WARN]:", err)
    );

    revalidatePath("/dashboard/deposits/aggregation");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function transferAggregationCredit(params: {
  aggregationId: string;
  targetMemberId: string;
  adminId?: string;
  amount: number;
}) {
  try {
    await connectDB();
    const aggCheck = await Aggregation.findById(params.aggregationId).lean();
    if (!aggCheck) return { success: false, error: "Aggregation record not found" };

    const { user: actor, organizationId } = await requireOrgAdmin(
      aggCheck.organizationId.toString(),
      { allowSecondary: true, allowDeveloper: false }
    );

    const enteredAmount = Number(params.amount);
    if (!Number.isFinite(enteredAmount) || enteredAmount <= 0) {
      return { success: false, error: "Transfer amount must be greater than zero." };
    }

    await withTransaction(async (session) => {
      const agg = await Aggregation.findById(params.aggregationId).session(session || null);
      if (!agg || agg.type !== "ADVANCE" || !agg.memberId) {
        throw new Error("Only ADVANCE type aggregations can be transferred.");
      }
      if (enteredAmount > agg.amount) {
        throw new Error(
          `Transfer amount (Rs. ${enteredAmount}) exceeds aggregation amount (Rs. ${agg.amount}).`
        );
      }

      const sourceMemberId = agg.memberId.toString();
      if (sourceMemberId === params.targetMemberId) {
        throw new Error("Cannot transfer credit to the same member.");
      }

      // Atomic conditional debit prevents race-condition double-spend!
      const sourceMember = await User.findOneAndUpdate(
        {
          _id: new mongoose.Types.ObjectId(sourceMemberId),
          organizationId: agg.organizationId,
          advanceBalance: { $gte: enteredAmount },
        },
        { $inc: { advanceBalance: -enteredAmount } },
        { session, new: true }
      );
      if (!sourceMember) {
        throw new Error("Insufficient advance balance on source member.");
      }

      const destMember = await User.findOneAndUpdate(
        {
          _id: new mongoose.Types.ObjectId(params.targetMemberId),
          organizationId: agg.organizationId,
          isActive: true,
        },
        { $inc: { advanceBalance: enteredAmount } },
        { session, new: true }
      );
      if (!destMember) {
        throw new Error("Destination member not found or inactive in this organization.");
      }

      const isFullTransfer = Math.abs(enteredAmount - agg.amount) < 0.01;
      const oldAmount = agg.amount;

      if (isFullTransfer) {
        agg.memberId = destMember._id;
        agg.remarks = `${agg.remarks || ""} (Transferred Rs. ${enteredAmount} from ${sourceMember.name} to ${destMember.name})`.trim();
        await agg.save({ session });

        await Deposit.findOneAndUpdate(
          { aggregationId: agg._id },
          {
            $set: {
              userId: destMember._id,
              remarks: `[AGGREGATION CREDIT] Transferred Rs. ${enteredAmount} from ${sourceMember.name} to ${destMember.name}`,
            },
          },
          { session }
        );
      } else {
        agg.amount = agg.amount - enteredAmount;
        agg.remarks = `${agg.remarks || ""} (Transferred Rs. ${enteredAmount} to ${destMember.name})`.trim();
        await agg.save({ session });

        const [newAgg] = await Aggregation.create(
          [
            {
              organizationId: agg.organizationId,
              adminId: new mongoose.Types.ObjectId(actor.id),
              type: "ADVANCE",
              memberId: destMember._id,
              amount: enteredAmount,
              month: agg.month,
              date: agg.date,
              remarks: `[PARTIAL TRANSFER] Received Rs. ${enteredAmount} credit from ${sourceMember.name}`,
            },
          ],
          { session }
        );

        await Deposit.findOneAndUpdate(
          { aggregationId: agg._id },
          { $inc: { advancedPayment: -enteredAmount } },
          { session }
        );

        await Deposit.create(
          [
            {
              userId: destMember._id,
              organizationId: agg.organizationId,
              amount: 0,
              advancedPayment: enteredAmount,
              creditUsed: 0,
              month: agg.month,
              depositType: "ADVANCE",
              depositDate: agg.date,
              status: "APPROVED",
              remarks: `[AGGREGATION CREDIT] [PARTIAL TRANSFER] Received from ${sourceMember.name}`,
              verifiedBy: new mongoose.Types.ObjectId(actor.id),
              aggregationId: newAgg._id,
            },
          ],
          { session }
        );
      }

      await AdminAudit.create(
        [
          {
            adminId: actor.id,
            organizationId,
            action: "TRANSFER_CREDIT",
            previousValues: { memberId: sourceMemberId, amount: oldAmount },
            newValues: { memberId: params.targetMemberId, amount: enteredAmount },
            status: "SUCCESS",
          },
        ],
        { session }
      );
    });

    await reconcileFromMonth(organizationId, aggCheck.month).catch((err) =>
      console.error("[TRANSFER_RECONCILE_WARN]:", err)
    );

    revalidatePath("/dashboard/deposits/aggregation");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function transferMemberCreditDirect(params: {
  senderId: string;
  targetMemberId: string;
  amount: number;
  remarks?: string;
}) {
  try {
    await requireMemberAccess(params.senderId, { allowFamilySwitch: true, verifyActive: true });

    const amount = Number(params.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { success: false, error: "Amount must be greater than zero." };
    }
    if (params.senderId === params.targetMemberId) {
      return { success: false, error: "Cannot transfer credit to yourself." };
    }

    const currentNepali = getCurrentNepaliDate();
    const monthStr = `${currentNepali.monthName} ${currentNepali.year}`;
    const dateNow = new Date();

    const orgId = await withTransaction(async (session) => {
      // Atomic conditional debit eliminates double-spend race condition!
      const sender = await User.findOneAndUpdate(
        {
          _id: new mongoose.Types.ObjectId(params.senderId),
          isActive: true,
          advanceBalance: { $gte: amount },
        },
        { $inc: { advanceBalance: -amount } },
        { session, new: true }
      );
      if (!sender) {
        throw new Error("Insufficient advance balance or inactive sender account.");
      }
      if (!sender.organizationId) {
        throw new Error("Sender has no organization assigned.");
      }

      const receiver = await User.findOneAndUpdate(
        {
          _id: new mongoose.Types.ObjectId(params.targetMemberId),
          organizationId: sender.organizationId,
          isActive: true,
        },
        { $inc: { advanceBalance: amount } },
        { session, new: true }
      );
      if (!receiver) {
        throw new Error("Destination member not found or inactive in your organization.");
      }

      const [senderDeposit, receiverDeposit] = await Deposit.create(
        [
          {
            userId: sender._id,
            organizationId: sender.organizationId,
            amount: 0,
            advancedPayment: -amount,
            creditUsed: 0,
            month: monthStr,
            depositType: "ADVANCE",
            depositDate: dateNow,
            status: "APPROVED",
            remarks:
              params.remarks ||
              `Transferred Rs. ${amount} credit to ${receiver.name} (Acc: #${receiver.accountNumber})`,
          },
          {
            userId: receiver._id,
            organizationId: receiver.organizationId,
            amount: 0,
            advancedPayment: amount,
            creditUsed: 0,
            month: monthStr,
            depositType: "ADVANCE",
            depositDate: dateNow,
            status: "APPROVED",
            remarks: `Received Rs. ${amount} credit from ${sender.name} (Acc: #${sender.accountNumber})`,
          },
        ],
        { session }
      );

      // Directed notifications strictly scoped to organizationId without targetRole: "ALL"
      await Notification.create(
        [
          {
            organizationId: sender.organizationId,
            senderId: sender._id,
            recipientId: receiver._id,
            relatedId: receiverDeposit._id,
            title: "Credit Received",
            message: `You received Rs. ${amount} advance credit from ${sender.name}.`,
            type: "SUCCESS",
            isRead: false,
          },
          {
            organizationId: sender.organizationId,
            senderId: sender._id,
            recipientId: sender._id,
            relatedId: senderDeposit._id,
            title: "Credit Sent",
            message: `Transferred Rs. ${amount} advance credit to ${receiver.name}.`,
            type: "INFO",
            isRead: false,
          },
        ],
        { session }
      );

      return sender.organizationId.toString();
    });

    await reconcileFromMonth(orgId, monthStr).catch((err) =>
      console.error("[DIRECT_TRANSFER_RECONCILE_WARN]:", err)
    );

    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    return actionErrorResponse(error);
  }
}

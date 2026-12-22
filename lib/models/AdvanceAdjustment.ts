import mongoose, { Schema, Document } from "mongoose";

/**
 * Audited Non-Ledger Member Advance Balance Adjustment.
 *
 * Strictly does NOT modify BankLedger, Deposits, Loans, or Aggregations —
 * used solely to correct/reconcile an individual member's advance wallet
 * when actual bank cash is already accurate.
 */
export interface IAdvanceAdjustment extends Document {
  organizationId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  adminId: mongoose.Types.ObjectId;
  previousBalance: number;
  newBalance: number;
  delta: number;
  reason: string;
  affectsAccounts: false;
  createdAt: Date;
  updatedAt: Date;
}

const AdvanceAdjustmentSchema: Schema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    adminId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    previousBalance: { type: Number, required: true },
    newBalance: { type: Number, required: true },
    delta: { type: Number, required: true },
    reason: { type: String, required: true, trim: true },
    affectsAccounts: { type: Boolean, default: false, immutable: true },
  },
  { timestamps: true }
);

AdvanceAdjustmentSchema.index({ organizationId: 1, userId: 1, createdAt: -1 });
AdvanceAdjustmentSchema.index({ organizationId: 1, createdAt: -1 });

export default (mongoose.models.AdvanceAdjustment as mongoose.Model<IAdvanceAdjustment>) ||
  mongoose.model<IAdvanceAdjustment>("AdvanceAdjustment", AdvanceAdjustmentSchema);

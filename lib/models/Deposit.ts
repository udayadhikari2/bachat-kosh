import mongoose, { Schema, Document } from "mongoose";

export interface IDeposit extends Document {
  userId: mongoose.Types.ObjectId;
  organizationId: mongoose.Types.ObjectId;
  depositType:
    | "MONTHLY"
    | "SERVICE_CHARGE"
    | "LOAN_INTEREST"
    | "ADVANCE"
    | "NAV"
    | "MISCELLANEOUS";
  amount: number;
  advancedPayment: number;
  creditUsed: number;
  month: string;
  depositDate: Date;
  proof: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  fineApplied: number;
  verifiedBy?: mongoose.Types.ObjectId;
  rejectionReason?: string;
  remarks?: string;
  aggregationId?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const DepositSchema: Schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    depositType: {
      type: String,
      enum: ["MONTHLY", "SERVICE_CHARGE", "LOAN_INTEREST", "ADVANCE", "NAV", "MISCELLANEOUS"],
      default: "MONTHLY",
    },
    amount: { type: Number, required: true },
    advancedPayment: { type: Number, default: 0 },
    creditUsed: { type: Number, default: 0 },
    month: { type: String, required: true, trim: true },
    depositDate: { type: Date, default: Date.now },
    proof: { type: String },
    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "PENDING",
    },
    fineApplied: { type: Number, default: 0 },
    verifiedBy: { type: Schema.Types.ObjectId, ref: "User" },
    rejectionReason: { type: String },
    remarks: { type: String },
    aggregationId: { type: Schema.Types.ObjectId, ref: "Aggregation" },
  },
  { timestamps: true }
);

DepositSchema.index({ organizationId: 1, month: 1, status: 1 });
DepositSchema.index({ organizationId: 1, userId: 1, month: 1 });
DepositSchema.index({ organizationId: 1, status: 1, createdAt: -1 });
DepositSchema.index({ organizationId: 1, depositDate: -1 });
DepositSchema.index({ userId: 1, createdAt: -1 });
DepositSchema.index({ aggregationId: 1 });

export default (mongoose.models.Deposit as mongoose.Model<IDeposit>) ||
  mongoose.model<IDeposit>("Deposit", DepositSchema);

import mongoose, { Schema, Document } from "mongoose";

export type LoanRepaymentIntent =
  | "INTEREST_ONLY"
  | "RENEWAL"
  | "PARTIAL"
  | "FULL_SETTLEMENT";

export interface ILoanPayment {
  _id?: mongoose.Types.ObjectId;
  date: Date;
  amount: number;
  type:
    | "INTEREST"
    | "PRINCIPAL"
    | "PENALTY"
    | "RENEWAL"
    | "SERVICE_CHARGE"
    | "ADVANCE"
    | "ORGANIZATION";
  proof?: string;
  remarks?: string;
  intendedAction?: LoanRepaymentIntent;
  verified: boolean;
  /** True for historic pre-opening upfront fees already included in initial opening balance */
  excludeFromLedger?: boolean;
}

export interface ILoanRenewal {
  _id?: mongoose.Types.ObjectId;
  date: Date;
  renewalAmount: number;
  extensionDays: number;
  prevDueDate?: Date;
  newDueDate: Date;
  adminId: mongoose.Types.ObjectId;
}

export interface ISettledSnapshot {
  settledAt: Date;
  lockedAt: Date;
  finalBaseInterest: number;
  finalPenaltyInterest: number;
  finalServiceCharge: number;
  finalRenewal: number;
  waivedAmount: number;
  waiverReason?: string;
  settledBy?: mongoose.Types.ObjectId;
}

export interface ILoan extends Document {
  userId: mongoose.Types.ObjectId;
  organizationId: mongoose.Types.ObjectId;
  principalAmount: number;
  balanceAmount: number;
  reason: string;
  interestRate: number;
  penaltyRate: number;
  serviceCharge: number;
  serviceChargeAmount: number;
  renewalAmount: number;
  useCustomRates?: boolean;
  status:
    | "PENDING"
    | "APPROVED"
    | "VERIFIED"
    | "ACTIVE"
    | "COMPLETED"
    | "REJECTED"
    | "OVERDUE"
    | "DELETED";
  approvedByIds: mongoose.Types.ObjectId[];
  verifiedById?: mongoose.Types.ObjectId;
  activatedAt?: Date;
  dueDate?: Date;
  completedAt?: Date;
  deletedAt?: Date;
  deletedById?: mongoose.Types.ObjectId;
  isArchived?: boolean;
  archivedAt?: Date;
  rejectionReason?: string;
  waivedAmount?: number;
  settledSnapshot?: ISettledSnapshot;
  serviceChargeReversed: boolean;
  interestPaid: number;
  principalPaid: number;
  penaltyPaid: number;
  serviceChargePaid: number;
  renewalPaid: number;
  advancePaid: number;
  renewalCount: number;
  isOutflowRecorded: boolean;
  bankCharge: number;
  payments: ILoanPayment[];
  renewalHistory: ILoanRenewal[];
  createdAt: Date;
  updatedAt: Date;
}

const LoanSchema: Schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    principalAmount: { type: Number, required: true },
    balanceAmount: { type: Number, required: true },
    reason: { type: String, required: true },
    interestRate: { type: Number, default: 12 },
    penaltyRate: { type: Number, default: 20 },
    serviceCharge: { type: Number, default: 0.5 },
    serviceChargeAmount: { type: Number, default: 0 },
    renewalAmount: { type: Number, default: 0 },
    useCustomRates: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "VERIFIED", "ACTIVE", "COMPLETED", "REJECTED", "OVERDUE", "DELETED"],
      default: "PENDING",
    },
    approvedByIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    verifiedById: { type: Schema.Types.ObjectId, ref: "User" },
    activatedAt: { type: Date },
    dueDate: { type: Date },
    completedAt: { type: Date },
    deletedAt: { type: Date },
    deletedById: { type: Schema.Types.ObjectId, ref: "User" },
    isArchived: { type: Boolean, default: false },
    archivedAt: { type: Date },
    rejectionReason: { type: String },
    waivedAmount: { type: Number, default: 0 },
    settledSnapshot: {
      settledAt: { type: Date },
      lockedAt: { type: Date },
      finalBaseInterest: { type: Number },
      finalPenaltyInterest: { type: Number },
      finalServiceCharge: { type: Number },
      finalRenewal: { type: Number },
      waivedAmount: { type: Number },
      waiverReason: { type: String },
      settledBy: { type: Schema.Types.ObjectId, ref: "User" },
    },
    serviceChargeReversed: { type: Boolean, default: false },
    interestPaid: { type: Number, default: 0 },
    principalPaid: { type: Number, default: 0 },
    penaltyPaid: { type: Number, default: 0 },
    serviceChargePaid: { type: Number, default: 0 },
    renewalPaid: { type: Number, default: 0 },
    advancePaid: { type: Number, default: 0 },
    renewalCount: { type: Number, default: 0 },
    isOutflowRecorded: { type: Boolean, default: true },
    bankCharge: { type: Number, default: 0 },
    payments: [
      {
        date: { type: Date, default: Date.now },
        amount: { type: Number, required: true },
        type: {
          type: String,
          enum: [
            "INTEREST",
            "PRINCIPAL",
            "PENALTY",
            "RENEWAL",
            "SERVICE_CHARGE",
            "ADVANCE",
            "ORGANIZATION",
          ],
          required: true,
        },
        proof: { type: String },
        remarks: { type: String },
        intendedAction: {
          type: String,
          enum: ["INTEREST_ONLY", "RENEWAL", "PARTIAL", "FULL_SETTLEMENT"],
        },
        verified: { type: Boolean, default: false },
        excludeFromLedger: { type: Boolean, default: false },
      },
    ],
    renewalHistory: [
      {
        date: { type: Date, default: Date.now },
        renewalAmount: { type: Number, required: true },
        extensionDays: { type: Number, required: true },
        prevDueDate: { type: Date },
        newDueDate: { type: Date, required: true },
        adminId: { type: Schema.Types.ObjectId, ref: "User", required: true },
      },
    ],
  },
  { timestamps: true }
);

LoanSchema.index({ organizationId: 1, status: 1, isArchived: 1 });
LoanSchema.index({ organizationId: 1, activatedAt: 1 });
LoanSchema.index({ organizationId: 1, "payments.date": 1 });
LoanSchema.index({ userId: 1, status: 1, createdAt: -1 });

export default (mongoose.models.Loan as mongoose.Model<ILoan>) ||
  mongoose.model<ILoan>("Loan", LoanSchema);

import mongoose, { Schema, Document } from "mongoose";

export interface IBankLedger extends Document {
  organizationId: mongoose.Types.ObjectId;
  month: string;
  openingBalance: number;
  closingBalance: number;
  bankInterest: number;
  bankCharges: number;
  manualBankCharges?: number;
  totalDeposits: number;
  totalLoanDisbursed: number;
  totalLoanRepaid: number;
  totalExpenditure: number;
  remarks?: string;
  createdAt: Date;
  updatedAt: Date;
}

const BankLedgerSchema: Schema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    month: { type: String, required: true, trim: true },
    openingBalance: { type: Number, default: 0 },
    closingBalance: { type: Number, default: 0 },
    bankInterest: { type: Number, default: 0 },
    bankCharges: { type: Number, default: 0 },
    manualBankCharges: { type: Number },
    totalDeposits: { type: Number, default: 0 },
    totalLoanDisbursed: { type: Number, default: 0 },
    totalLoanRepaid: { type: Number, default: 0 },
    totalExpenditure: { type: Number, default: 0 },
    remarks: { type: String },
  },
  { timestamps: true }
);

BankLedgerSchema.index({ organizationId: 1, month: 1 }, { unique: true });

export default (mongoose.models.BankLedger as mongoose.Model<IBankLedger>) ||
  mongoose.model<IBankLedger>("BankLedger", BankLedgerSchema);

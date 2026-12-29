import mongoose, { Schema, Document } from "mongoose";

export type OtpPurpose = "FORGOT_PASSWORD" | "CHANGE_EMAIL" | "FIRST_LOGIN_ACTIVATION";

export interface IEmailOtp extends Document {
  email: string;
  userId?: mongoose.Types.ObjectId;
  organizationId?: mongoose.Types.ObjectId;
  purpose: OtpPurpose;
  targetNewEmail?: string;
  /** Nepal Standard Time (UTC+5:45) YYYY-MM-DD key used to enforce max 3 OTPs/day */
  nptDateKey: string;
  codeHash: string;
  /** Total OTP sends/resends on this nptDateKey (strictly max 3 per day) */
  sentCount: number;
  /** Wrong verification guesses against the latest OTP (max 5) */
  attempts: number;
  lastSentAt: Date;
  expiresAt: Date;
  consumedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const EmailOtpSchema: Schema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    userId: { type: Schema.Types.ObjectId, ref: "User" },
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization" },
    purpose: {
      type: String,
      enum: ["FORGOT_PASSWORD", "CHANGE_EMAIL", "FIRST_LOGIN_ACTIVATION"],
      required: true,
    },
    targetNewEmail: { type: String, lowercase: true, trim: true },
    nptDateKey: { type: String, required: true },
    codeHash: { type: String, required: true },
    sentCount: { type: Number, default: 1 },
    attempts: { type: Number, default: 0 },
    lastSentAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date },
  },
  { timestamps: true }
);

EmailOtpSchema.index({ email: 1, purpose: 1, nptDateKey: 1 }, { unique: true });
EmailOtpSchema.index({ userId: 1, purpose: 1, nptDateKey: 1 });
// Self-clean old OTP daily quota records after 3 days
EmailOtpSchema.index({ createdAt: 1 }, { expireAfterSeconds: 3 * 24 * 60 * 60 });

export default (mongoose.models.EmailOtp as mongoose.Model<IEmailOtp>) ||
  mongoose.model<IEmailOtp>("EmailOtp", EmailOtpSchema);

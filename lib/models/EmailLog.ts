import mongoose, { Schema, Document } from "mongoose";

export type EmailCategory =
  | "DEPOSIT"
  | "LOAN"
  | "REMINDER"
  | "REPORT"
  | "SECURITY"
  | "WELCOME"
  | "BIRTHDAY"
  | "OCCASION"
  | "FAMILY"
  | "TEST"
  | "SYSTEM";

export interface IEmailLog extends Document {
  organizationId?: mongoose.Types.ObjectId;
  recipientUserId?: mongoose.Types.ObjectId;
  recipientEmail: string;
  ccEmails?: string[];
  category: EmailCategory;
  subject: string;
  htmlBody?: string;
  textBody?: string;
  status: "SENT" | "FAILED" | "SKIPPED";
  error?: string;
  messageId?: string;
  dedupeKey?: string;
  retryCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const EmailLogSchema: Schema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization" },
    recipientUserId: { type: Schema.Types.ObjectId, ref: "User" },
    recipientEmail: { type: String, required: true, lowercase: true, trim: true },
    ccEmails: [{ type: String, lowercase: true, trim: true }],
    category: {
      type: String,
      enum: [
        "DEPOSIT",
        "LOAN",
        "REMINDER",
        "REPORT",
        "SECURITY",
        "WELCOME",
        "BIRTHDAY",
        "OCCASION",
        "FAMILY",
        "TEST",
        "SYSTEM",
      ],
      default: "SYSTEM",
    },
    subject: { type: String, required: true },
    htmlBody: { type: String },
    textBody: { type: String },
    status: {
      type: String,
      enum: ["SENT", "FAILED", "SKIPPED"],
      default: "SENT",
    },
    error: { type: String },
    messageId: { type: String },
    dedupeKey: { type: String },
    retryCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

EmailLogSchema.index({ organizationId: 1, createdAt: -1 });
EmailLogSchema.index({ organizationId: 1, status: 1, createdAt: -1 });
EmailLogSchema.index({ dedupeKey: 1 }, { sparse: true });
// Automatically purge email logs older than 90 days
EmailLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

export default (mongoose.models.EmailLog as mongoose.Model<IEmailLog>) ||
  mongoose.model<IEmailLog>("EmailLog", EmailLogSchema);

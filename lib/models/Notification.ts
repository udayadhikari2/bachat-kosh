import mongoose, { Schema, Document } from "mongoose";

export type NotificationCategory =
  | "DEPOSIT"
  | "LOAN"
  | "REPORT"
  | "REMINDER"
  | "FAMILY"
  | "SYSTEM"
  | "ANNOUNCEMENT";

export interface INotification extends Document {
  organizationId?: mongoose.Types.ObjectId;
  senderId: mongoose.Types.ObjectId;
  recipientId?: mongoose.Types.ObjectId;
  targetRole?: "ADMIN" | "USER" | "ALL";
  relatedId?: mongoose.Types.ObjectId;
  category?: NotificationCategory;
  dedupeKey?: string;
  actionUrl?: string;
  title: string;
  message: string;
  isRead: boolean;
  readBy?: mongoose.Types.ObjectId[];
  deletedBy?: mongoose.Types.ObjectId[];
  type: "INFO" | "WARNING" | "SUCCESS";
  createdAt: Date;
  updatedAt: Date;
}

const NotificationSchema: Schema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization" },
    senderId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    recipientId: { type: Schema.Types.ObjectId, ref: "User" },
    targetRole: {
      type: String,
      enum: ["ADMIN", "USER", "ALL"],
    },
    relatedId: { type: Schema.Types.ObjectId },
    category: {
      type: String,
      enum: ["DEPOSIT", "LOAN", "REPORT", "REMINDER", "FAMILY", "SYSTEM", "ANNOUNCEMENT"],
      default: "SYSTEM",
    },
    dedupeKey: { type: String },
    actionUrl: { type: String },
    title: { type: String, required: true },
    message: { type: String, required: true },
    isRead: { type: Boolean, default: false },
    readBy: [{ type: Schema.Types.ObjectId, ref: "User" }],
    deletedBy: [{ type: Schema.Types.ObjectId, ref: "User" }],
    type: {
      type: String,
      enum: ["INFO", "WARNING", "SUCCESS"],
      default: "INFO",
    },
  },
  { timestamps: true }
);

NotificationSchema.index({ organizationId: 1, recipientId: 1, createdAt: -1 });
NotificationSchema.index({ organizationId: 1, targetRole: 1, createdAt: -1 });
NotificationSchema.index({ recipientId: 1, createdAt: -1 });
NotificationSchema.index({ relatedId: 1 });
NotificationSchema.index({ dedupeKey: 1 }, { sparse: true });

export default (mongoose.models.Notification as mongoose.Model<INotification>) ||
  mongoose.model<INotification>("Notification", NotificationSchema);

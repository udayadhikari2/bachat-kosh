import mongoose, { Schema, Document } from "mongoose";

export interface IAdminAudit extends Document {
  adminId: string;
  organizationId: string;
  action: string;
  previousValues?: unknown;
  newValues?: unknown;
  status: "PENDING" | "SUCCESS" | "FAILED";
  ip?: string;
  createdAt: Date;
}

const AdminAuditSchema: Schema = new Schema(
  {
    adminId: { type: String, required: true },
    organizationId: { type: String, required: true },
    action: { type: String, required: true },
    previousValues: { type: Schema.Types.Mixed },
    newValues: { type: Schema.Types.Mixed },
    status: { type: String, enum: ["PENDING", "SUCCESS", "FAILED"], default: "PENDING" },
    ip: { type: String },
  },
  { timestamps: true }
);

AdminAuditSchema.index({ organizationId: 1, createdAt: -1 });
AdminAuditSchema.index({ adminId: 1, createdAt: -1 });

export default (mongoose.models.AdminAudit as mongoose.Model<IAdminAudit>) ||
  mongoose.model<IAdminAudit>("AdminAudit", AdminAuditSchema);

import mongoose, { Schema, Document } from "mongoose";

export interface IFamilyLinkRequest extends Document {
  organizationId: mongoose.Types.ObjectId;
  requesterId: mongoose.Types.ObjectId;
  targetId: mongoose.Types.ObjectId;
  relationship: string;
  inverseRelationship: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  respondedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const FamilyLinkRequestSchema: Schema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    requesterId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    targetId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    relationship: { type: String, required: true, trim: true, maxlength: 60 },
    inverseRelationship: { type: String, required: true, trim: true, maxlength: 60 },
    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED", "CANCELLED"],
      default: "PENDING",
    },
    respondedAt: { type: Date },
  },
  { timestamps: true }
);

FamilyLinkRequestSchema.index({ targetId: 1, status: 1, createdAt: -1 });
FamilyLinkRequestSchema.index({ requesterId: 1, status: 1, createdAt: -1 });
FamilyLinkRequestSchema.index({ organizationId: 1, requesterId: 1, targetId: 1 });

export default (mongoose.models.FamilyLinkRequest as mongoose.Model<IFamilyLinkRequest>) ||
  mongoose.model<IFamilyLinkRequest>("FamilyLinkRequest", FamilyLinkRequestSchema);

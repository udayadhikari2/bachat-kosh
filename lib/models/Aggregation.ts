import mongoose, { Schema, Document } from "mongoose";

export interface IAggregation extends Document {
  organizationId: mongoose.Types.ObjectId;
  adminId: mongoose.Types.ObjectId;
  type: "NAV" | "MISCELLANEOUS" | "ADVANCE";
  memberId?: mongoose.Types.ObjectId;
  amount: number;
  month: string;
  date: Date;
  remarks?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AggregationSchema: Schema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    adminId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    type: {
      type: String,
      enum: ["NAV", "MISCELLANEOUS", "ADVANCE"],
      required: true,
    },
    memberId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: false,
    },
    amount: { type: Number, required: true },
    month: { type: String, required: true, trim: true },
    date: { type: Date, default: Date.now },
    remarks: { type: String },
  },
  { timestamps: true }
);

AggregationSchema.index({ organizationId: 1, month: 1, type: 1 });
AggregationSchema.index({ organizationId: 1, date: -1 });

export default (mongoose.models.Aggregation as mongoose.Model<IAggregation>) ||
  mongoose.model<IAggregation>("Aggregation", AggregationSchema);

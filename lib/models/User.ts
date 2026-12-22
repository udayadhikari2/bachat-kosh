import mongoose, { Schema, Document } from "mongoose";

export interface IUser extends Document {
  name: string;
  nickname?: string;
  email: string;
  password?: string;
  role: "DEVELOPER" | "ADMIN" | "USER";
  organizationId?: mongoose.Types.ObjectId;
  accountNumber: string;
  phoneNumber?: string;
  committeeRole?: "Adhyaksha" | "Upadhyaksha" | "Sachib" | "Sadasya";
  isLoanApprover: boolean;
  isSecondaryAdmin: boolean;
  isActive: boolean;
  advanceBalance: number;
  dateOfBirth?: Date;
  isMinor: boolean;
  guardianId?: mongoose.Types.ObjectId;
  profileImage?: string;
  identityDocument?: string;
  gender?: "Male" | "Female" | "Other";
  address?: {
    street?: string;
    city?: string;
    state?: string;
    zip?: string;
  };
  familyMembers: {
    memberId: mongoose.Types.ObjectId;
    relationship: string;
  }[];
  allowFamilySwitch: boolean;
  notificationPrefs?: {
    push: boolean;
    sms: boolean;
    email: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema: Schema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    nickname: { type: String, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, select: false },
    role: {
      type: String,
      enum: ["DEVELOPER", "ADMIN", "USER"],
      default: "USER",
    },
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization" },
    accountNumber: { type: String, required: true, unique: true, trim: true },
    phoneNumber: { type: String, trim: true },
    committeeRole: {
      type: String,
      enum: ["Adhyaksha", "Upadhyaksha", "Sachib", "Sadasya"],
    },
    isLoanApprover: { type: Boolean, default: false },
    isSecondaryAdmin: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    advanceBalance: { type: Number, default: 0 },
    dateOfBirth: { type: Date },
    isMinor: { type: Boolean, default: false },
    guardianId: { type: Schema.Types.ObjectId, ref: "User" },
    profileImage: { type: String },
    identityDocument: { type: String },
    gender: { type: String, enum: ["Male", "Female", "Other"] },
    address: {
      street: { type: String },
      city: { type: String },
      state: { type: String },
      zip: { type: String },
    },
    familyMembers: [
      {
        memberId: { type: Schema.Types.ObjectId, ref: "User" },
        relationship: { type: String },
      },
    ],
    allowFamilySwitch: { type: Boolean, default: false },
    notificationPrefs: {
      push: { type: Boolean, default: true },
      sms: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
    },
  },
  { timestamps: true }
);

UserSchema.index({ organizationId: 1, role: 1, isActive: 1 });
UserSchema.index({ organizationId: 1, name: 1 });
UserSchema.index({ guardianId: 1 });

export default (mongoose.models.User as mongoose.Model<IUser>) ||
  mongoose.model<IUser>("User", UserSchema);

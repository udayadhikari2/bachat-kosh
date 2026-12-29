import mongoose, { Schema, Document } from "mongoose";

export interface IPasskeyCredential extends Document {
  userId: mongoose.Types.ObjectId;
  /** Base64URL credential ID returned by WebAuthn authenticator */
  credentialID: string;
  /** Base64URL encoded COSE public key bytes */
  publicKey: string;
  counter: number;
  deviceType?: "singleDevice" | "multiDevice";
  backedUp?: boolean;
  transports?: string[];
  deviceName: string;
  lastUsedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const PasskeyCredentialSchema: Schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    credentialID: { type: String, required: true, unique: true },
    publicKey: { type: String, required: true },
    counter: { type: Number, default: 0 },
    deviceType: { type: String, enum: ["singleDevice", "multiDevice"] },
    backedUp: { type: Boolean, default: false },
    transports: [{ type: String }],
    deviceName: { type: String, required: true, trim: true },
    lastUsedAt: { type: Date },
  },
  { timestamps: true }
);

PasskeyCredentialSchema.index({ userId: 1, createdAt: -1 });

export default (mongoose.models.PasskeyCredential as mongoose.Model<IPasskeyCredential>) ||
  mongoose.model<IPasskeyCredential>("PasskeyCredential", PasskeyCredentialSchema);

import mongoose, { Schema, Document } from "mongoose";

export interface IWebAuthnChallenge extends Document {
  key: string;
  type: "REGISTER" | "AUTHENTICATE" | "LOGIN_TOKEN" | "PASSWORD_RESET_TOKEN";
  userId?: mongoose.Types.ObjectId;
  challenge: string;
  expiresAt: Date;
  createdAt: Date;
}

const WebAuthnChallengeSchema: Schema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    type: {
      type: String,
      enum: ["REGISTER", "AUTHENTICATE", "LOGIN_TOKEN", "PASSWORD_RESET_TOKEN"],
      required: true,
    },
    userId: { type: Schema.Types.ObjectId, ref: "User" },
    challenge: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

WebAuthnChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default (mongoose.models.WebAuthnChallenge as mongoose.Model<IWebAuthnChallenge>) ||
  mongoose.model<IWebAuthnChallenge>("WebAuthnChallenge", WebAuthnChallengeSchema);

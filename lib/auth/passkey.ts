import crypto from "crypto";
import type { NextRequest } from "next/server";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
} from "@simplewebauthn/server";
import connectDB from "@/lib/db";
import PasskeyCredential from "@/lib/models/PasskeyCredential";
import WebAuthnChallenge from "@/lib/models/WebAuthnChallenge";
import User from "@/lib/models/User";
import { sha256Hex } from "@/lib/email/crypto";

export const RP_NAME = "Hamro Bachat";
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const LOGIN_TOKEN_TTL_MS = 60 * 1000;

export function resolveWebAuthnOrigin(req: NextRequest): { rpID: string; origin: string } {
  const originHeader = req.headers.get("origin");
  const hostHeader = req.headers.get("x-forwarded-host") || req.headers.get("host");
  const protoHeader = req.headers.get("x-forwarded-proto") || "http";

  const candidateOrigin =
    originHeader ||
    (hostHeader ? `${protoHeader}://${hostHeader}` : null) ||
    process.env.NEXTAUTH_URL ||
    "http://localhost:3000";

  try {
    const parsed = new URL(candidateOrigin);
    return {
      rpID: parsed.hostname,
      origin: parsed.origin,
    };
  } catch {
    return {
      rpID: "localhost",
      origin: "http://localhost:3000",
    };
  }
}

export async function createPasskeyRegistrationOptions(params: {
  req: NextRequest;
  userId: string;
  email: string;
  name: string;
}) {
  await connectDB();
  const { rpID } = resolveWebAuthnOrigin(params.req);
  const existing = await PasskeyCredential.find({ userId: params.userId }).lean();

  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID,
    userID: new TextEncoder().encode(params.userId),
    userName: params.email,
    userDisplayName: params.name,
    attestationType: "none",
    excludeCredentials: existing.map((cred) => ({
      id: cred.credentialID,
      transports: (cred.transports || []) as AuthenticatorTransport[],
    })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "required",
      authenticatorAttachment: "platform",
    },
  });

  await WebAuthnChallenge.findOneAndUpdate(
    { key: `reg:${params.userId}` },
    {
      key: `reg:${params.userId}`,
      type: "REGISTER",
      userId: params.userId,
      challenge: options.challenge,
      expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
    },
    { upsert: true, new: true }
  );

  return options;
}

export async function verifyAndSavePasskeyRegistration(params: {
  req: NextRequest;
  userId: string;
  response: RegistrationResponseJSON;
  deviceName?: string;
}) {
  await connectDB();
  const { rpID, origin } = resolveWebAuthnOrigin(params.req);

  const challengeDoc = await WebAuthnChallenge.findOne({
    key: `reg:${params.userId}`,
    type: "REGISTER",
  });
  if (!challengeDoc || challengeDoc.expiresAt.getTime() < Date.now()) {
    return { success: false as const, error: "Registration challenge expired. Please try again." };
  }

  const verification = await verifyRegistrationResponse({
    response: params.response,
    expectedChallenge: challengeDoc.challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  });

  await WebAuthnChallenge.deleteOne({ _id: challengeDoc._id });

  if (!verification.verified || !verification.registrationInfo) {
    return { success: false as const, error: "Biometric verification failed." };
  }

  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  const publicKeyBase64Url = Buffer.from(credential.publicKey).toString("base64url");

  const label =
    String(params.deviceName || "").trim().slice(0, 80) || "Biometric Device Passkey";

  const saved = await PasskeyCredential.create({
    userId: params.userId,
    credentialID: credential.id,
    publicKey: publicKeyBase64Url,
    counter: credential.counter,
    deviceType: credentialDeviceType,
    backedUp: credentialBackedUp,
    transports: params.response.response.transports || ["internal"],
    deviceName: label,
    lastUsedAt: new Date(),
  });

  return {
    success: true as const,
    credential: {
      id: saved._id.toString(),
      deviceName: saved.deviceName,
      createdAt: saved.createdAt,
    },
  };
}

export async function createPasskeyAuthOptions(params: {
  req: NextRequest;
  email?: string;
}) {
  await connectDB();
  const { rpID } = resolveWebAuthnOrigin(params.req);

  let allowCredentials: Array<{ id: string; transports?: AuthenticatorTransport[] }> = [];

  const cleanEmail = String(params.email || "").trim().toLowerCase();
  if (cleanEmail) {
    const user = await User.findOne({
      email: cleanEmail,
      isMinor: { $ne: true },
      isActive: true,
    })
      .select("_id")
      .lean();
    if (user) {
      const creds = await PasskeyCredential.find({ userId: user._id }).lean();
      allowCredentials = creds.map((c) => ({
        id: c.credentialID,
        transports: (c.transports || []) as AuthenticatorTransport[],
      }));
    }
  }

  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "required",
    allowCredentials: allowCredentials.length > 0 ? allowCredentials : undefined,
  });

  const challengeKey = crypto.randomBytes(16).toString("hex");
  await WebAuthnChallenge.create({
    key: `auth:${challengeKey}`,
    type: "AUTHENTICATE",
    challenge: options.challenge,
    expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
  });

  return { options, challengeKey };
}

export async function verifyPasskeyAuthAndIssueToken(params: {
  req: NextRequest;
  challengeKey: string;
  response: AuthenticationResponseJSON;
}) {
  await connectDB();
  const { rpID, origin } = resolveWebAuthnOrigin(params.req);

  const challengeDoc = await WebAuthnChallenge.findOne({
    key: `auth:${params.challengeKey}`,
    type: "AUTHENTICATE",
  });
  if (!challengeDoc || challengeDoc.expiresAt.getTime() < Date.now()) {
    return { success: false as const, error: "Biometric login challenge expired. Please try again." };
  }

  const cred = await PasskeyCredential.findOne({ credentialID: params.response.id });
  if (!cred) {
    return {
      success: false as const,
      error: "This device passkey is not registered with any active account.",
    };
  }

  const user = await User.findById(cred.userId).select("_id isActive isMinor email").lean();
  if (!user || !user.isActive || user.isMinor) {
    return {
      success: false as const,
      error: "Account is inactive or cannot sign in directly.",
    };
  }

  const verification = await verifyAuthenticationResponse({
    response: params.response,
    expectedChallenge: challengeDoc.challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    credential: {
      id: cred.credentialID,
      publicKey: new Uint8Array(Buffer.from(cred.publicKey, "base64url")),
      counter: cred.counter,
      transports: (cred.transports || []) as AuthenticatorTransport[],
    },
    requireUserVerification: true,
  });

  await WebAuthnChallenge.deleteOne({ _id: challengeDoc._id });

  if (!verification.verified) {
    return { success: false as const, error: "Fingerprint / passkey verification failed." };
  }

  cred.counter = verification.authenticationInfo.newCounter;
  cred.lastUsedAt = new Date();
  await cred.save();

  // Issue single-use 60-second handoff token for NextAuth's `passkey` CredentialsProvider
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = sha256Hex(rawToken);
  await WebAuthnChallenge.create({
    key: `login:${tokenHash}`,
    type: "LOGIN_TOKEN",
    userId: user._id,
    challenge: tokenHash,
    expiresAt: new Date(Date.now() + LOGIN_TOKEN_TTL_MS),
  });

  return { success: true as const, loginToken: rawToken };
}

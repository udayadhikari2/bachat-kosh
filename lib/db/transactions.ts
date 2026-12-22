import mongoose, { ClientSession } from "mongoose";
import connectDB from "@/lib/db";

/**
 * Executes a callback inside a MongoDB ACID transaction when supported
 * (MongoDB Atlas / replica sets). Falls back cleanly only on local standalone
 * mongod instances (error code 20 / replica set message), never swallowing
 * real write or validation errors.
 */
export async function withTransaction<T>(
  work: (session: ClientSession | undefined) => Promise<T>
): Promise<T> {
  await connectDB();

  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (err: unknown) {
    const error = err as { code?: number; message?: string };
    const isStandaloneError =
      error?.code === 20 ||
      (typeof error?.message === "string" &&
        error.message.includes("Transaction numbers are only allowed on a replica set"));

    if (isStandaloneError && process.env.NODE_ENV !== "production") {
      console.warn("[DB] Standalone MongoDB detected; falling back without transaction.");
      return await work(undefined);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

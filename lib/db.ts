import mongoose from "mongoose";
import dns from "dns";

const PUBLIC_DNS_SERVERS = ["8.8.8.8", "8.8.4.4", "1.1.1.1"];

export function ensureReliableDns(force = false) {
  if (typeof window !== "undefined" || process.env.VERCEL) return;
  try {
    const current = dns.getServers();
    const isLoopbackOnly =
      current.length === 0 ||
      current.every((s) => s === "127.0.0.1" || s === "::1" || s.startsWith("127."));

    if (force || process.env.FORCE_PUBLIC_DNS === "true" || isLoopbackOnly) {
      dns.setServers(PUBLIC_DNS_SERVERS);
      dns.promises.setServers(PUBLIC_DNS_SERVERS);
      if (typeof dns.setDefaultResultOrder === "function") {
        dns.setDefaultResultOrder("ipv4first");
      }
    }
  } catch {
    // Non-fatal
  }
}

// Run once on server module initialization
ensureReliableDns();

const MONGODB_URI = process.env.MONGO_URL || "";

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

const globalWithMongoose = global as typeof globalThis & { mongoose?: MongooseCache };
const cached: MongooseCache =
  globalWithMongoose.mongoose || (globalWithMongoose.mongoose = { conn: null, promise: null });

async function connectDB() {
  if (!MONGODB_URI) {
    throw new Error("Please define the MONGO_URL environment variable inside .env");
  }

  ensureReliableDns();

  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  if (mongoose.connection.readyState === 0) {
    cached.conn = null;
    cached.promise = null;
  }

  if (!cached.promise) {
    const opts: mongoose.ConnectOptions = {
      bufferCommands: false,
      connectTimeoutMS: 20000,
      socketTimeoutMS: 45000,
      family: 4,
      maxPoolSize: 15,
      minPoolSize: 2,
      serverSelectionTimeoutMS: 15000,
    };

    cached.promise = mongoose.connect(MONGODB_URI, opts).catch(async (err) => {
      cached.promise = null;
      const msg = err instanceof Error ? err.message : String(err);
      if (!process.env.VERCEL && (msg.includes("ECONNREFUSED") || msg.includes("querySrv"))) {
        ensureReliableDns(true);
        return mongoose.connect(MONGODB_URI, opts);
      }
      throw err;
    });
  }

  try {
    cached.conn = await cached.promise;
  } catch (e) {
    cached.promise = null;
    throw e;
  }

  return cached.conn;
}

export default connectDB;

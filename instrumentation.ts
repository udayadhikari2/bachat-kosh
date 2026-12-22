/**
 * instrumentation.ts — Next.js Server Startup Hook
 *
 * Pre-warms MongoDB connection at server startup and fixes loopback-only
 * Windows DNS resolvers (`127.0.0.1`) that refuse `_mongodb._tcp` SRV queries.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    try {
      const { default: connectDB, ensureReliableDns } = await import("@/lib/db");
      ensureReliableDns();
      await connectDB();
      console.log("[INSTRUMENTATION] MongoDB pre-warm: SUCCESS.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("[INSTRUMENTATION] MongoDB pre-warm failed:", msg);
    }
  }
}

/**
 * Runs once when the Next.js server starts, before it handles requests (IMPLEMENTATION_PLAN Phase 12 B):
 * the app refuses to start when the encryption keys in .env are not the keys of this database.
 * Node.js runtime only (the middleware runs in the edge runtime and has no database). The import must stay inside this
 * exact condition, so the edge build leaves it out.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startupKeyCheck } = await import("./server/startup-check");
    await startupKeyCheck();
  }
}

import "server-only";
import { PrismaClient } from "@prisma/client";
import { setKeyCheckState } from "@/lib/key-gate";
import { envKeys } from "@/lib/key-check";
import { checkKeys, describeKeyCheck } from "./key-check";

/**
 * Start-up key check (IMPLEMENTATION_PLAN Phase 12 B), run by src/instrumentation.ts when the server starts.
 *   - a key in .env missing, invalid or equal to another key → the app stops;
 *   - the database was set up with other keys → the app stops;
 *   - no key check stored → the app stops in production (setup:production stores it); a warning in development.
 * When PostgreSQL answers at start (the usual case) this happens BEFORE the first request. When it doesn't answer yet (the app
 * starts at Windows logon, maybe before PostgreSQL), the app starts and keeps trying in the background; until the check
 * passes the keys stay closed (src/lib/key-gate.ts), so nothing is encrypted or hashed with keys that are not this
 * database's. Messages name keys only, never values or the connection string.
 */
const RETRY_MS = 3_000;

function stop(message: string): never {
  console.error(`[startup] ${message}`);
  console.error("[startup] The app stopped. / توقف التطبيق.");
  process.exit(1);
}

/** true = checked (and passed: a failure stops the process); false = the database did not answer. */
async function attempt(db: PrismaClient): Promise<boolean> {
  try {
    await db.$queryRaw`SELECT 1`;
  } catch {
    return false;
  }
  let result;
  try {
    result = await checkKeys(db);
  } catch (e) {
    // NationalIdKeyError and friends name the key and the rule, never the value. A database error here is unexpected.
    stop(`key check FAILED: ${e instanceof Error && e.name !== "PrismaClientKnownRequestError" ? e.message : "the key check could not be read"}`);
  }
  if (result.status === "missing" && process.env.NODE_ENV !== "production") console.warn(`[startup] ${describeKeyCheck(result)}`);
  else if (result.status !== "ok") stop(describeKeyCheck(result));
  setKeyCheckState("ok");
  return true;
}

export async function startupKeyCheck(): Promise<void> {
  setKeyCheckState("pending");
  try {
    envKeys(); // missing, invalid or equal keys: no need to wait for the database
  } catch (e) {
    stop(`key check FAILED: ${e instanceof Error ? e.message : "a key in .env is not valid"}`);
  }
  const db = new PrismaClient({ log: [], errorFormat: "minimal" });
  if (await attempt(db)) {
    await db.$disconnect().catch(() => undefined);
    return;
  }
  console.warn("[startup] the database does not answer yet; the key check will run as soon as it does.");
  const retry = async () => {
    if (await attempt(db)) {
      console.log("[startup] key check passed.");
      await db.$disconnect().catch(() => undefined);
    } else setTimeout(retry, RETRY_MS).unref();
  };
  setTimeout(retry, RETRY_MS).unref();
}

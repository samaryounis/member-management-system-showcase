import "server-only";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./db";

/**
 * Password and session-store helpers with NO Next.js dependencies (no cookies, no redirects),
 * so services and tests can use them outside a request. Cookie/redirect logic lives in ./auth.ts.
 */

const BCRYPT_COST = 12; // SPEC §13

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

export function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

let dummyHash: Promise<string> | null = null;
/** Compared against when the username doesn't exist, so response time doesn't reveal valid usernames. */
export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= bcrypt.hash(randomBytes(16).toString("hex"), BCRYPT_COST);
  return dummyHash;
}

/** End every session of a user (password change/reset, role or scope change, deactivation). */
export async function endAllSessions(userId: string): Promise<number> {
  const { count } = await db.session.deleteMany({ where: { userId } });
  return count;
}

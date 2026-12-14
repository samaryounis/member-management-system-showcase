import "server-only";
import { randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hasPermission, ROLES, type Permission, type Role, type SessionUser } from "@/lib/permissions";
import { hashToken } from "./credentials";
import { db } from "./db";

// Password/session-store helpers live in ./credentials (no Next.js imports, usable from services and tests).
export { dummyPasswordHash, endAllSessions, hashPassword, hashToken, verifyPassword } from "./credentials";

/**
 * Custom session auth (SPEC §13):
 * - 32-byte random token in an httpOnly, SameSite=Strict cookie (Secure in production);
 * - only SHA-256(token) is stored in the DB;
 * - absolute expiry (SESSION_TTL_HOURS, default 8) from login — ARCHITECTURE Q3.
 */

export const SESSION_COOKIE = "sid";
function sessionTtlHours(): number {
  const n = Number(process.env.SESSION_TTL_HOURS ?? 8);
  return Number.isFinite(n) && n >= 1 && n <= 24 ? n : 8;
}

/** Create a DB session and set the cookie. Only callable from a server action or route handler. */
export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + sessionTtlHours() * 3_600_000);
  await db.session.create({ data: { tokenHash: hashToken(token), userId, expiresAt } });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

/** Delete the current session (DB row + cookie). */
export async function destroyCurrentSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  store.delete(SESSION_COOKIE);
}


function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

/**
 * The logged-in user, or null. One DB query per request (React cache).
 * Expired sessions and inactive users count as logged out.
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;

  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      id: true,
      expiresAt: true,
      user: {
        select: {
          id: true,
          username: true,
          fullName: true,
          role: true,
          isActive: true,
          canExport: true,
          allCenters: true,
          mustChangePassword: true,
          centers: { select: { centerId: true } },
        },
      },
    },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now()) {
    await db.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  const u = session.user;
  if (!u.isActive || !isRole(u.role)) return null;

  return {
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    role: u.role,
    canExport: u.canExport,
    allCenters: u.allCenters,
    centerIds: u.centers.map((c) => c.centerId),
    mustChangePassword: u.mustChangePassword,
  };
});

/**
 * Page/action guard: redirects to /login without a valid session, and to /change-password while
 * the user must change their password (except on that page itself: allowPasswordChange).
 */
export async function requireUser(options: { allowPasswordChange?: boolean } = {}): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword && !options.allowPasswordChange) redirect("/change-password");
  return user;
}

/** Page/action guard for one permission: /forbidden when the role doesn't have it. */
export async function requirePermission(permission: Permission): Promise<SessionUser> {
  const user = await requireUser();
  if (!hasPermission(user, permission)) redirect("/forbidden");
  return user;
}

/** API route guard: returns the user, or a 401/403 Response to return as is. */
export async function authorizeApi(
  permission: Permission,
): Promise<{ user: SessionUser; error: null } | { user: null; error: Response }> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) {
    return { user: null, error: Response.json({ error: "unauthorized" }, { status: 401 }) };
  }
  if (!hasPermission(user, permission)) {
    return { user: null, error: Response.json({ error: "forbidden" }, { status: 403 }) };
  }
  return { user, error: null };
}

"use server";

import { redirect } from "next/navigation";
import { afterFailedLogin, isLocked } from "@/lib/lockout";
import { safeNextPath } from "@/lib/safe-redirect";
import { changePasswordSchema, loginSchema } from "@/lib/validation/auth";
import { logAudit } from "./audit";
import {
  createSession,
  destroyCurrentSession,
  dummyPasswordHash,
  endAllSessions,
  getCurrentUser,
  hashPassword,
  requireUser,
  verifyPassword,
} from "./auth";
import { db } from "./db";

export interface FormState {
  error: string | null;
  fieldErrors?: Record<string, string>;
}

/** One message for every login failure (SPEC §13): never says whether the username exists or the account is locked. */
const LOGIN_ERROR = "اسم المستخدم أو كلمة المرور غير صحيحة";

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse({
    username: formData.get("username"),
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });
  if (!parsed.success) return { error: LOGIN_ERROR };
  const { username, password, next } = parsed.data;
  const now = new Date();

  const user = await db.user.findUnique({
    where: { username },
    select: { id: true, passwordHash: true, isActive: true, lockedUntil: true, mustChangePassword: true },
  });

  if (!user) {
    await verifyPassword(password, await dummyPasswordHash()); // same timing as a real check
    await logAudit({ actorId: null, action: "auth.login.failed", entityType: "User", summary: "محاولة دخول باسم مستخدم غير موجود", details: { reason: "unknown_user" } });
    return { error: LOGIN_ERROR };
  }

  if (isLocked(user.lockedUntil, now)) {
    await verifyPassword(password, await dummyPasswordHash());
    await logAudit({ actorId: null, action: "auth.login.locked", entityType: "User", entityId: user.id, summary: "محاولة دخول إلى حساب موقوف مؤقتًا", details: { reason: "locked" } });
    return { error: LOGIN_ERROR };
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok || !user.isActive) {
    if (!ok) {
      // Atomic increment, then decide on the lock from the new count.
      const { failedLoginCount } = await db.user.update({
        where: { id: user.id },
        data: { failedLoginCount: { increment: 1 } },
        select: { failedLoginCount: true },
      });
      const lockState = afterFailedLogin(failedLoginCount - 1, now);
      if (lockState.lockedUntil) {
        await db.user.update({ where: { id: user.id }, data: lockState });
        await logAudit({ actorId: null, action: "auth.login.locked", entityType: "User", entityId: user.id, summary: "إيقاف الحساب مؤقتًا بعد محاولات دخول خاطئة", details: { reason: "too_many_failures", minutes: 15 } });
      }
    }
    await logAudit({ actorId: null, action: "auth.login.failed", entityType: "User", entityId: user.id, summary: "محاولة دخول فاشلة", details: { reason: ok ? "inactive" : "bad_password" } });
    return { error: LOGIN_ERROR };
  }

  await db.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now } });
  await db.session.deleteMany({ where: { userId: user.id, expiresAt: { lte: now } } }); // tidy old sessions
  await createSession(user.id);
  await logAudit({ actorId: user.id, action: "auth.login", entityType: "User", entityId: user.id, summary: "تسجيل دخول" });

  redirect(user.mustChangePassword ? "/change-password" : safeNextPath(next));
}

export async function logoutAction(): Promise<void> {
  const user = await getCurrentUser();
  await destroyCurrentSession();
  if (user) await logAudit({ actorId: user.id, action: "auth.logout", entityType: "User", entityId: user.id, summary: "تسجيل خروج" });
  redirect("/login");
}

export async function changePasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser({ allowPasswordChange: true });
  const parsed = changePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      fieldErrors[key] ??= issue.message;
    }
    return { error: "راجع البيانات المدخلة", fieldErrors };
  }

  const row = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
  if (!(await verifyPassword(parsed.data.currentPassword, row.passwordHash))) {
    return { error: "راجع البيانات المدخلة", fieldErrors: { currentPassword: "كلمة المرور الحالية غير صحيحة" } };
  }

  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(parsed.data.newPassword), mustChangePassword: false },
  });
  // Every session (including this one) ends; then a fresh session is created for this browser.
  await endAllSessions(user.id);
  await createSession(user.id);
  await logAudit({ actorId: user.id, action: "auth.password.change", entityType: "User", entityId: user.id, summary: "تغيير كلمة المرور" });

  redirect("/?passwordChanged=1");
}

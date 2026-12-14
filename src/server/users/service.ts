import "server-only";
import type { Prisma } from "@prisma/client";
import { ROLE_LABELS, type Role, type SessionUser } from "@/lib/permissions";
import { normalizeRoleFlags, type CreateUserInput, type UpdateUserInput } from "@/lib/validation/users";
import { logAudit } from "../audit";
import { endAllSessions, hashPassword } from "../credentials";
import { db } from "../db";
import { UserFacingError } from "../result";
import { generateTempPassword } from "./temp-password";

/**
 * User accounts (SPEC §11). Callers check "users.manage" (Super Admin) first.
 * Rules enforced here, not only in the UI:
 * - a Super Admin can't change their own role or deactivate themselves (SPEC §4, no self-lockout);
 * - the last active Super Admin can't be demoted or deactivated by anyone;
 * - role / scope / active / export changes end the user's sessions, so new rights apply immediately;
 * - new and reset accounts get a one-time password and must change it at next login.
 */

export interface UserListRow {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  isActive: boolean;
  canExport: boolean;
  allCenters: boolean;
  centerNames: string[];
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  mustChangePassword: boolean;
  activeSessions: number;
}

export async function listUsers(): Promise<UserListRow[]> {
  const now = new Date();
  const rows = await db.user.findMany({
    orderBy: [{ isActive: "desc" }, { role: "asc" }, { fullName: "asc" }],
    select: {
      id: true,
      username: true,
      fullName: true,
      role: true,
      isActive: true,
      canExport: true,
      allCenters: true,
      lockedUntil: true,
      lastLoginAt: true,
      mustChangePassword: true,
      centers: { select: { center: { select: { name: true, sortOrder: true } } } },
      _count: { select: { sessions: { where: { expiresAt: { gt: now } } } } },
    },
  });
  return rows.map((r) => ({
    ...r,
    role: r.role as Role,
    centerNames: r.centers.map((c) => c.center).sort((a, b) => a.sortOrder - b.sortOrder).map((c) => c.name),
    activeSessions: r._count.sessions,
  }));
}

export async function getUserForEdit(id: string) {
  const now = new Date();
  const u = await db.user.findUnique({
    where: { id },
    select: {
      id: true,
      username: true,
      fullName: true,
      role: true,
      isActive: true,
      canExport: true,
      allCenters: true,
      mustChangePassword: true,
      lockedUntil: true,
      failedLoginCount: true,
      lastLoginAt: true,
      createdAt: true,
      centers: { select: { centerId: true } },
      _count: { select: { sessions: { where: { expiresAt: { gt: now } } } } },
    },
  });
  if (!u) return null;
  return { ...u, role: u.role as Role, centerIds: u.centers.map((c) => c.centerId), activeSessions: u._count.sessions };
}

async function assertCentersExist(ids: number[]) {
  if (!ids.length) return;
  const found = await db.center.count({ where: { id: { in: ids } } });
  if (found !== ids.length) throw new UserFacingError("أحد المراكز المختارة غير موجود");
}

/** Create a user with a one-time password. Returns the id and the password to show ONCE. */
export async function createUser(actor: SessionUser, input: CreateUserInput): Promise<{ id: string; tempPassword: string }> {
  const v = normalizeRoleFlags(input);
  if (await db.user.findUnique({ where: { username: v.username }, select: { id: true } })) {
    throw new UserFacingError("اسم المستخدم مستخدم بالفعل");
  }
  await assertCentersExist(v.centerIds);
  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword); // slow on purpose (bcrypt): keep it outside the transaction

  const user = await db.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        username: v.username,
        fullName: v.fullName,
        role: v.role,
        isActive: v.isActive,
        canExport: v.canExport,
        allCenters: v.allCenters,
        mustChangePassword: true,
        passwordHash,
        centers: { create: v.centerIds.map((centerId) => ({ centerId })) },
      },
      select: { id: true },
    });
    await logAudit(
      {
        actorId: actor.id,
        action: "user.create",
        entityType: "User",
        entityId: created.id,
        summary: `إنشاء مستخدم بصلاحية ${ROLE_LABELS[v.role]}`,
        details: { role: v.role, allCenters: v.allCenters, canExport: v.canExport, centerCount: v.centerIds.length, isActive: v.isActive },
      },
      tx,
    );
    return created;
  });
  return { id: user.id, tempPassword };
}

/** Would this change leave no active Super Admin? */
async function wouldRemoveLastSuperAdmin(targetId: string, newRole: Role, newActive: boolean): Promise<boolean> {
  if (newRole === "SUPER_ADMIN" && newActive) return false;
  const others = await db.user.count({ where: { role: "SUPER_ADMIN", isActive: true, id: { not: targetId } } });
  return others === 0;
}

export async function updateUser(actor: SessionUser, input: UpdateUserInput): Promise<{ sessionsEnded: number }> {
  const v = normalizeRoleFlags(input);
  const current = await getUserForEdit(v.id);
  if (!current) throw new UserFacingError("المستخدم غير موجود");

  if (current.id === actor.id && (v.role !== current.role || !v.isActive)) {
    throw new UserFacingError("لا يمكنك تغيير صلاحيتك أو إيقاف حسابك بنفسك");
  }
  if (current.role === "SUPER_ADMIN" && current.isActive && (await wouldRemoveLastSuperAdmin(current.id, v.role, v.isActive))) {
    throw new UserFacingError("لا يمكن إيقاف أو تغيير صلاحية آخر مدير نظام نشط");
  }
  await assertCentersExist(v.centerIds);

  const sameCenters =
    current.centerIds.length === v.centerIds.length && current.centerIds.every((id) => v.centerIds.includes(id));
  const changed: string[] = [];
  if (current.fullName !== v.fullName) changed.push("fullName");
  if (current.role !== v.role) changed.push("role");
  if (current.isActive !== v.isActive) changed.push("isActive");
  if (current.canExport !== v.canExport) changed.push("canExport");
  if (current.allCenters !== v.allCenters) changed.push("allCenters");
  if (!sameCenters) changed.push("centers");
  if (!changed.length) return { sessionsEnded: 0 };

  const securityChange = changed.some((f) => f !== "fullName");
  const data: Prisma.UserUpdateInput = {
    fullName: v.fullName,
    role: v.role,
    isActive: v.isActive,
    canExport: v.canExport,
    allCenters: v.allCenters,
  };

  let sessionsEnded = 0;
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: current.id }, data });
    if (!sameCenters) {
      await tx.userCenter.deleteMany({ where: { userId: current.id } });
      if (v.centerIds.length) await tx.userCenter.createMany({ data: v.centerIds.map((centerId) => ({ userId: current.id, centerId })) });
    }
    if (securityChange) sessionsEnded = (await tx.session.deleteMany({ where: { userId: current.id } })).count;
    await logAudit(
      {
        actorId: actor.id,
        action: "user.update",
        entityType: "User",
        entityId: current.id,
        summary: securityChange ? "تعديل صلاحيات مستخدم" : "تعديل بيانات مستخدم",
        details: { fields: changed, role: v.role, isActive: v.isActive, sessionsEnded },
      },
      tx,
    );
  });
  return { sessionsEnded };
}

/** New one-time password; also unlocks the account and ends its sessions. Not for your own account (use /account). */
export async function resetUserPassword(actor: SessionUser, id: string): Promise<{ tempPassword: string }> {
  if (id === actor.id) throw new UserFacingError("لتغيير كلمة مرورك استخدم صفحة «حسابي»");
  const user = await db.user.findUnique({ where: { id }, select: { id: true } });
  if (!user) throw new UserFacingError("المستخدم غير موجود");
  const tempPassword = generateTempPassword();
  await db.user.update({
    where: { id },
    data: { passwordHash: await hashPassword(tempPassword), mustChangePassword: true, failedLoginCount: 0, lockedUntil: null },
  });
  const sessionsEnded = await endAllSessions(id);
  await logAudit({
    actorId: actor.id,
    action: "user.resetPassword",
    entityType: "User",
    entityId: id,
    summary: "إعادة تعيين كلمة مرور مستخدم",
    details: { sessionsEnded },
  });
  return { tempPassword };
}

export async function endUserSessions(actor: SessionUser, id: string): Promise<number> {
  if (id === actor.id) throw new UserFacingError("لإنهاء جلستك استخدم «تسجيل الخروج»");
  if (!(await db.user.findUnique({ where: { id }, select: { id: true } }))) throw new UserFacingError("المستخدم غير موجود");
  const count = await endAllSessions(id);
  await logAudit({ actorId: actor.id, action: "user.endSessions", entityType: "User", entityId: id, summary: "إنهاء جلسات مستخدم", details: { count } });
  return count;
}

export async function unlockUser(actor: SessionUser, id: string): Promise<void> {
  if (!(await db.user.findUnique({ where: { id }, select: { id: true } }))) throw new UserFacingError("المستخدم غير موجود");
  await db.user.update({ where: { id }, data: { failedLoginCount: 0, lockedUntil: null } });
  await logAudit({ actorId: actor.id, action: "user.unlock", entityType: "User", entityId: id, summary: "إلغاء الإيقاف المؤقت لحساب مستخدم" });
}

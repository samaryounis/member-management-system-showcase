import { before, test } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import type { SessionUser } from "../../src/lib/permissions";
import { passwordSchema } from "../../src/lib/validation/auth";
import { createUserSchema } from "../../src/lib/validation/users";
import { UserFacingError } from "../../src/server/result";
import { createUser, endUserSessions, resetUserPassword, unlockUser, updateUser } from "../../src/server/users/service";
import { db, makeUser, resetDatabase } from "./helpers";

let admin: SessionUser;
let centerA: number;
let centerB: number;

before(async () => {
  await resetDatabase();
  admin = await makeUser("SUPER_ADMIN");
  centerA = (await db.center.create({ data: { name: "ديروط", sortOrder: 1 } })).id;
  centerB = (await db.center.create({ data: { name: "منفلوط", sortOrder: 2 } })).id;
});

function input(extra: Record<string, unknown> = {}) {
  return createUserSchema.parse({ username: "new.user", fullName: "مستخدم جديد", role: "DATA_ENTRY", isActive: "on", centerIds: [centerA], ...extra });
}

async function addSession(userId: string) {
  await db.session.create({ data: { userId, tokenHash: Math.random().toString(36), expiresAt: new Date(Date.now() + 3_600_000) } });
}

const baseUpdate = (u: { id: string }, extra: Record<string, unknown> = {}) => ({
  id: u.id, fullName: "مستخدم جديد", role: "DATA_ENTRY" as const, isActive: true, canExport: false, allCenters: false, centerIds: [centerA], ...extra,
});

test("create: one-time password that meets the policy, must change at first login, centers saved", async () => {
  const { id, tempPassword } = await createUser(admin, input());
  assert.ok(passwordSchema.safeParse(tempPassword).success);
  const u = await db.user.findUniqueOrThrow({ where: { id }, include: { centers: true } });
  assert.equal(u.mustChangePassword, true);
  assert.ok(await bcrypt.compare(tempPassword, u.passwordHash));
  assert.ok(!u.passwordHash.includes(tempPassword));
  assert.deepEqual(u.centers.map((c) => c.centerId), [centerA]);
  assert.equal(u.canExport, false);
});

test("create: duplicate username refused; unknown center refused", async () => {
  await assert.rejects(createUser(admin, input()), /اسم المستخدم مستخدم بالفعل/);
  await assert.rejects(createUser(admin, input({ username: "other.user", centerIds: [999_999] })), /غير موجود/);
});

test("create: role flags are normalized on the server", async () => {
  const { id } = await createUser(admin, input({ username: "entry.export", canExport: "on" }));
  assert.equal((await db.user.findUniqueOrThrow({ where: { id } })).canExport, false); // Data Entry never exports
  const s = await createUser(admin, input({ username: "second.admin", role: "SUPER_ADMIN", allCenters: "" }));
  const sa = await db.user.findUniqueOrThrow({ where: { id: s.id }, include: { centers: true } });
  assert.equal(sa.allCenters, true);
  assert.equal(sa.centers.length, 0);
});

test("self-lockout: a Super Admin can't demote or deactivate themselves", async () => {
  await assert.rejects(updateUser(admin, { ...baseUpdate(admin), role: "ORG_ADMIN", fullName: admin.fullName }), UserFacingError);
  await assert.rejects(updateUser(admin, { ...baseUpdate(admin), role: "SUPER_ADMIN", isActive: false, fullName: admin.fullName }), UserFacingError);
  const r = await updateUser(admin, { ...baseUpdate(admin), role: "SUPER_ADMIN", fullName: "اسم جديد للمدير" });
  assert.equal(r.sessionsEnded, 0); // name-only change keeps sessions
});

test("the last active Super Admin can't be demoted or deactivated by anyone", async () => {
  const second = await makeUser("SUPER_ADMIN");
  // With two active Super Admins, one may demote the other.
  await updateUser(admin, { ...baseUpdate(second), role: "ORG_ADMIN", fullName: second.fullName, allCenters: true, centerIds: [] });
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: second.id } })).role, "ORG_ADMIN");

  // Make `third` the ONLY active Super Admin (admin temporarily inactive), then try to remove it.
  const third = await makeUser("SUPER_ADMIN");
  const others = (await db.user.findMany({ where: { role: "SUPER_ADMIN", isActive: true, id: { not: third.id } }, select: { id: true } })).map((u) => u.id);
  await db.user.updateMany({ where: { id: { in: others } }, data: { isActive: false } });
  try {
    await assert.rejects(updateUser(second, { ...baseUpdate(third), role: "ORG_ADMIN", fullName: third.fullName }), /آخر مدير نظام/);
    await assert.rejects(
      updateUser(second, { ...baseUpdate(third), role: "SUPER_ADMIN", isActive: false, fullName: third.fullName }),
      /آخر مدير نظام/,
    );
  } finally {
    await db.user.updateMany({ where: { id: { in: others } }, data: { isActive: true } });
  }
});

test("role / scope / active changes end the user's sessions; name-only changes don't", async () => {
  const { id } = await createUser(admin, input({ username: "scoped.user" }));
  await addSession(id);
  await addSession(id);
  assert.equal((await updateUser(admin, baseUpdate({ id }, { fullName: "اسم معدل" }))).sessionsEnded, 0);
  assert.equal((await updateUser(admin, baseUpdate({ id }, { fullName: "اسم معدل", centerIds: [centerA, centerB] }))).sessionsEnded, 2);
  const u = await db.user.findUniqueOrThrow({ where: { id }, include: { centers: true } });
  assert.deepEqual(u.centers.map((c) => c.centerId).sort(), [centerA, centerB].sort());
  await addSession(id);
  assert.equal((await updateUser(admin, baseUpdate({ id }, { fullName: "اسم معدل", centerIds: [centerA, centerB], isActive: false }))).sessionsEnded, 1);
});

test("reset password: new one-time password, unlocks, ends sessions; not for your own account", async () => {
  const { id } = await createUser(admin, input({ username: "locked.user" }));
  await db.user.update({ where: { id }, data: { lockedUntil: new Date(Date.now() + 600_000), failedLoginCount: 3, mustChangePassword: false } });
  await addSession(id);
  const { tempPassword } = await resetUserPassword(admin, id);
  const u = await db.user.findUniqueOrThrow({ where: { id } });
  assert.equal(u.lockedUntil, null);
  assert.equal(u.failedLoginCount, 0);
  assert.equal(u.mustChangePassword, true);
  assert.ok(await bcrypt.compare(tempPassword, u.passwordHash));
  assert.equal(await db.session.count({ where: { userId: id } }), 0);
  await assert.rejects(resetUserPassword(admin, admin.id), UserFacingError);
});

test("end sessions and unlock", async () => {
  const { id } = await createUser(admin, input({ username: "busy.user" }));
  await addSession(id);
  await addSession(id);
  assert.equal(await endUserSessions(admin, id), 2);
  await assert.rejects(endUserSessions(admin, admin.id), UserFacingError);
  await db.user.update({ where: { id }, data: { lockedUntil: new Date(Date.now() + 600_000) } });
  await unlockUser(admin, id);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id } })).lockedUntil, null);
});

test("audit: user changes are logged with field names, never passwords", async () => {
  const rows = await db.auditLog.findMany({ where: { action: { startsWith: "user." } } });
  const actions = new Set(rows.map((r) => r.action));
  for (const a of ["user.create", "user.update", "user.resetPassword", "user.endSessions", "user.unlock"]) assert.ok(actions.has(a), a);
  const update = rows.find((r) => r.action === "user.update" && JSON.stringify(r.details).includes("centers"));
  assert.ok(update, "update lists the changed fields");
  const text = JSON.stringify(rows.map((r) => [r.summary, r.details]));
  assert.doesNotMatch(text, /[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}/, "no temporary password in the audit log");
});

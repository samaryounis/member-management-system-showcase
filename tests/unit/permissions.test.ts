import { test } from "node:test";
import assert from "node:assert/strict";
import { navForUser } from "../../src/lib/navigation";
import {
  activityScopeWhere,
  canExport,
  hasPermission,
  isInScope,
  memberScopeWhere,
  PERMISSIONS,
  ROLES,
  type Permission,
  type Role,
  type SessionUser,
} from "../../src/lib/permissions";

/**
 * SPEC §4 written out independently of src/lib/permissions.ts.
 * Columns: SUPER_ADMIN, ORG_ADMIN, DATA_ENTRY, READ_ONLY. (export.run for ORG_ADMIN = with canExport on.)
 */
const EXPECTED: Record<Permission, [boolean, boolean, boolean, boolean]> = {
  "dashboard.view": [true, true, true, true],
  "member.view": [true, true, true, true],
  "member.viewPhone": [true, true, true, false],
  "member.viewNotes": [true, true, true, false],
  "member.viewIdCard": [true, true, true, false],
  "member.viewIdCardImages": [true, true, false, false],
  "member.viewFee": [true, true, false, false],
  "nationalId.reveal": [true, true, false, false],
  "nationalId.search": [true, true, true, false],
  "member.write": [true, true, true, false],
  "member.setStatus": [true, true, false, false],
  "member.viewChangeLog": [true, true, false, false],
  "activity.view": [true, true, true, true],
  "activity.manage": [true, true, false, false],
  "attendance.manage": [true, true, true, false],
  "correction.create": [true, true, true, false],
  "correction.handle": [true, true, false, false],
  "report.view": [true, true, false, false],
  "import.run": [true, true, false, false],
  "export.run": [true, true, false, false],
  "settings.manage": [true, false, false, false],
  "users.manage": [true, false, false, false],
  "audit.view": [true, false, false, false],
};

function user(role: Role, extra: Partial<SessionUser> = {}): SessionUser {
  return { id: "u", username: "u", fullName: "u", role, canExport: true, allCenters: false, centerIds: [], mustChangePassword: false, ...extra };
}

test("the expected table covers every permission", () => {
  assert.deepEqual(Object.keys(EXPECTED).sort(), [...PERMISSIONS].sort());
});

for (const [i, role] of ROLES.entries()) {
  test(`permission matrix: ${role}`, () => {
    for (const p of PERMISSIONS) {
      assert.equal(hasPermission(user(role), p), EXPECTED[p][i], `${role} / ${p}`);
    }
  });
}

test("export: Super Admin always, Org Admin only with canExport, others never", () => {
  assert.equal(canExport(user("SUPER_ADMIN", { canExport: false })), true);
  assert.equal(canExport(user("ORG_ADMIN", { canExport: true })), true);
  assert.equal(canExport(user("ORG_ADMIN", { canExport: false })), false);
  assert.equal(hasPermission(user("ORG_ADMIN", { canExport: false }), "export.run"), false);
  assert.equal(canExport(user("DATA_ENTRY", { canExport: true })), false);
  assert.equal(canExport(user("READ_ONLY", { canExport: true })), false);
});

test("member scope: all / assigned centers / none (deny by default)", () => {
  assert.deepEqual(memberScopeWhere(user("SUPER_ADMIN")), {}); // Super Admin ignores allCenters
  assert.deepEqual(memberScopeWhere(user("ORG_ADMIN", { allCenters: true })), {});
  assert.deepEqual(memberScopeWhere(user("DATA_ENTRY", { centerIds: [2, 4] })), { centerId: { in: [2, 4] } });
  assert.deepEqual(memberScopeWhere(user("READ_ONLY", { centerIds: [] })), { id: { in: [] } });
  assert.deepEqual(memberScopeWhere(user("ORG_ADMIN", { allCenters: false, centerIds: [] })), { id: { in: [] } });
});

test("activity scope: own centers + governorate-wide; nothing without centers", () => {
  assert.deepEqual(activityScopeWhere(user("ORG_ADMIN", { allCenters: true })), {});
  assert.deepEqual(activityScopeWhere(user("DATA_ENTRY", { centerIds: [2] })), { OR: [{ centerId: null }, { centerId: { in: [2] } }] });
  assert.deepEqual(activityScopeWhere(user("DATA_ENTRY", { centerIds: [] })), { id: { in: [] } });
});

test("isInScope", () => {
  assert.equal(isInScope(user("SUPER_ADMIN"), 9), true);
  // null = أمانة المحافظة (no center): only users who see all centers
  assert.equal(isInScope(user("SUPER_ADMIN"), null), true);
  assert.equal(isInScope(user("READ_ONLY", { allCenters: true }), null), true);
  assert.equal(isInScope(user("DATA_ENTRY", { centerIds: [2] }), null), false);
  assert.equal(isInScope(user("ORG_ADMIN", { allCenters: true }), 9), true);
  assert.equal(isInScope(user("DATA_ENTRY", { centerIds: [2] }), 2), true);
  assert.equal(isInScope(user("DATA_ENTRY", { centerIds: [2] }), 4), false); // ديروط user, منفلوط member
  assert.equal(isInScope(user("READ_ONLY", { centerIds: [] }), 2), false);
});

test("returned scope arrays are copies (callers can't change the session user)", () => {
  const u = user("DATA_ENTRY", { centerIds: [2] });
  const where = memberScopeWhere(u) as { centerId: { in: number[] } };
  where.centerId.in.push(99);
  assert.deepEqual(u.centerIds, [2]);
});

test("menu shows only allowed items per role", () => {
  const hrefs = (role: Role, extra: Partial<SessionUser> = {}) =>
    navForUser(user(role, extra)).flatMap((s) => s.items.map((i) => i.href));

  assert.deepEqual(hrefs("READ_ONLY"), ["/", "/members", "/search", "/browse", "/activities"]);
  assert.deepEqual(hrefs("DATA_ENTRY"), ["/", "/members", "/search", "/browse", "/activities"]);
  assert.deepEqual(hrefs("ORG_ADMIN"), ["/", "/members", "/search", "/browse", "/activities", "/reports", "/import", "/corrections"]);
  const admin = hrefs("SUPER_ADMIN");
  for (const h of ["/settings/centers", "/settings/villages", "/settings/origins", "/settings/positions", "/settings/committees", "/settings/committee-roles", "/users", "/audit"]) {
    assert.ok(admin.includes(h), h);
  }
  assert.equal(admin.length, 16);
});

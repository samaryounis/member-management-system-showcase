import { test } from "node:test";
import assert from "node:assert/strict";
import { auditActionLabel, auditDetailPairs } from "../../src/lib/audit-labels";
import { makeDate, parseIsoDate, startOfCairoDay } from "../../src/lib/dates";
import { structureNameSchema, createStructureSchema } from "../../src/lib/validation/structure";
import { createUserSchema, normalizeRoleFlags, userFormToObject } from "../../src/lib/validation/users";
import { passwordSchema } from "../../src/lib/validation/auth";
import { generateTempPassword } from "../../src/server/users/temp-password";

test("startOfCairoDay: winter UTC+2 and summer UTC+3", () => {
  assert.equal(startOfCairoDay(makeDate(2026, 12, 9)!).toISOString(), "2026-12-08T22:00:00.000Z");
  assert.equal(startOfCairoDay(makeDate(2026, 7, 15)!).toISOString(), "2026-07-14T21:00:00.000Z");
});

test("parseIsoDate", () => {
  assert.equal(parseIsoDate("2026-02-28")?.toISOString().slice(0, 10), "2026-02-28");
  assert.equal(parseIsoDate("2026-02-30"), null);
  assert.equal(parseIsoDate("28/02/2026"), null);
  assert.equal(parseIsoDate(undefined), null);
});

test("structure names: spaces tidied, length and characters checked", () => {
  assert.equal(structureNameSchema.parse("  قرية   تجريبية  ١ "), "قرية تجريبية ١");
  assert.equal(structureNameSchema.parse("قسم أول (المدينة)"), "قسم أول (المدينة)");
  assert.equal(structureNameSchema.parse(String.fromCharCode(0x200f) + "قرية س"), "قرية س", "pasted with an invisible direction mark");
  assert.ok(!structureNameSchema.safeParse("ا").success);
  assert.ok(!structureNameSchema.safeParse("<script>").success);
  assert.ok(!structureNameSchema.safeParse("x".repeat(61)).success);
  assert.ok(!createStructureSchema.safeParse({ kind: "village", name: "قرية جديدة" }).success, "village needs a center");
  assert.ok(createStructureSchema.safeParse({ kind: "center", name: "مركز جديد" }).success);
});

test("normalizeRoleFlags: flags that don't apply to the role are cleared", () => {
  const base = { canExport: true, allCenters: false, centerIds: [3, 3, 5] };
  assert.deepEqual(normalizeRoleFlags({ role: "SUPER_ADMIN" as const, ...base }), { role: "SUPER_ADMIN", canExport: true, allCenters: true, centerIds: [] });
  assert.deepEqual(normalizeRoleFlags({ role: "ORG_ADMIN" as const, ...base }), { role: "ORG_ADMIN", canExport: true, allCenters: false, centerIds: [3, 5] });
  assert.equal(normalizeRoleFlags({ role: "DATA_ENTRY" as const, ...base }).canExport, false);
  assert.equal(normalizeRoleFlags({ role: "READ_ONLY" as const, ...base }).canExport, false);
  assert.deepEqual(normalizeRoleFlags({ role: "DATA_ENTRY" as const, canExport: false, allCenters: true, centerIds: [1] }).centerIds, []);
});

test("user form: checkboxes and repeated center ids are read correctly", () => {
  const fd = new FormData();
  fd.set("username", " New.User ");
  fd.set("fullName", "  مستخدم   جديد ");
  fd.set("role", "DATA_ENTRY");
  fd.set("isActive", "on");
  fd.append("centerIds", "2");
  fd.append("centerIds", "4");
  const v = createUserSchema.parse(userFormToObject(fd));
  assert.equal(v.username, "new.user");
  assert.equal(v.fullName, "مستخدم جديد");
  assert.equal(v.isActive, true);
  assert.equal(v.canExport, false);
  assert.deepEqual(v.centerIds, [2, 4]);
  fd.set("role", "GOD_MODE");
  assert.ok(!createUserSchema.safeParse(userFormToObject(fd)).success);
});

test("temporary passwords: policy-valid, no look-alike characters, unique", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 300; i++) {
    const p = generateTempPassword();
    assert.match(p, /^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
    assert.doesNotMatch(p, /[01OoIl]/);
    assert.ok(passwordSchema.safeParse(p).success, p);
    seen.add(p);
  }
  assert.equal(seen.size, 300);
});

test("audit labels and detail pairs", () => {
  assert.equal(auditActionLabel("auth.login"), "تسجيل دخول");
  assert.equal(auditActionLabel("unknown.action"), "unknown.action");
  assert.deepEqual(auditDetailPairs({ fields: ["role", "centers"], isActive: false }), [["الحقول", "role، centers"], ["نشط", "لا"]]);
  assert.deepEqual(auditDetailPairs(null), []);
});

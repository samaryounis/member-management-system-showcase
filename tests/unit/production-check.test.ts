import { test } from "node:test";
import assert from "node:assert/strict";
import { checkEnvSettings, databaseNameOf, driveOf } from "../../src/lib/production-check";

const ROOT = "C:\\members-prod";
const SECRET_DB_PASSWORD = "Db-Secret-Pass-77";
const GOOD = {
  DATABASE_URL: `postgresql://members_app:${SECRET_DB_PASSWORD}@localhost:5432/asyut_members?schema=public`,
  TEST_DATABASE_URL: "",
  BACKUP_PASSWORD: "Aa1!long-enough-backup-pw",
  BACKUP_DIR: "backups",
  BACKUP_EXTERNAL_DIR: "E:/members-backups",
  SEED_ADMIN_USERNAME: "admin",
  SEED_ADMIN_PASSWORD: "",
  SEED_DEMO_PASSWORD: "",
};
const failing = (env: Record<string, string | undefined>) => checkEnvSettings(env, ROOT).filter((r) => !r.ok).map((r) => r.name);

test("a correct production .env passes every rule", () => {
  assert.deepEqual(failing(GOOD), []);
});

test("no detail ever shows a value from .env", () => {
  const bad = { ...GOOD, BACKUP_PASSWORD: "short-pw-123", SEED_ADMIN_PASSWORD: "Seed-Pass-123", TEST_DATABASE_URL: "postgresql://u:TestPw-9@x/members_test" };
  const text = JSON.stringify([...checkEnvSettings(bad, ROOT), ...checkEnvSettings(GOOD, ROOT)]);
  for (const v of [SECRET_DB_PASSWORD, "short-pw-123", "Seed-Pass-123", "TestPw-9", GOOD.BACKUP_PASSWORD, "asyut_members"]) assert.ok(!text.includes(v), v);
});

test("BACKUP_PASSWORD: at least 20, English letters/digits/symbols, no spaces", () => {
  assert.deepEqual(failing({ ...GOOD, BACKUP_PASSWORD: "x".repeat(19) }), ["BACKUP_PASSWORD"]);
  assert.deepEqual(failing({ ...GOOD, BACKUP_PASSWORD: undefined }), ["BACKUP_PASSWORD"]);
  assert.deepEqual(failing({ ...GOOD, BACKUP_PASSWORD: "has a space in it 12345" }), ["BACKUP_PASSWORD"]);
  assert.deepEqual(failing({ ...GOOD, BACKUP_PASSWORD: "كلمة-سر-عربية-طويلة-جدا-2026" }), ["BACKUP_PASSWORD"]);
});

test("any SEED_ password fails; the seed username alone does not", () => {
  assert.deepEqual(failing({ ...GOOD, SEED_DEMO_PASSWORD: "Demo-pass-123" }), ["no SEED_ passwords"]);
  assert.deepEqual(failing({ ...GOOD, SEED_ADMIN_PASSWORD: "  " }), []);
});

test("DATABASE_URL: not CHANGE_ME, not the development name, not a test database", () => {
  const url = (name: string, pw = "pw") => `postgresql://members_app:${pw}@localhost:5432/${name}`;
  assert.deepEqual(failing({ ...GOOD, DATABASE_URL: url("asyut_members", "CHANGE_ME") }), ["DATABASE_URL"]);
  assert.deepEqual(failing({ ...GOOD, DATABASE_URL: url("members_db") }), ["DATABASE_URL"]);
  assert.deepEqual(failing({ ...GOOD, DATABASE_URL: url("members_test") }), ["DATABASE_URL"]);
  assert.deepEqual(failing({ ...GOOD, DATABASE_URL: url("asyut_restore_test") }), ["DATABASE_URL"]);
  assert.deepEqual(failing({ ...GOOD, DATABASE_URL: url("Bad-Name") }), ["DATABASE_URL"]);
  assert.deepEqual(failing({ ...GOOD, DATABASE_URL: "" }), ["DATABASE_URL"]);
  assert.deepEqual(failing({ ...GOOD, DATABASE_URL: "mysql://u:p@h/db" }), ["DATABASE_URL"]);
});

test("TEST_DATABASE_URL must be empty", () => {
  assert.deepEqual(failing({ ...GOOD, TEST_DATABASE_URL: "postgresql://u:p@localhost/members_test" }), ["TEST_DATABASE_URL empty"]);
  assert.deepEqual(failing({ ...GOOD, TEST_DATABASE_URL: undefined }), []);
});

test("BACKUP_EXTERNAL_DIR: set, a full path, another drive than BACKUP_DIR", () => {
  assert.deepEqual(failing({ ...GOOD, BACKUP_EXTERNAL_DIR: "" }), ["BACKUP_EXTERNAL_DIR"]);
  assert.deepEqual(failing({ ...GOOD, BACKUP_EXTERNAL_DIR: "external" }), ["BACKUP_EXTERNAL_DIR"]);
  assert.deepEqual(failing({ ...GOOD, BACKUP_EXTERNAL_DIR: "c:/other-folder" }), ["BACKUP_EXTERNAL_DIR"], "relative BACKUP_DIR is on C: with the project");
  assert.deepEqual(failing({ ...GOOD, BACKUP_DIR: "E:\\local", BACKUP_EXTERNAL_DIR: "e:/members-backups" }), ["BACKUP_EXTERNAL_DIR"]);
  assert.deepEqual(failing({ ...GOOD, BACKUP_DIR: "D:/backups", BACKUP_EXTERNAL_DIR: "\\\\nas\\share\\members" }), []);
  assert.deepEqual(failing({ ...GOOD, BACKUP_DIR: undefined }), []);
});

test("helpers", () => {
  assert.equal(databaseNameOf("postgresql://u:p@h:5432/asyut_members?schema=public"), "asyut_members");
  assert.equal(databaseNameOf("not a url"), null);
  assert.equal(driveOf("backups", ROOT), "c:\\");
  assert.equal(driveOf("E:/x", ROOT), "e:\\");
});

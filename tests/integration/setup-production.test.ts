import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { verifyPassword } from "../../src/server/credentials";
import { checkKeys } from "../../src/server/key-check";
import { checkEnvironment, checkUsername, nonEmptyTables, runProductionSetup, SetupError } from "../../src/server/setup/production";
import { CENTERS, PARTY_POSITIONS, SECRETARIATS } from "../../prisma/data/party-lists";
import { db, makeOrigins, resetDatabase } from "./helpers";

const PASSWORD = "Strong-setup-pass-2026";

/** resetDatabase() empties the lists the migrations insert; a migrated new database has them. */
async function freshMigratedDatabase() {
  await resetDatabase();
  await makeOrigins();
  await db.committeeRole.createMany({ data: ["أمين أمانة", "أمين مساعد", "عضو هيئة مكتب", "عضو"].map((name, i) => ({ name, sortOrder: i + 1 })) });
}

beforeEach(freshMigratedDatabase);

test("sets up the empty system: real structure, one Super Admin, key check, one audit row", async () => {
  const counts = await runProductionSetup(db, { username: "Office.Head", password: PASSWORD });
  assert.equal(counts.centers, CENTERS.length);
  assert.equal(counts.centers, 13);
  assert.equal(counts.secretariats, SECRETARIATS.length);
  assert.equal(counts.secretariats, 45);
  assert.equal(counts.positions, PARTY_POSITIONS.length);
  assert.equal(counts.villages, 0);
  assert.equal(counts.members, 0);
  assert.equal(counts.users, 1);
  assert.equal(counts.keyChecks, 3);
  assert.equal(counts.secretariatRoles, 4);

  const centers = await db.center.findMany({ orderBy: { sortOrder: "asc" }, select: { name: true } });
  assert.deepEqual(centers.map((c) => c.name), [...CENTERS]);
  const head = await db.committee.findFirstOrThrow({ where: { sortOrder: 1 } });
  assert.equal(head.centerLevelName, "أمانة المركز");

  const users = await db.user.findMany();
  assert.equal(users.length, 1);
  const admin = users[0]!;
  assert.equal(admin.username, "office.head");
  assert.equal(admin.role, "SUPER_ADMIN");
  assert.equal(admin.allCenters, true);
  assert.equal(admin.mustChangePassword, true);
  assert.ok(await verifyPassword(PASSWORD, admin.passwordHash));

  assert.deepEqual(await checkKeys(db), { status: "ok" });
  const audit = await db.auditLog.findMany();
  assert.equal(audit.length, 1);
  assert.equal(audit[0]!.action, "system.setup");
  assert.equal(audit[0]!.actorId, admin.id);
  assert.ok(!JSON.stringify({ ...audit[0], id: String(audit[0]!.id) }).includes(PASSWORD));
  assert.equal(await db.activity.count(), 0);
});

test("refuses a second run: nothing is added", async () => {
  await runProductionSetup(db, { username: "office.head", password: PASSWORD });
  await assert.rejects(runProductionSetup(db, { username: "another.head", password: PASSWORD }), (e) => e instanceof SetupError && /not empty/.test(e.message));
  assert.equal(await db.user.count(), 1);
  assert.equal(await db.center.count(), 13);
});

test("refuses a database that holds anything, and names the table", async () => {
  await db.center.create({ data: { name: "مركز قديم", sortOrder: 1 } });
  assert.deepEqual(await nonEmptyTables(db), ["Center"]);
  await assert.rejects(runProductionSetup(db, { username: "office.head", password: PASSWORD }), /Center/);
  assert.equal(await db.user.count(), 0);
  assert.equal(await db.keyCheck.count(), 0);
});

test("refuses a database the migrations did not fill", async () => {
  await resetDatabase();
  await assert.rejects(runProductionSetup(db, { username: "office.head", password: PASSWORD }), /migrations/);
  assert.equal(await db.center.count(), 0);
});

test("usernames: required, valid, never a guessable one like admin", () => {
  assert.throws(() => checkUsername(undefined), SetupError);
  assert.throws(() => checkUsername("ab"), SetupError);
  assert.throws(() => checkUsername("مدير"), SetupError);
  for (const name of ["admin", "Admin", "ADMINISTRATOR", "root", "postgres"]) assert.throws(() => checkUsername(name), /guess/);
  assert.equal(checkUsername("Office.Head"), "office.head");
});

test("weak passwords are refused before anything is written", async () => {
  for (const password of ["short1", "onlyletterslong", "1234567890123", " Leading-space-12"]) {
    await assert.rejects(runProductionSetup(db, { username: "office.head", password }), SetupError);
  }
  assert.equal(await db.user.count(), 0);
  assert.equal(await db.center.count(), 0);
});

test("environment: production only, valid keys, empty image folders", () => {
  const env = process.env as Record<string, string | undefined>; // NODE_ENV is typed read-only
  const saved = { ...env };
  const photos = process.env.PHOTO_DIR!;
  try {
    env.NODE_ENV = "development";
    assert.throws(() => checkEnvironment(), /NODE_ENV/);
    env.NODE_ENV = "production";
    rmSync(photos, { recursive: true, force: true });
    rmSync(process.env.ID_CARD_DIR!, { recursive: true, force: true });
    checkEnvironment(); // folders that don't exist yet are empty

    mkdirSync(photos, { recursive: true });
    writeFileSync(path.join(photos, "left-over.webp"), "x");
    assert.throws(() => checkEnvironment(), /PHOTO_DIR/);
    rmSync(photos, { recursive: true, force: true });

    process.env.ID_CARD_IMAGE_KEY = process.env.NATIONAL_ID_KEY;
    assert.throws(() => checkEnvironment(), /ID_CARD_IMAGE_KEY/);
    process.env.ID_CARD_IMAGE_KEY = "";
    assert.throws(() => checkEnvironment(), /ID_CARD_IMAGE_KEY/);
    process.env.ID_CARD_IMAGE_KEY = randomBytes(16).toString("base64");
    assert.throws(() => checkEnvironment(), /32/);
  } finally {
    for (const k of ["NODE_ENV", "ID_CARD_IMAGE_KEY"]) env[k] = saved[k];
    rmSync(photos, { recursive: true, force: true });
  }
});

/**
 * Is this PC ready for real data? (IMPLEMENTATION_PLAN Phase 12 C)
 *
 *   npm run check:production
 *
 * Prints one OK / FAIL line per item and NO secret value (no key, password or connection string). Exit code 1 if anything
 * fails. Read-only: it changes nothing, also not in the database.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { envKeys } from "../src/lib/key-check";
import { checkEnvSettings, databaseNameOf, type CheckResult } from "../src/lib/production-check";
import { checkKeys, describeKeyCheck } from "../src/server/key-check";

const ROOT = path.resolve(__dirname, "..");
const results: CheckResult[] = [];
const add = (name: string, ok: boolean, detail: string) => results.push({ name, ok, detail });

function keysCheck() {
  try {
    envKeys();
    add("encryption keys", true, "the three keys are set, 32 bytes each, all different");
  } catch (e) {
    add("encryption keys", false, e instanceof Error ? e.message : "not valid"); // names the key, never its value
  }
}

function systemCheck() {
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, "scripts", "check-production-system.ps1")], { encoding: "utf8" });
  const found = new Map((r.stdout ?? "").split(/\r?\n/).map((l) => l.trim().split("=") as [string, string]).filter((p) => p.length === 2));
  const yes = (k: string) => found.get(k) === "yes";
  add("7-Zip", yes("sevenZip"), yes("sevenZip") ? "found" : "not found (docs/SETUP.md: install 7-Zip, or set SEVEN_ZIP)");
  const pg = ["pg_dump", "pg_restore", "psql"].filter((t) => !yes(t));
  add("PostgreSQL tools", pg.length === 0, pg.length ? `not found: ${pg.join(", ")} (set PG_BIN)` : "pg_dump, pg_restore and psql found");
  add("backup task", yes("backupTask"), yes("backupTask") ? "registered" : "not registered (scripts/install-backup-task.ps1, as administrator)");
  add("app task", yes("appTask"), yes("appTask") ? "registered" : "not registered (scripts/install-app-task.ps1, as administrator)");
}

function buildCheck() {
  const ok = existsSync(path.join(ROOT, ".next", "BUILD_ID"));
  add("production build", ok, ok ? "present" : "missing: run npm run build");
}

async function databaseCheck() {
  const name = databaseNameOf(process.env.DATABASE_URL ?? "");
  const db = new PrismaClient({ log: [], errorFormat: "minimal" });
  try {
    await db.$queryRaw`SELECT 1`;
  } catch {
    add("database", false, "cannot connect (is PostgreSQL running? is DATABASE_URL right?)");
    await db.$disconnect();
    return;
  }
  try {
    try {
      const keys = await checkKeys(db);
      add("key check", keys.status === "ok", keys.status === "ok" ? "the keys in .env are this database's keys" : describeKeyCheck(keys));
    } catch {
      add("key check", false, "could not be read (keys not valid, or the database is not set up: npm run setup:production)");
    }
    const role = await db.$queryRaw<{ rolcreatedb: boolean; rolsuper: boolean }[]>`
      SELECT rolcreatedb, rolsuper FROM pg_roles WHERE rolname = current_user`;
    const r = role[0];
    add("app database user", !!r && !r.rolcreatedb && !r.rolsuper, !r ? "not found" : r.rolsuper ? "is a superuser: use members_app" : r.rolcreatedb ? "may create databases: ALTER ROLE members_app NOCREATEDB (as postgres)" : "may not create databases");
    const testDb = `${name}_restore_test`;
    const exists = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_database WHERE datname = ${testDb}`;
    const ok = Number(exists[0]!.n) === 1;
    add("restore-test database", ok, ok ? `${testDb} exists` : `${testDb} is missing (scripts/db/create-db.sql)`);
  } finally {
    await db.$disconnect();
  }
}

async function main() {
  keysCheck();
  results.push(...checkEnvSettings(process.env, ROOT));
  systemCheck();
  buildCheck();
  await databaseCheck();

  for (const r of results) console.log(`${r.ok ? "OK  " : "FAIL"}  ${r.name}: ${r.detail}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(failed ? `${failed} CHECK(S) FAILED: not ready for real data.` : "ALL CHECKS PASSED. Next: a backup and npm run restore:test.");
  if (failed) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(`check:production stopped (${e instanceof Error ? e.name : "error"})`); // a message could hold the connection string
  process.exitCode = 1;
});

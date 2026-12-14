/**
 * Phase 12 A–C for real (IMPLEMENTATION_PLAN Phase 12 E), on a scratch database of its own: the setup command's refusals, an
 * EMPTY production system made by the setup service, check:production on it, the start-up key check on the built app, and a
 * backup → restore test of the empty system (the key check must catch a wrong key even with no member and no image).
 *
 *   npm run build        (or NEXT_DIST_DIR=.next-test npm run build, then the same NEXT_DIST_DIR here)
 *   npm run test:production
 *
 * Development PC only: it creates and drops members_e2e_prod and members_e2e_prod_restore_test (the dev app user may create
 * databases). Needs 7-Zip. Your database, folders, BACKUP_DIR, external drive and BACKUP_PASSWORD are not touched.
 */
import { execSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { runProductionSetup } from "../../src/server/setup/production";

const SCRATCH = "members_e2e_prod";
const RESTORE_DB = `${SCRATCH}_restore_test`;
const PORT = 3111;
const ROOT = mkdtempSync(path.join(tmpdir(), "members-prod-test-"));
const EMPTY_PHOTOS = path.join(ROOT, "photos");
const EMPTY_CARDS = path.join(ROOT, "id-cards");
const BACKUPS = path.join(ROOT, "backups");
const EXTERNAL = path.join(ROOT, "external");
const BACKUP_PASSWORD = `Bb2!${randomBytes(18).toString("base64url")}`;
const ADMIN_PASSWORD = `Setup-${randomBytes(6).toString("hex")}-7`;
const newKey = () => randomBytes(32).toString("base64");

const devDb = new PrismaClient({ log: [], errorFormat: "minimal" });
const urlFor = (name: string) => {
  const u = new URL(process.env.DATABASE_URL!);
  u.pathname = `/${name}`;
  return u.toString();
};
const SCRATCH_URL = urlFor(SCRATCH);
let scratch: PrismaClient | null = null;

let failures = 0;
let everything = "";
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `\n${detail.slice(0, 1500)}`}`);
}

/** A node script of this project, like npm would run it, with a non-console stdin. */
function node(script: string, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, ["--conditions=react-server", "--env-file=.env", "--import", "tsx", script, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const out = `${r.stdout}${r.stderr}`;
  everything += out;
  return { code: r.status, out };
}

function powershell(script: string, args: string[] = [], env: Record<string, string> = {}) {
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", `scripts/${script}`, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  const out = `${r.stdout}${r.stderr}`;
  everything += out;
  return { code: r.status, out };
}

/** Start the built app; wait until it answers or exits. */
async function startApp(env: Record<string, string>): Promise<{ code: number | null; http: number; out: string; stop: () => void }> {
  const child: ChildProcess = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "localhost", "-p", String(PORT)], {
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout!.on("data", (d) => (out += d));
  child.stderr!.on("data", (d) => (out += d));
  let code: number | null = null;
  let exited = false;
  child.on("exit", (c) => {
    exited = true;
    code = c;
  });
  let http = 0;
  for (let i = 0; i < 60 && !exited && !http; i++) {
    await new Promise((r) => setTimeout(r, 500));
    http = await fetch(`http://localhost:${PORT}/login`).then((r) => r.status, () => 0);
  }
  await new Promise((r) => setTimeout(r, 1500)); // a failing background check would stop it now
  return {
    get code() {
      return code;
    },
    http,
    get out() {
      everything += out;
      return out;
    },
    stop: () => {
      if (!exited) child.kill();
    },
  };
}

async function dropScratch() {
  for (const name of [SCRATCH, RESTORE_DB]) await devDb.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
}

async function main() {
  const dev = await devDb.$queryRaw<{ rolcreatedb: boolean }[]>`SELECT rolcreatedb FROM pg_roles WHERE rolname = current_user`;
  if (!dev[0]?.rolcreatedb) throw new Error("needs a development PC: the app user may not create databases");
  for (const d of [EMPTY_PHOTOS, EMPTY_CARDS, BACKUPS, EXTERNAL]) mkdirSync(d);
  await dropScratch();
  for (const name of [SCRATCH, RESTORE_DB]) await devDb.$executeRawUnsafe(`CREATE DATABASE "${name}"`); // fixed names above
  const folders = { PHOTO_DIR: EMPTY_PHOTOS, ID_CARD_DIR: EMPTY_CARDS };

  // -- A. setup command: refusals, nothing written -------------------------------------------------------------------
  const setup = (args: string[], env: Record<string, string>) => node("scripts/setup-production.ts", args, env);
  check("setup: no username refused", /Give the Super Admin username/.test(setup([], {}).out));
  check("setup: «admin» refused", /too easy to guess/.test(setup(["admin"], {}).out));
  check("setup: refused outside production", /NODE_ENV is not "production"/.test(setup(["office.head"], { NODE_ENV: "development" }).out));
  const busy = setup(["office.head"], { NODE_ENV: "production", ...folders });
  check("setup: refused on a database that holds data (the dev one), naming the tables", busy.code === 1 && /not empty \(User, Member/.test(busy.out), busy.out);
  const noConsole = setup(["office.head"], { NODE_ENV: "production", DATABASE_URL: SCRATCH_URL, ...folders });
  check("setup: on an empty database without a console it stops at the password prompt", noConsole.code === 1 && /PowerShell window/.test(noConsole.out), noConsole.out);

  execSync("npx prisma migrate deploy", { stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, DATABASE_URL: SCRATCH_URL, PRISMA_HIDE_UPDATE_MESSAGE: "1" } });
  scratch = new PrismaClient({ datasourceUrl: SCRATCH_URL, log: [], errorFormat: "minimal" });
  check("setup: the refused runs wrote nothing", (await scratch.user.count()) === 0 && (await scratch.center.count()) === 0);

  // -- B. the empty system, made by the setup service ----------------------------------------------------------------
  const counts = await runProductionSetup(scratch, { username: "office.head", password: ADMIN_PASSWORD });
  check("empty system: 13 centers, 45 secretariats, 1 user, no member, no village, 3 key checks",
    counts.centers === 13 && counts.secretariats === 45 && counts.users === 1 && counts.members === 0 && counts.villages === 0 && counts.keyChecks === 3, JSON.stringify(counts));

  // -- C. check:production on it -------------------------------------------------------------------------------------
  const prod = node("scripts/check-production.ts", [], { DATABASE_URL: SCRATCH_URL, BACKUP_PASSWORD, BACKUP_EXTERNAL_DIR: "Q:/members-backups", BACKUP_DIR: "backups", TEST_DATABASE_URL: "", SEED_ADMIN_PASSWORD: "", SEED_DEMO_PASSWORD: "" });
  check("check:production: key check, restore-test database, .env rules OK", ["key check", "restore-test database", "DATABASE_URL", "BACKUP_PASSWORD", "BACKUP_EXTERNAL_DIR", "no SEED_ passwords", "encryption keys"].every((n) => prod.out.includes(`OK    ${n}:`)), prod.out);
  check("check:production: a user who may create databases fails it (dev PC)", prod.code === 1 && prod.out.includes("FAIL  app database user"), prod.out);
  const wrongKeyCheck = node("scripts/check-production.ts", [], { DATABASE_URL: SCRATCH_URL, ID_CARD_IMAGE_KEY: newKey() });
  check("check:production: another ID_CARD_IMAGE_KEY fails the key check", /FAIL  key check: .*ID_CARD_IMAGE_KEY/.test(wrongKeyCheck.out), wrongKeyCheck.out);

  // -- D. start-up key check on the built app ------------------------------------------------------------------------
  const scenario = async (name: string, env: Record<string, string>, expect: (r: { code: number | null; http: number; out: string }) => boolean) => {
    const r = await startApp({ DATABASE_URL: SCRATCH_URL, ...env });
    try {
      check(`start-up: ${name}`, expect(r), `exit ${r.code}, http ${r.http}\n${r.out}`);
    } finally {
      r.stop();
      await new Promise((res) => setTimeout(res, 1000));
    }
  };
  await scenario("the right keys: the app answers", {}, (r) => r.code === null && r.http === 200);
  await scenario("another NATIONAL_ID_KEY: the app stops and names it", { NATIONAL_ID_KEY: newKey() }, (r) => r.code === 1 && /NATIONAL_ID_KEY in \.env is NOT the key/.test(r.out));
  await scenario("another ID_CARD_IMAGE_KEY (no image exists): the app stops", { ID_CARD_IMAGE_KEY: newKey() }, (r) => r.code === 1 && /ID_CARD_IMAGE_KEY in \.env is NOT the key/.test(r.out));
  await scenario("an invalid key: the app stops", { NATIONAL_ID_HMAC_KEY: "short" }, (r) => r.code === 1 && /NATIONAL_ID_HMAC_KEY must be 32/.test(r.out));
  await scenario("database not answering: the app still serves (error page) and waits", { DATABASE_URL: "postgresql://nobody:nothing@127.0.0.1:1/none?connect_timeout=2" }, (r) => r.code === null && r.http === 200 && /does not answer yet/.test(r.out));
  const saved = await scratch.keyCheck.findMany();
  await scratch.keyCheck.deleteMany();
  await scenario("no key check stored, in production: the app stops", {}, (r) => r.code === 1 && /not stored in this database/.test(r.out));
  await scratch.keyCheck.createMany({ data: saved.map(({ name, value }) => ({ name, value })) });

  // -- E. backup → restore test of the EMPTY system ------------------------------------------------------------------
  const backupEnv = { DATABASE_URL: SCRATCH_URL, ...folders, BACKUP_DIR: BACKUPS, BACKUP_EXTERNAL_DIR: EXTERNAL, BACKUP_PASSWORD, BACKUP_KEEP_DAYS: "30" };
  const backup = powershell("backup.ps1", [], backupEnv);
  check("backup of the empty system", backup.code === 0, backup.out);
  const restored = powershell("restore.ps1", [], backupEnv);
  check("restore test of the empty system passes on the key check alone", restored.code === 0 && /OK\s+key check: all three keys/.test(restored.out) && /members: 0/.test(restored.out) && /RESTORE TEST PASSED/.test(restored.out), restored.out);
  for (const name of ["NATIONAL_ID_KEY", "NATIONAL_ID_HMAC_KEY", "ID_CARD_IMAGE_KEY"]) {
    const wrong = powershell("restore.ps1", [], { ...backupEnv, [name]: newKey() });
    check(`restore test with another ${name} fails, though nothing is encrypted yet`, wrong.code === 1 && new RegExp(`FAIL\\s+key check: ${name} in \\.env do NOT match`).test(wrong.out), wrong.out);
  }
  const rt = new PrismaClient({ datasourceUrl: urlFor(RESTORE_DB), log: [], errorFormat: "minimal" });
  const left = Number((await rt.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_tables WHERE schemaname = 'public'`)[0]!.n);
  await rt.$disconnect();
  check("the restore-test database is empty afterwards", left === 0);

  const secrets = [ADMIN_PASSWORD, BACKUP_PASSWORD, decodeURIComponent(new URL(process.env.DATABASE_URL!).password), process.env.NATIONAL_ID_KEY!, process.env.NATIONAL_ID_HMAC_KEY!, process.env.ID_CARD_IMAGE_KEY!];
  check("no password or key in any output", secrets.every((s) => !!s && !everything.includes(s)));
}

main()
  .catch((e: unknown) => {
    console.error(`stopped: ${e instanceof Error ? e.message.replace(/:\/\/[^@]+@/g, "://***@") : "error"}`);
    failures++;
  })
  .finally(async () => {
    await scratch?.$disconnect();
    await dropScratch().catch(() => console.log(`WARNING: drop the databases ${SCRATCH} and ${RESTORE_DB} yourself.`));
    await devDb.$disconnect();
    rmSync(ROOT, { recursive: true, force: true }); // made by mkdtemp above
    console.log(failures ? `${failures} PRODUCTION CHECK(S) FAILED` : "ALL PRODUCTION CHECKS PASSED");
    if (failures) process.exitCode = 1;
  });

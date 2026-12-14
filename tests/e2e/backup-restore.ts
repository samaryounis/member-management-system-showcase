/**
 * backup.ps1 → restore.ps1 for real (SPEC §15), on this PC's dev database (read-only) and <name>_restore_test. Needs 7-Zip.
 * The restore-test database is pre-made (scripts/db/create-db.sql) and only emptied by restore.ps1; on a development PC this
 * test makes it when it is missing (the dev app user may create databases; in production it may not).
 *
 *   npm run test:backup
 *
 * Uses its own temporary folders and a random password: your BACKUP_DIR, external drive and BACKUP_PASSWORD are not touched.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, copyFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { parseBackupLog } from "../../src/lib/backup-log";

const prisma = new PrismaClient({ log: [], errorFormat: "minimal" });
const ROOT = mkdtempSync(path.join(tmpdir(), "members-backup-test-"));
const LOCAL = path.join(ROOT, "local folder"); // a space, as in many Windows user names
const EXTERNAL = path.join(ROOT, "external");
const PASSWORD = `Aa1!&%^$#@ `.trim() + randomBytes(15).toString("base64url");
const DB_NAME = decodeURIComponent(new URL(process.env.DATABASE_URL!).pathname.slice(1));
const TARGET = `${DB_NAME}_restore_test`;
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `\n${detail}`}`);
}

let everything = "";
function run(script: string, args: string[] = [], env: Record<string, string> = {}) {
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", `scripts/${script}`, ...args], {
    encoding: "utf8",
    env: { ...process.env, BACKUP_DIR: LOCAL, BACKUP_EXTERNAL_DIR: EXTERNAL, BACKUP_PASSWORD: PASSWORD, BACKUP_KEEP_DAYS: "30", ...env },
  });
  const out = `${r.stdout}${r.stderr}`;
  everything += out;
  return { code: r.status, out };
}
const sevenZip = (args: string[]) => spawnSync(process.env.SEVEN_ZIP || "C:/Program Files/7-Zip/7z.exe", args, { encoding: "utf8", input: "" });
const backups = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".7z")).sort() : []);
const workFolders = () => readdirSync(tmpdir()).filter((f) => f.startsWith("members-work-"));
const databaseExists = async () => Number((await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_database WHERE datname = ${TARGET}`)[0]!.n) > 0;
async function tablesInTarget(): Promise<number> {
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = `/${TARGET}`;
  const target = new PrismaClient({ datasourceUrl: url.toString(), log: [], errorFormat: "minimal" });
  try {
    return Number((await target.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_tables WHERE schemaname = 'public'`)[0]!.n);
  } finally {
    await target.$disconnect();
  }
}

async function main() {
  if (!/^[a-z0-9_]{1,40}$/.test(DB_NAME)) throw new Error("unexpected database name");
  if (!(await databaseExists())) await prisma.$executeRawUnsafe(`CREATE DATABASE "${TARGET}"`); // development PC only, see above
  mkdirSync(LOCAL);
  mkdirSync(EXTERNAL);
  // Retention: 31+ days old goes, but only files with the exact backup name.
  const stamp = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const [old, recent, other] = [`members-backup-${stamp(40)}_0200.7z`, `members-backup-${stamp(20)}_0200.7z`, `my-members-backup-${stamp(40)}_0200.7z`];
  for (const dir of [LOCAL, EXTERNAL]) for (const f of [old, recent, other]) writeFileSync(path.join(dir, f), "x");

  const short = run("backup.ps1", [], { BACKUP_PASSWORD: "short" });
  check("a short password is refused and nothing is deleted", short.code === 1 && backups(LOCAL).includes(old), short.out);
  const noDb = run("backup.ps1", [], { DATABASE_URL: "postgresql://nobody:wrong-secret-pw@localhost:5432/members_db" });
  check("database not reachable: failed, logged, nothing deleted, password not shown", noDb.code === 1 && !noDb.out.includes("wrong-secret-pw") && backups(LOCAL).includes(old) && parseBackupLog(readFileSync(path.join(LOCAL, "backup-log.txt"), "utf8")).failed, noDb.out);

  const first = run("backup.ps1");
  const made = backups(LOCAL).filter((f) => f !== recent && f !== other);
  const file = path.join(LOCAL, made[0] ?? "none");
  check("backup made in both places", first.code === 0 && made.length === 1 && backups(EXTERNAL).includes(made[0]!), first.out);
  check("retention: 40 days old deleted, 20 days old and other files kept", [LOCAL, EXTERNAL].every((d) => !backups(d).includes(old) && backups(d).includes(recent) && backups(d).includes(other)));
  const log = readFileSync(path.join(LOCAL, "backup-log.txt"), "utf8");
  check("the log says OK with the external copy", !parseBackupLog(log).failed && parseBackupLog(log).lastExternalOk !== null, log);

  check("without the password not even the file names can be read", sevenZip(["l", "-pwrong", file]).status !== 0);
  const list = sevenZip(["l", "-slt", `-p${PASSWORD}`, file]);
  check("7-Zip opens it with the password typed by hand; AES-256; dump and both image folders inside", list.status === 0 && /7zAES:/.test(list.stdout) && ["database.dump", "photos", "id-cards"].every((n) => list.stdout.includes(`Path = ${n}`)), list.stdout.slice(0, 1500));
  const cards = await prisma.member.count({ where: { idCardFrontPath: { not: null } } });
  check("ID card images are in it as encrypted .enc files only", (list.stdout.match(/Path = id-cards\\.+/g) ?? []).every((l) => l.trim().endsWith(".enc")) && (cards === 0 || list.stdout.includes("Path = id-cards\\")));

  const counts = { members: await prisma.member.count(), activities: await prisma.activity.count(), attendance: await prisma.memberActivity.count(), users: await prisma.user.count() };
  const restored = run("restore.ps1", ["-Target", TARGET, "-File", file]);
  const same = Object.entries(counts).every(([k, n]) => new RegExp(`${k}: ${n}  \\(now in \\w+: ${n}\\)`).test(restored.out));
  check("restore test: every row count matches", restored.code === 0 && same, restored.out);
  check("restore test: national IDs decrypt", /national IDs: 5 of 5/.test(restored.out));
  check(`restore test: ID card images decrypt${cards ? "" : " (NOT TESTED: no member has one)"}`, cards === 0 || /ID card images: [1-9]\d* of \d+ decrypted and valid/.test(restored.out), restored.out);
  check("restore test: the key check matches", /OK\s+key check: all three keys in \.env match the backup/.test(restored.out), restored.out);
  check("the test database is still there, and empty afterwards", (await databaseExists()) && (await tablesInTarget()) === 0);

  const kept = run("restore.ps1", ["-File", file, "-Keep"]);
  check("-Keep keeps the restored data; the default target is <name>_restore_test", kept.code === 0 && (await tablesInTarget()) > 0 && kept.out.includes(`Database: ${TARGET}`), kept.out);

  const wrongKey = run("restore.ps1", ["-Target", TARGET, "-File", file], { NATIONAL_ID_KEY: randomBytes(32).toString("base64"), ID_CARD_IMAGE_KEY: randomBytes(32).toString("base64") });
  check("wrong encryption keys: the test fails", wrongKey.code === 1 && /FAIL  national IDs: 0 of 5/.test(wrongKey.out) && (cards === 0 || /FAIL  ID card images: 0 of/.test(wrongKey.out)) && /FAIL\s+key check: .*do NOT match/.test(wrongKey.out) && (await tablesInTarget()) === 0, wrongKey.out);
  check("wrong backup password: refused", run("restore.ps1", ["-Target", TARGET, "-File", file], { BACKUP_PASSWORD: "x".repeat(24) }).code === 1);
  const cut = path.join(ROOT, "cut.7z");
  copyFileSync(file, cut);
  truncateSync(cut, Math.floor(statSync(file).size / 2));
  check("damaged file: refused", run("restore.ps1", ["-Target", TARGET, "-File", cut]).code === 1);

  // The live database can never be the target.
  for (const args of [["-Target", "members_db"], ["-Target", "members_test"], ["-Target", "other_restore_test"], ["-Target", 'x"; DROP DATABASE members_db; --_restore_test'], ["-Real"]]) {
    const r = run("restore.ps1", [...args, "-File", file]);
    check(`restore ${args.join(" ").slice(0, 30)}: refused, data untouched`, r.code === 1 && (await prisma.member.count()) === counts.members, r.out);
  }

  // Minute in the file name: wait for the next one.
  while (existsSync(path.join(LOCAL, `members-backup-${new Date().toLocaleDateString("sv")}_${new Date().toTimeString().slice(0, 5).replace(":", "")}.7z`))) await new Promise((r) => setTimeout(r, 1000));
  const free = [..."QRSTUVWXYZ"].find((l) => !existsSync(`${l}:/`))!;
  const unplugged = run("backup.ps1", [], { BACKUP_EXTERNAL_DIR: `${free}:/members-backups` });
  const state = parseBackupLog(readFileSync(path.join(LOCAL, "backup-log.txt"), "utf8"));
  check("external drive not connected: local backup made, exit code 2, seen by the dashboard", unplugged.code === 2 && !state.failed && state.lastExternalOk! < state.lastOk!, unplugged.out);

  check("no unencrypted work folder is left", workFolders().length === 0, workFolders().join());
  check("no .partial file is left", [LOCAL, EXTERNAL].every((d) => readdirSync(d).every((f) => !f.endsWith(".partial"))));
  const secrets = [PASSWORD, decodeURIComponent(new URL(process.env.DATABASE_URL!).password), process.env.NATIONAL_ID_KEY!, process.env.ID_CARD_IMAGE_KEY!];
  check("no password or key in any output or in the log", secrets.every((s) => !!s && !(everything + readFileSync(path.join(LOCAL, "backup-log.txt"), "utf8")).includes(s)));
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.name : "failed");
    failures++;
  })
  .finally(async () => {
    await prisma.$disconnect();
    rmSync(ROOT, { recursive: true, force: true }); // made by mkdtemp above
    console.log(failures ? `${failures} BACKUP CHECK(S) FAILED` : "ALL BACKUP CHECKS PASSED");
    if (failures) process.exitCode = 1;
  });

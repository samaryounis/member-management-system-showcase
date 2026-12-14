import path from "node:path";

/**
 * The .env rules of npm run check:production (IMPLEMENTATION_PLAN Phase 12 C) that need nothing but the settings.
 * Pure, so they are unit-tested. A detail never contains a setting's value: only names, lengths and yes/no.
 */
export interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

/** The development database name: production must use its own (owner, 2026-12-12). */
export const DEVELOPMENT_DATABASE_NAME = "members_db";

type Env = Readonly<Record<string, string | undefined>>;

const value = (env: Env, name: string) => (env[name] ?? "").trim();

/** The database name in a PostgreSQL URL, or null when the URL can't be read. */
export function databaseNameOf(url: string): string | null {
  try {
    const u = new URL(url);
    if (!/^postgres(ql)?:$/.test(u.protocol)) return null;
    const name = decodeURIComponent(u.pathname.replace(/^\//, ""));
    return name || null;
  } catch {
    return null;
  }
}

/** The drive (or network share) a folder is on, lower-case: "e:\\" or "\\\\server\\share\\". */
export function driveOf(folder: string, projectRoot: string): string {
  return path.win32.parse(path.win32.resolve(projectRoot, folder)).root.toLowerCase();
}

export function checkEnvSettings(env: Env, projectRoot: string): CheckResult[] {
  const results: CheckResult[] = [];
  const add = (name: string, ok: boolean, detail: string) => results.push({ name, ok, detail });

  const backupPassword = env.BACKUP_PASSWORD ?? "";
  add(
    "BACKUP_PASSWORD",
    backupPassword.length >= 20 && /^[\x21-\x7E]+$/.test(backupPassword),
    backupPassword.length < 20
      ? `${backupPassword.length} characters: at least 20 are needed`
      : /^[\x21-\x7E]+$/.test(backupPassword)
        ? `${backupPassword.length} characters`
        : "only English letters, digits and symbols, without spaces",
  );

  const seedPasswords = Object.keys(env).filter((k) => k.startsWith("SEED_") && k.includes("PASSWORD") && value(env, k) !== "");
  add("no SEED_ passwords", seedPasswords.length === 0, seedPasswords.length ? `set in production: ${seedPasswords.join(", ")} (empty them)` : "none set");

  const url = value(env, "DATABASE_URL");
  const name = databaseNameOf(url);
  let urlProblem: string | null = null;
  if (!name) urlProblem = "missing or not a postgresql:// URL";
  else if (url.includes("CHANGE_ME")) urlProblem = "still holds CHANGE_ME from .env.example";
  else if (name === DEVELOPMENT_DATABASE_NAME) urlProblem = `uses the development database name ${DEVELOPMENT_DATABASE_NAME}`;
  else if (name.endsWith("_test")) urlProblem = "names a test database (ends with _test)";
  else if (!/^[a-z][a-z0-9_]{0,39}$/.test(name)) urlProblem = "the database name must be lower-case letters, digits and _ (scripts/db/create-db.sql)";
  add("DATABASE_URL", urlProblem === null, urlProblem ?? "its own database name");

  add("TEST_DATABASE_URL empty", value(env, "TEST_DATABASE_URL") === "", value(env, "TEST_DATABASE_URL") ? "set: integration tests never run on a production PC" : "empty");

  const external = value(env, "BACKUP_EXTERNAL_DIR");
  if (!external) add("BACKUP_EXTERNAL_DIR", false, "not set: backups need a copy on a drive you can unplug");
  else if (!path.win32.isAbsolute(external)) add("BACKUP_EXTERNAL_DIR", false, "must be a full path, e.g. E:/members-backups");
  else {
    const same = driveOf(external, projectRoot) === driveOf(value(env, "BACKUP_DIR") || "backups", projectRoot);
    add("BACKUP_EXTERNAL_DIR", !same, same ? "on the same drive as BACKUP_DIR: one broken drive would take both copies" : "on another drive than BACKUP_DIR");
  }
  return results;
}

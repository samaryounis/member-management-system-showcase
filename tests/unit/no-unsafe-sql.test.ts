import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/** docs/SECURITY_CHECKLIST.md promises it: SQL in the app is only Prisma's own queries and tagged Prisma.sql / $queryRaw. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}
const SRC = path.resolve("src");
const rel = (f: string) => path.relative(SRC, f).replaceAll("\\", "/");

test("no $queryRawUnsafe, $executeRawUnsafe or dangerouslySetInnerHTML anywhere in src/", () => {
  const hits = files(SRC).filter((f) => /\$queryRawUnsafe|\$executeRawUnsafe|dangerouslySetInnerHTML/.test(readFileSync(f, "utf8")));
  assert.deepEqual(hits.map(rel), []);
});

test("Prisma.raw only in where-sql.ts, where column names come from fixed lists", () => {
  const hits = files(SRC).filter((f) => /Prisma\.raw\b/.test(readFileSync(f, "utf8")));
  assert.deepEqual(hits.map(rel), ["server/members/where-sql.ts"]);
});

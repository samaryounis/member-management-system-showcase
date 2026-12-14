/**
 * Prepare the integration-test database (members_test): create it if missing and apply all migrations.
 *   npx tsx --env-file=.env scripts/test-db.ts       (run automatically by `npm run test:integration`)
 * Never touches members_db. Prints no connection details.
 */
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { databaseName, testDatabaseUrl } from "../tests/integration/test-db-url";

async function main() {
  const testUrl = testDatabaseUrl();
  const name = databaseName(testUrl);
  const admin = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL, log: [] });
  try {
    const exists = await admin.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_database WHERE datname = ${name}`;
    if (Number(exists[0]!.n) === 0) {
      // Identifier can't be a bind parameter; the name was validated by testDatabaseUrl() (ends with _test).
      if (!/^[a-z0-9_]+$/.test(name)) throw new Error("unsafe test database name");
      await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
      console.log(`created database ${name}`);
    }
  } finally {
    await admin.$disconnect();
  }
  execSync("npx prisma migrate deploy", {
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, DATABASE_URL: testUrl, PRISMA_HIDE_UPDATE_MESSAGE: "1" },
  });
  console.log(`test database ${name} is migrated`);
}

main().catch((e: unknown) => {
  console.error(`test-db failed: ${e instanceof Error ? e.message.replace(/:\/\/[^@]+@/g, "://***@") : String(e)}`);
  process.exitCode = 1;
});

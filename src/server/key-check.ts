import "server-only";
import type { Prisma, PrismaClient } from "@prisma/client";
import { makeKeyChecks, verifyKeyChecks, type KeyCheckResult } from "@/lib/key-check";

/**
 * Key check in the database (IMPLEMENTATION_PLAN Phase 12 B; the logic is in src/lib/key-check.ts).
 * Takes the client as an argument, so the start-up check, the setup, the seed and the restore test can each pass their own.
 */
type Client = Pick<PrismaClient | Prisma.TransactionClient, "keyCheck">;

/** Store the rows for the keys of .env. Refuses (unique key) when the database already has them: they are never replaced. */
export async function storeKeyChecks(client: Client): Promise<number> {
  const { count } = await client.keyCheck.createMany({ data: makeKeyChecks() });
  return count;
}

/** Compare the keys of .env with the database. Throws when a key in .env is missing or invalid (message without the value). */
export async function checkKeys(client: Client): Promise<KeyCheckResult> {
  const rows = await client.keyCheck.findMany({ select: { name: true, value: true } });
  return verifyKeyChecks(rows);
}

/** One line for the console or a log, in both languages; names keys, never their values. */
export function describeKeyCheck(result: KeyCheckResult): string {
  if (result.status === "ok") return "key check: the keys in .env match this database.";
  if (result.status === "mismatch") {
    return (
      `key check FAILED: ${result.names.join(", ")} in .env is NOT the key this database was set up with. ` +
      "Put back the keys written on paper for this system; never make new ones once data exists. " +
      "المفاتيح في ملف .env ليست مفاتيح قاعدة البيانات هذه."
    );
  }
  return (
    `key check: not stored in this database (${result.names.join(", ")}). ` +
    "A production database gets it from npm run setup:production. لم يُسجَّل فحص المفاتيح في قاعدة البيانات هذه."
  );
}

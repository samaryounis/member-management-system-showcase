/**
 * Development only: store the key check (Phase 12 B) in an existing dev database that was seeded before it existed.
 *
 *   npx tsx --conditions=react-server --env-file=.env scripts/seed-key-check.ts
 *
 * - Refuses in production (setup:production stores it there), and when the database already has a key check.
 * - Refuses unless members prove the keys of .env first: 20 random national IDs decrypt and hash back, and they are all
 *   synthetic (SPEC §13: dev data only), so the check can never record keys the data was not made with.
 *   (ID_CARD_IMAGE_KEY is proven by the image key test of npm run test:backup, which decrypts restored card images.)
 * - Prints counts only.
 */
import { PrismaClient } from "@prisma/client";
import { decryptNationalId, hashNationalId } from "../src/lib/crypto";
import { isSyntheticNationalId } from "../prisma/seed/generators";
import { storeKeyChecks } from "../src/server/key-check";

const prisma = new PrismaClient({ log: [], errorFormat: "minimal" });

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("never runs in production (setup:production stores the key check)");
  if ((await prisma.keyCheck.count()) > 0) throw new Error("this database already has a key check: nothing changed");
  const sample = await prisma.$queryRaw<{ nationalIdEncrypted: string; nationalIdHash: string }[]>`
    SELECT "nationalIdEncrypted", "nationalIdHash" FROM "Member" ORDER BY random() LIMIT 20`;
  if (sample.length === 0) throw new Error("no members to prove the keys: reseed instead (npx prisma migrate reset)");
  for (const m of sample) {
    let id: string;
    try {
      id = decryptNationalId(m.nationalIdEncrypted);
    } catch {
      throw new Error("the keys in .env do not open this database's national IDs: refusing");
    }
    if (hashNationalId(id) !== m.nationalIdHash) throw new Error("NATIONAL_ID_HMAC_KEY in .env does not match this database: refusing");
    if (!isSyntheticNationalId(id)) throw new Error("this database holds a member who is not synthetic: refusing");
  }
  const stored = await storeKeyChecks(prisma);
  console.log(JSON.stringify({ membersChecked: sample.length, keyChecksStored: stored }));
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : "failed");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

/**
 * Checks a restored backup (called by restore.ps1, SPEC §13A): row counts, the key check (Phase 12 B), 5 random national IDs,
 * every image file named in the database, and ID card images decrypted IN MEMORY. Prints counts only: no names, IDs, file
 * names or image data. The key check proves all three keys even on an EMPTY system, where no member could prove them.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { decryptNationalId, hashNationalId } from "../src/lib/crypto";
import { readIdCardImage } from "../src/server/id-cards";
import { checkKeys, describeKeyCheck } from "../src/server/key-check";

const IDS = 5;
const CARDS = 20;
let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  if (!ok) failures++;
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${name}: ${detail}`);
}
async function works(test: () => Promise<boolean> | boolean): Promise<boolean> {
  try {
    return await test();
  } catch {
    return false;
  }
}

async function counts(db: PrismaClient) {
  const [members, activities, attendance, users] = await Promise.all([db.member.count(), db.activity.count(), db.memberActivity.count(), db.user.count()]);
  return { members, activities, attendance, users };
}

async function main() {
  const { RESTORE_DB, RESTORE_PHOTO_DIR, RESTORE_ID_CARD_DIR, DATABASE_URL } = process.env;
  if (!RESTORE_DB || !RESTORE_PHOTO_DIR || !RESTORE_ID_CARD_DIR || !DATABASE_URL) throw new Error("run scripts/restore.ps1 instead");
  process.env.ID_CARD_DIR = RESTORE_ID_CARD_DIR;
  const url = new URL(DATABASE_URL);
  const live = decodeURIComponent(url.pathname.slice(1));
  url.pathname = `/${RESTORE_DB}`;
  const db = new PrismaClient({ datasourceUrl: url.toString(), log: [], errorFormat: "minimal" });
  try {
    const restored = await counts(db);
    // For comparison only: the live database may have changed since the backup.
    let now: Awaited<ReturnType<typeof counts>> | null = null;
    if (live !== RESTORE_DB) {
      const liveDb = new PrismaClient({ log: [], errorFormat: "minimal" });
      now = await counts(liveDb).catch(() => null);
      await liveDb.$disconnect();
    }
    for (const k of ["members", "activities", "attendance", "users"] as const) console.log(`        ${k}: ${restored[k]}${now ? `  (now in ${live}: ${now[k]})` : ""}`);
    check("users", restored.users > 0, restored.users ? "found" : "none: nobody could log in");

    // A backup from before the key check has no rows: then the members below must prove the keys.
    const keys = await checkKeys(db).catch(() => null);
    if (!keys) check("key check", false, "a key in .env is missing or not valid");
    else if (keys.status === "missing") check("key check", restored.members > 0, `${describeKeyCheck(keys)}${restored.members ? "" : " Nothing else proves the keys."}`);
    else check("key check", keys.status === "ok", keys.status === "ok" ? "all three keys in .env match the backup" : `${keys.names.join(", ")} in .env do NOT match the backup`);

    const ids = await db.$queryRaw<{ nationalIdEncrypted: string; nationalIdHash: string }[]>`
      SELECT "nationalIdEncrypted", "nationalIdHash" FROM "Member" ORDER BY random() LIMIT ${IDS}`;
    let good = 0;
    for (const m of ids) if (await works(() => hashNationalId(decryptNationalId(m.nationalIdEncrypted)) === m.nationalIdHash)) good++;
    check("national IDs", good === ids.length, ids.length ? `${good} of ${ids.length} decrypted` : "no member yet (the key check above covers the keys)");

    const photos = await db.member.findMany({ where: { photoPath: { not: null } }, select: { photoPath: true } });
    const noPhoto = photos.filter((m) => !existsSync(path.join(RESTORE_PHOTO_DIR, path.basename(m.photoPath!)))).length;
    check("photo files", noPhoto === 0, `${photos.length} in the database, ${noPhoto} missing`);

    const sides = await db.member.findMany({ where: { OR: [{ idCardFrontPath: { not: null } }, { idCardBackPath: { not: null } }] }, select: { idCardFrontPath: true, idCardBackPath: true } });
    const cards = sides.flatMap((m) => [m.idCardFrontPath, m.idCardBackPath]).filter((f) => f !== null);
    const noCard = cards.filter((f) => !existsSync(path.join(RESTORE_ID_CARD_DIR, path.basename(f)))).length;
    check("ID card files", noCard === 0, `${cards.length} in the database, ${noCard} missing`);
    const sample = cards.map((f) => ({ f, r: Math.random() })).sort((a, b) => a.r - b.r).slice(0, CARDS);
    let opened = 0;
    for (const { f } of sample) {
      if (await works(async () => {
        const image = await readIdCardImage(f);
        return !!image && (await sharp(image).stats()).channels.length > 0; // decodes every pixel
      })) opened++;
    }
    check("ID card images", opened === sample.length, sample.length ? `${opened} of ${sample.length} decrypted and valid` : keys?.status === "ok" ? "no member has one (the key check above covers ID_CARD_IMAGE_KEY)" : "no member has one, so ID_CARD_IMAGE_KEY was NOT tested");
  } finally {
    await db.$disconnect();
  }
  if (failures) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(`  FAIL  the check stopped: ${e instanceof Error ? e.name : "error"}`); // a message could hold the connection string
  process.exitCode = 1;
});

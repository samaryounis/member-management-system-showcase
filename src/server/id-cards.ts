import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { decryptBytes, encryptBytes, getIdCardImageKey } from "@/lib/file-crypto";
import { reencodeImage } from "./images";
import { UserFacingError } from "./result";

/**
 * National ID card images (SPEC §5, §13): stored ENCRYPTED outside public/ under ID_CARD_DIR with random names.
 * They leave the server only through /api/id-cards/[memberId]/[side] (allowed roles, scope, audited).
 * A decrypted image exists only in memory, never on disk.
 */

export const MAX_ID_CARD_MB = 5;
const MAX_SIDE = 1600;
const FILE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.enc$/;

export function idCardDir(): string {
  return path.resolve(process.env.ID_CARD_DIR || "storage/id-cards");
}

function idCardPath(fileName: string): string {
  if (!FILE_NAME.test(fileName)) throw new Error("invalid ID card file name");
  return path.join(idCardDir(), fileName);
}

/** Validate, re-encode, encrypt and store one side. Returns the random file name to keep on the member. */
export async function saveIdCardImage(file: File): Promise<string> {
  const image = await reencodeImage(file, { maxMb: MAX_ID_CARD_MB, maxSide: MAX_SIDE, quality: 85 });
  let key: Buffer;
  try {
    key = getIdCardImageKey();
  } catch {
    console.error("[id-cards] ID_CARD_IMAGE_KEY is missing or invalid in .env (npm run keys -- --write)");
    throw new UserFacingError("لا يمكن حفظ صورة البطاقة: مفتاح التشفير غير مضبوط. أبلغ مدير النظام.");
  }
  const name = `${randomUUID()}.enc`;
  await mkdir(idCardDir(), { recursive: true });
  await writeFile(idCardPath(name), encryptBytes(image, key, name), { flag: "wx" });
  return name;
}

/** Decrypted WebP bytes; null when the file is missing. Throws when it can't be decrypted. */
export async function readIdCardImage(fileName: string): Promise<Buffer | null> {
  let data: Buffer;
  try {
    data = await readFile(idCardPath(fileName));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  return decryptBytes(data, getIdCardImageKey(), fileName);
}

/**
 * Overwrite with random bytes, flush, then delete. (An SSD may keep old blocks; what could remain is encrypted.)
 * Runs after the database change is committed, so it never throws: returns false when the file is still there.
 */
export async function shredIdCardImage(fileName: string | null | undefined): Promise<boolean> {
  if (!fileName || !FILE_NAME.test(fileName)) return true;
  const file = idCardPath(fileName);
  try {
    const h = await open(file, "r+");
    try {
      const { size } = await h.stat();
      await h.write(randomBytes(size), 0, size, 0);
      await h.sync();
    } finally {
      await h.close();
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return true;
    // Overwriting failed: still try to delete below.
  }
  try {
    await rm(file, { force: true, maxRetries: 5, retryDelay: 100 });
    return true;
  } catch (e) {
    console.error(`[id-cards] could not delete an old image file (${(e as NodeJS.ErrnoException).code ?? "error"})`);
    return false;
  }
}

import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { reencodeImage } from "./images";

/**
 * Member photos (SPEC §5, §13): stored outside public/ under PHOTO_DIR with a random file name,
 * served only by /api/photos/[memberId] after a login + scope check.
 * Every upload is decoded and RE-ENCODED (never stored as uploaded): max 600×600, WebP, metadata (EXIF/GPS) dropped.
 */

const MAX_SIDE = 600;
const THUMB_SIDE = 160;
const FILE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

export function photoDir(): string {
  return path.resolve(process.env.PHOTO_DIR || "storage/photos");
}

function photoPath(fileName: string): string {
  if (!FILE_NAME.test(fileName)) throw new Error("invalid photo file name");
  return path.join(photoDir(), fileName);
}

/** Validate + re-encode an uploaded image. Throws UserFacingError with an Arabic message. */
export function processPhoto(file: File): Promise<Buffer> {
  return reencodeImage(file, { maxMb: 3, maxSide: MAX_SIDE, quality: 82 });
}

/** Save processed bytes under a new random name. Returns the file name to store in Member.photoPath. */
export async function savePhoto(bytes: Buffer): Promise<string> {
  await mkdir(photoDir(), { recursive: true });
  const name = `${randomUUID()}.webp`;
  await writeFile(photoPath(name), bytes, { flag: "wx" });
  return name;
}

/**
 * Delete a stored photo; missing files are ignored. Retries briefly (Windows reports EBUSY while another request
 * is reading the file). Never throws: it runs after the DB change is committed, so a leftover file must not turn
 * a successful save into an error. Leftovers can be found by comparing PHOTO_DIR with Member.photoPath.
 */
export async function deletePhoto(fileName: string | null | undefined): Promise<void> {
  if (!fileName || !FILE_NAME.test(fileName)) return;
  try {
    await rm(photoPath(fileName), { force: true, maxRetries: 5, retryDelay: 100 });
  } catch (e) {
    console.error(`[photos] could not delete an old photo file (${(e as NodeJS.ErrnoException).code ?? "error"})`);
  }
}

export async function readPhoto(fileName: string, size: "full" | "thumb"): Promise<Buffer | null> {
  let bytes: Buffer;
  try {
    bytes = await readFile(photoPath(fileName));
  } catch {
    return null;
  }
  if (size === "full") return bytes;
  return sharp(bytes).resize(THUMB_SIDE, THUMB_SIDE, { fit: "cover" }).webp({ quality: 78 }).toBuffer();
}

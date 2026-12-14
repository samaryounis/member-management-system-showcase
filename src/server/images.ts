import "server-only";
import sharp from "sharp";
import { UserFacingError } from "./result";

/** Checks shared by member photos and ID card images. Uploads are never stored as received: always re-encoded. */

const MAX_PIXELS = 40_000_000; // guards against "decompression bomb" images

/** File type from the first bytes. The browser's content type and the file name are never trusted. */
export function sniffImage(b: Buffer): "jpeg" | "png" | "webp" | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length >= 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

/** Validate an upload and re-encode it to WebP without metadata. Throws UserFacingError with an Arabic message. */
export async function reencodeImage(file: File, o: { maxMb: number; maxSide: number; quality: number }): Promise<Buffer> {
  if (file.size === 0) throw new UserFacingError("الملف فارغ");
  if (file.size > o.maxMb * 1024 * 1024) throw new UserFacingError(`حجم الصورة أكبر من ${o.maxMb.toLocaleString("ar-EG")} ميجابايت`);
  const input = Buffer.from(await file.arrayBuffer());
  const type = sniffImage(input);
  if (!type) throw new UserFacingError("الصورة يجب أن تكون JPEG أو PNG أو WebP");
  let format: string | undefined;
  try {
    format = (await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata()).format;
  } catch {
    throw new UserFacingError("الملف ليس صورة صالحة");
  }
  if (format !== type) throw new UserFacingError("الملف ليس صورة صالحة");
  try {
    return await sharp(input, { limitInputPixels: MAX_PIXELS })
      .rotate() // apply the camera orientation before the metadata is dropped
      .resize(o.maxSide, o.maxSide, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: o.quality })
      .toBuffer(); // sharp writes no EXIF/ICC/XMP unless asked (withMetadata) — location data is gone
  } catch {
    throw new UserFacingError("تعذرت معالجة الصورة");
  }
}

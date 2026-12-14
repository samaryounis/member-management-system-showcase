import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { parseKey } from "./crypto";
import { assertKeysVerified } from "./key-gate";

/**
 * Encryption of national ID card images at rest (SPEC §13): AES-256-GCM with its own key, ID_CARD_IMAGE_KEY.
 * File layout: "IDC1" ‖ iv[12] ‖ tag[16] ‖ ciphertext. The file's own name is authenticated (AAD), so an encrypted
 * file renamed over another one does not decrypt.
 */
const MAGIC = Buffer.from("IDC1", "ascii");
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER = MAGIC.length + IV_BYTES + TAG_BYTES;
const aad = (fileName: string) => Buffer.from(`member.idCardImage.v1:${fileName}`, "utf8");

export function encryptBytes(plain: Buffer, key: Buffer, fileName: string): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(fileName));
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), ct]);
}

/** Throws if the file was altered or renamed, is not ours, or the key is wrong. */
export function decryptBytes(data: Buffer, key: Buffer, fileName: string): Buffer {
  if (data.length <= HEADER || !data.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Unsupported encrypted file");
  const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(MAGIC.length, MAGIC.length + IV_BYTES), { authTagLength: TAG_BYTES });
  decipher.setAAD(aad(fileName));
  decipher.setAuthTag(data.subarray(MAGIC.length + IV_BYTES, HEADER));
  return Buffer.concat([decipher.update(data.subarray(HEADER)), decipher.final()]);
}

/** The key for app code: in the app server only after the start-up key check passed (src/lib/key-gate.ts). */
export function getIdCardImageKey(): Buffer {
  assertKeysVerified();
  return readIdCardImageKey();
}

/** The key from .env. It must be a key of its own, not a copy of a national ID key. No key gate: for the key check itself. */
export function readIdCardImageKey(): Buffer {
  const key = parseKey("ID_CARD_IMAGE_KEY", process.env.ID_CARD_IMAGE_KEY);
  for (const other of ["NATIONAL_ID_KEY", "NATIONAL_ID_HMAC_KEY"]) {
    if (process.env[other] && key.equals(Buffer.from(process.env[other].trim(), "base64"))) throw new Error(`ID_CARD_IMAGE_KEY and ${other} must be different`);
  }
  return key;
}

import "server-only";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { assertKeysVerified } from "./key-gate";
import { normalizeNationalId } from "./national-id";

/**
 * National ID protection at rest (SPEC §13, ARCHITECTURE §5).
 *   encrypted: "v1:" + base64(iv[12] ‖ tag[16] ‖ ciphertext), AES-256-GCM, fresh random IV per write
 *   hash:      HMAC-SHA256 (separate key) of the 14 normalized digits, hex — for uniqueness + exact search
 *   last4:     stored in clear for display (see maskFromParts in national-id.ts)
 * The key-taking functions are exported for tests; app code uses the *NationalId helpers that read .env.
 */

const VERSION = "v1";
const AAD = Buffer.from("member.nationalId.v1", "utf8");
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

export class NationalIdKeyError extends Error {}

/** Decode a base64 key and check it is exactly 32 bytes. Never includes the key in the message. */
export function parseKey(name: string, base64: string | undefined): Buffer {
  if (!base64 || base64.trim() === "") {
    throw new NationalIdKeyError(`${name} is not set in .env (generate with: npm run keys)`);
  }
  const key = Buffer.from(base64.trim(), "base64");
  if (key.length !== KEY_BYTES) {
    throw new NationalIdKeyError(`${name} must be ${KEY_BYTES} random bytes in base64`);
  }
  return key;
}

let cachedKeys: { enc: Buffer; mac: Buffer } | null = null;

/** Keys from process.env, validated once per process. The two keys must differ. No key gate: for the key check itself. */
export function readNationalIdKeys(): { enc: Buffer; mac: Buffer } {
  if (cachedKeys) return cachedKeys;
  const enc = parseKey("NATIONAL_ID_KEY", process.env.NATIONAL_ID_KEY);
  const mac = parseKey("NATIONAL_ID_HMAC_KEY", process.env.NATIONAL_ID_HMAC_KEY);
  if (timingSafeEqual(enc, mac)) {
    throw new NationalIdKeyError("NATIONAL_ID_KEY and NATIONAL_ID_HMAC_KEY must be different");
  }
  cachedKeys = { enc, mac };
  return cachedKeys;
}

/** The keys for app code: in the app server only after the start-up key check passed (src/lib/key-gate.ts). */
export function getNationalIdKeys(): { enc: Buffer; mac: Buffer } {
  assertKeysVerified();
  return readNationalIdKeys();
}

export function encryptWithKey(plain: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(AAD);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}:${Buffer.concat([iv, tag, ct]).toString("base64")}`;
}

/** Throws if the payload was altered, the version is unknown or the key is wrong. */
export function decryptWithKey(payload: string, key: Buffer): string {
  const sep = payload.indexOf(":");
  if (sep < 0 || payload.slice(0, sep) !== VERSION) throw new Error("Unsupported encrypted value");
  const raw = Buffer.from(payload.slice(sep + 1), "base64");
  if (raw.length <= IV_BYTES + TAG_BYTES) throw new Error("Corrupt encrypted value");
  const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, IV_BYTES));
  decipher.setAAD(AAD);
  decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  return Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8");
}

export function hmacWithKey(value: string, key: Buffer): string {
  return createHmac("sha256", key).update(value, "utf8").digest("hex");
}

/** Normalizes first, so "٢٩٨..." and "298..." give the same ciphertext input and hash. */
export function encryptNationalId(nationalId: string): string {
  return encryptWithKey(normalizeNationalId(nationalId), getNationalIdKeys().enc);
}

export function decryptNationalId(payload: string): string {
  return decryptWithKey(payload, getNationalIdKeys().enc);
}

export function hashNationalId(nationalId: string): string {
  return hmacWithKey(normalizeNationalId(nationalId), getNationalIdKeys().mac);
}

export function nationalIdLast4(nationalId: string): string {
  return normalizeNationalId(nationalId).slice(-4);
}

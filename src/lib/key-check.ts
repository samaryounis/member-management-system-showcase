import "server-only";
import { timingSafeEqual } from "node:crypto";
import { decryptWithKey, encryptWithKey, hmacWithKey, readNationalIdKeys } from "./crypto";
import { decryptBytes, encryptBytes, readIdCardImageKey } from "./file-crypto";

/**
 * Key check (IMPLEMENTATION_PLAN Phase 12 B). At setup, every encryption key leaves a known value behind in the database,
 * encrypted (or HMAC-hashed) with that key: never the key itself. Later, the keys in .env must open those values again, so
 * a wrong .env (development keys, a key typed from paper with a mistake, a swapped key) is caught before anything is
 * saved with it, also on an EMPTY system where no member could prove the keys yet.
 * The known value is public and not secret; only who can produce or open it matters.
 */
export const KEY_CHECK_NAMES = ["NATIONAL_ID_KEY", "NATIONAL_ID_HMAC_KEY", "ID_CARD_IMAGE_KEY"] as const;
export type KeyCheckName = (typeof KEY_CHECK_NAMES)[number];
export type KeyCheckRow = { name: string; value: string };

const KNOWN = "asyut-members:key-check:v1";
const CARD_FILE_NAME = "key-check"; // authenticated with the image key, like a card image's own file name

interface Keys {
  enc: Buffer;
  mac: Buffer;
  card: Buffer;
}

/** The keys of .env, validated (32 bytes each, all different). Throws a message naming the key, never its value. */
export function envKeys(): Keys {
  const { enc, mac } = readNationalIdKeys(); // ungated: this is how the gate gets opened
  return { enc, mac, card: readIdCardImageKey() };
}

/** The rows to store at setup: a fresh random IV each time, so two setups with the same keys still differ. */
export function makeKeyChecks(keys: Keys = envKeys()): { name: KeyCheckName; value: string }[] {
  return [
    { name: "NATIONAL_ID_KEY", value: encryptWithKey(KNOWN, keys.enc) },
    { name: "NATIONAL_ID_HMAC_KEY", value: hmacWithKey(KNOWN, keys.mac) },
    { name: "ID_CARD_IMAGE_KEY", value: encryptBytes(Buffer.from(KNOWN, "utf8"), keys.card, CARD_FILE_NAME).toString("base64") },
  ];
}

function opens(name: KeyCheckName, value: string, keys: Keys): boolean {
  try {
    if (name === "NATIONAL_ID_KEY") return decryptWithKey(value, keys.enc) === KNOWN;
    if (name === "NATIONAL_ID_HMAC_KEY") {
      const want = Buffer.from(hmacWithKey(KNOWN, keys.mac), "utf8");
      const got = Buffer.from(value, "utf8");
      return got.length === want.length && timingSafeEqual(got, want);
    }
    return decryptBytes(Buffer.from(value, "base64"), keys.card, CARD_FILE_NAME).toString("utf8") === KNOWN;
  } catch {
    return false; // wrong key or altered value: GCM refuses it
  }
}

export type KeyCheckResult =
  | { status: "ok" }
  /** No row at all (a database from before the key check, or not set up with setup:production). */
  | { status: "missing"; names: KeyCheckName[] }
  /** At least one key in .env is not the key the database was set up with. Wins over "missing". */
  | { status: "mismatch"; names: KeyCheckName[] };

export function verifyKeyChecks(rows: readonly KeyCheckRow[], keys: Keys = envKeys()): KeyCheckResult {
  const byName = new Map(rows.map((r) => [r.name, r.value]));
  const missing = KEY_CHECK_NAMES.filter((n) => !byName.has(n));
  const mismatch = KEY_CHECK_NAMES.filter((n) => byName.has(n) && !opens(n, byName.get(n)!, keys));
  if (mismatch.length) return { status: "mismatch", names: mismatch };
  if (missing.length) return { status: "missing", names: missing };
  return { status: "ok" };
}

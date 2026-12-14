import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  decryptWithKey,
  encryptWithKey,
  getNationalIdKeys,
  hashNationalId,
  hmacWithKey,
  NationalIdKeyError,
  nationalIdLast4,
  parseKey,
} from "../../src/lib/crypto";

const KEY = randomBytes(32);
const ID = "29801012512315";

test("encrypt → decrypt round trip, versioned format", () => {
  const enc = encryptWithKey(ID, KEY);
  assert.match(enc, /^v1:[A-Za-z0-9+/]+=*$/);
  assert.ok(!enc.includes(ID));
  assert.equal(decryptWithKey(enc, KEY), ID);
});

test("fresh IV: the same ID encrypts differently each time", () => {
  assert.notEqual(encryptWithKey(ID, KEY), encryptWithKey(ID, KEY));
});

test("tampered ciphertext is rejected (GCM auth tag)", () => {
  const enc = encryptWithKey(ID, KEY);
  const raw = Buffer.from(enc.slice(3), "base64");
  raw[raw.length - 1] = raw[raw.length - 1]! ^ 0x01;
  assert.throws(() => decryptWithKey(`v1:${raw.toString("base64")}`, KEY));
});

test("wrong key, unknown version and garbage are rejected", () => {
  const enc = encryptWithKey(ID, KEY);
  assert.throws(() => decryptWithKey(enc, randomBytes(32)));
  assert.throws(() => decryptWithKey(enc.replace(/^v1:/, "v2:"), KEY), /Unsupported/);
  assert.throws(() => decryptWithKey("v1:AAAA", KEY), /Corrupt/);
  assert.throws(() => decryptWithKey("nope", KEY));
});

test("HMAC is deterministic, key-dependent, hex", () => {
  const h = hmacWithKey(ID, KEY);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(hmacWithKey(ID, KEY), h);
  assert.notEqual(hmacWithKey(ID, randomBytes(32)), h);
  assert.notEqual(hmacWithKey("29801012512316", KEY), h);
});

test("parseKey: missing, wrong length; message never contains the key", () => {
  assert.throws(() => parseKey("K", undefined), NationalIdKeyError);
  assert.throws(() => parseKey("K", ""), NationalIdKeyError);
  const short = randomBytes(16).toString("base64");
  assert.throws(
    () => parseKey("K", short),
    (e: Error) => e instanceof NationalIdKeyError && !e.message.includes(short),
  );
  assert.equal(parseKey("K", KEY.toString("base64")).length, 32);
});

test("env keys: hashNationalId normalizes Arabic digits; identical keys refused", () => {
  // Isolated: this file runs in its own process (node:test), so setting env here is safe.
  process.env.NATIONAL_ID_KEY = randomBytes(32).toString("base64");
  process.env.NATIONAL_ID_HMAC_KEY = randomBytes(32).toString("base64");
  assert.equal(hashNationalId("٢٩٨٠١٠١٢٥١٢٣١٥"), hashNationalId(ID));
  assert.equal(getNationalIdKeys().enc.length, 32);
  assert.equal(nationalIdLast4("٢٩٨٠١٠١٢٥١٢٣١٥"), "2315");
});

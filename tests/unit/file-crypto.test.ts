import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { decryptBytes, encryptBytes, getIdCardImageKey } from "../../src/lib/file-crypto";
import { sniffImage } from "../../src/server/images";

const KEY = randomBytes(32);
const NAME = "0b0e7a0c-0000-4000-8000-000000000001.enc";
const PLAIN = Buffer.concat([Buffer.from("RIFF____WEBP"), randomBytes(5000)]);

test("ID card image: encrypt → decrypt round trip; nothing readable in the file; fresh IV each time", () => {
  const enc = encryptBytes(PLAIN, KEY, NAME);
  assert.ok(decryptBytes(enc, KEY, NAME).equals(PLAIN));
  assert.equal(enc.toString("latin1", 0, 4), "IDC1");
  assert.ok(!enc.includes("WEBP") && !enc.includes(PLAIN.subarray(100, 132)));
  assert.ok(!encryptBytes(PLAIN, KEY, NAME).equals(enc));
});

test("wrong key, altered, cut, renamed or plain file → refused", () => {
  const enc = encryptBytes(PLAIN, KEY, NAME);
  assert.throws(() => decryptBytes(enc, randomBytes(32), NAME));
  for (const at of [5, 20, 40, enc.length - 1]) {
    const bad = Buffer.from(enc);
    bad[at] = bad[at]! ^ 1;
    assert.throws(() => decryptBytes(bad, KEY, NAME), `byte ${at}`);
  }
  assert.throws(() => decryptBytes(enc.subarray(0, -10), KEY, NAME));
  assert.throws(() => decryptBytes(enc, KEY, NAME.replace("1.enc", "2.enc")), "a file put in another one's place");
  assert.throws(() => decryptBytes(PLAIN, KEY, NAME), /Unsupported/);
  assert.throws(() => decryptBytes(Buffer.from("IDC1"), KEY, NAME), /Unsupported/);
});

test("ID_CARD_IMAGE_KEY: required, 32 bytes, different from the national ID keys", () => {
  delete process.env.ID_CARD_IMAGE_KEY;
  assert.throws(() => getIdCardImageKey(), /not set/);
  const k = randomBytes(32).toString("base64");
  process.env.ID_CARD_IMAGE_KEY = k;
  process.env.NATIONAL_ID_KEY = k;
  assert.throws(() => getIdCardImageKey(), (e: Error) => /must be different/.test(e.message) && !e.message.includes(k));
  process.env.NATIONAL_ID_KEY = randomBytes(32).toString("base64");
  assert.equal(getIdCardImageKey().length, 32);
});

test("magic bytes: only JPEG, PNG and WebP", () => {
  assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "jpeg");
  assert.equal(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "png");
  assert.equal(sniffImage(Buffer.from("RIFF1234WEBPVP8 ")), "webp");
  for (const s of ["GIF89a", "<svg xmlns='http://www.w3.org/2000/svg'/>", "%PDF-1.7", "RIFF1234WAVE", "", "MZ"]) assert.equal(sniffImage(Buffer.from(s)), null, s);
});

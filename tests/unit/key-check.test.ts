import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { KEY_CHECK_NAMES, makeKeyChecks, verifyKeyChecks } from "../../src/lib/key-check";

const keys = () => ({ enc: randomBytes(32), mac: randomBytes(32), card: randomBytes(32) });

test("the rows never contain a key, in any form", () => {
  const k = keys();
  const rows = makeKeyChecks(k);
  assert.deepEqual(rows.map((r) => r.name), [...KEY_CHECK_NAMES]);
  for (const r of rows) {
    for (const key of [k.enc, k.mac, k.card]) {
      for (const form of [key.toString("base64"), key.toString("hex"), key.toString("base64url")]) assert.ok(!r.value.includes(form));
    }
    assert.ok(r.value.length <= 200, "fits the column");
  }
});

test("the same keys pass; a fresh IV makes each setup's rows different", () => {
  const k = keys();
  assert.deepEqual(verifyKeyChecks(makeKeyChecks(k), k), { status: "ok" });
  assert.notEqual(makeKeyChecks(k)[0]!.value, makeKeyChecks(k)[0]!.value);
});

test("each wrong key is named; nothing else", () => {
  const k = keys();
  const rows = makeKeyChecks(k);
  assert.deepEqual(verifyKeyChecks(rows, { ...k, enc: randomBytes(32) }), { status: "mismatch", names: ["NATIONAL_ID_KEY"] });
  assert.deepEqual(verifyKeyChecks(rows, { ...k, mac: randomBytes(32) }), { status: "mismatch", names: ["NATIONAL_ID_HMAC_KEY"] });
  assert.deepEqual(verifyKeyChecks(rows, { ...k, card: randomBytes(32) }), { status: "mismatch", names: ["ID_CARD_IMAGE_KEY"] });
  assert.deepEqual(verifyKeyChecks(rows, keys()), { status: "mismatch", names: [...KEY_CHECK_NAMES] });
});

test("two keys swapped in .env are caught", () => {
  const k = keys();
  assert.equal(verifyKeyChecks(makeKeyChecks(k), { enc: k.mac, mac: k.enc, card: k.card }).status, "mismatch");
  assert.equal(verifyKeyChecks(makeKeyChecks(k), { enc: k.card, mac: k.mac, card: k.enc }).status, "mismatch");
});

test("missing and altered rows", () => {
  const k = keys();
  const rows = makeKeyChecks(k);
  assert.deepEqual(verifyKeyChecks([], k), { status: "missing", names: [...KEY_CHECK_NAMES] });
  assert.deepEqual(verifyKeyChecks(rows.slice(1), k), { status: "missing", names: ["NATIONAL_ID_KEY"] });
  const altered = rows.map((r) => (r.name === "ID_CARD_IMAGE_KEY" ? { ...r, value: `A${r.value.slice(1)}` } : r));
  assert.deepEqual(verifyKeyChecks(altered, k), { status: "mismatch", names: ["ID_CARD_IMAGE_KEY"] });
  const garbage = rows.map((r) => ({ ...r, value: "not a value" }));
  assert.deepEqual(verifyKeyChecks(garbage, k), { status: "mismatch", names: [...KEY_CHECK_NAMES] });
  // A wrong key wins over a missing row: that is the dangerous case.
  assert.equal(verifyKeyChecks(rows.slice(1), { ...k, mac: randomBytes(32) }).status, "mismatch");
});

test("key gate: while the start-up check is pending, app code gets no key; the check itself still does", async () => {
  const { setKeyCheckState, KeysNotVerifiedError } = await import("../../src/lib/key-gate");
  const { getNationalIdKeys, hashNationalId } = await import("../../src/lib/crypto");
  const { getIdCardImageKey } = await import("../../src/lib/file-crypto");
  const { envKeys } = await import("../../src/lib/key-check");
  for (const name of KEY_CHECK_NAMES) process.env[name] = randomBytes(32).toString("base64");

  getNationalIdKeys(); // outside the app server the gate is open (state never set)
  setKeyCheckState("pending");
  try {
    assert.throws(() => getNationalIdKeys(), KeysNotVerifiedError);
    assert.throws(() => hashNationalId("29801012599315"), KeysNotVerifiedError);
    assert.throws(() => getIdCardImageKey(), KeysNotVerifiedError);
    assert.doesNotThrow(() => envKeys());
    setKeyCheckState("ok");
    assert.doesNotThrow(() => getNationalIdKeys());
    assert.doesNotThrow(() => getIdCardImageKey());
  } finally {
    delete (globalThis as unknown as Record<symbol, unknown>)[Symbol.for("asyut-members.keyCheckState")];
  }
});

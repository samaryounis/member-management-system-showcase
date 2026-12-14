import { test } from "node:test";
import assert from "node:assert/strict";
import { PARTY_CODE_PATTERN } from "../../src/lib/constants";
import { makeDate } from "../../src/lib/dates";
import { parseNationalId } from "../../src/lib/national-id";
import { isValidEgyptianMobile } from "../../src/lib/phone";
import { isSyntheticNationalId, partyCodeFactory, syntheticNationalId, syntheticPhone } from "../../prisma/seed/generators";
import { Rng } from "../../prisma/seed/random";

const TODAY = makeDate(2026, 12, 9)!;

test("Rng is deterministic for the same seed", () => {
  const a = new Rng(42);
  const b = new Rng(42);
  for (let i = 0; i < 100; i++) assert.equal(a.next(), b.next());
  assert.notEqual(new Rng(1).next(), new Rng(2).next());
});

test("synthetic national IDs are valid, carry the 99 marker and the right gender/birth date", () => {
  const rng = new Rng(7);
  for (let i = 0; i < 500; i++) {
    const birth = rng.dateBetween(makeDate(1950, 1, 1)!, makeDate(2008, 12, 1)!);
    const gender = rng.chance(0.5) ? "MALE" : "FEMALE";
    const id = syntheticNationalId(rng, birth, gender, TODAY);
    const p = parseNationalId(id, TODAY);
    assert.ok(p.ok);
    assert.equal(p.id.gender, gender);
    assert.equal(p.id.birthDate.getTime(), birth.getTime());
    assert.ok(isSyntheticNationalId(id));
  }
});

test("party codes: unique, match the configured pattern", () => {
  const next = partyCodeFactory(new Rng(3));
  const codes = Array.from({ length: 5000 }, next);
  assert.equal(new Set(codes).size, codes.length);
  for (const c of codes) assert.match(c, PARTY_CODE_PATTERN);
});

test("synthetic phones are valid Egyptian mobiles", () => {
  const rng = new Rng(9);
  for (let i = 0; i < 200; i++) assert.ok(isValidEgyptianMobile(syntheticPhone(rng)));
});

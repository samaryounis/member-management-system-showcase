import { test } from "node:test";
import assert from "node:assert/strict";
import { makeDate } from "../../src/lib/dates";
import {
  isOldEnoughAt,
  maskFromParts,
  maskNationalId,
  NATIONAL_ID_ERROR_MESSAGES,
  parseNationalId,
} from "../../src/lib/national-id";

const TODAY = makeDate(2026, 12, 9)!;

function parsed(id: string) {
  const r = parseNationalId(id, TODAY);
  assert.ok(r.ok, `expected valid: ${id}`);
  return r.id;
}
function errorOf(id: string) {
  const r = parseNationalId(id, TODAY);
  assert.ok(!r.ok, `expected invalid: ${id}`);
  return r.error;
}

test("valid 1900s ID: birth date, gender, governorate", () => {
  const id = parsed("29801012512315");
  assert.equal(id.birthDate.toISOString().slice(0, 10), "1998-01-01");
  assert.equal(id.gender, "MALE"); // 13th digit 1 = odd
  assert.equal(id.governorateCode, "25");
  assert.equal(id.governorateName, "أسيوط");
});

test("valid 2000s ID and female gender", () => {
  const id = parsed("30501012112325");
  assert.equal(id.birthDate.toISOString().slice(0, 10), "2005-01-01");
  assert.equal(id.gender, "FEMALE"); // 13th digit 2 = even
  assert.equal(id.governorateName, "الجيزة");
});

test("born outside Asyut and abroad (88) are allowed", () => {
  assert.equal(parsed("29801010112315").governorateName, "القاهرة");
  assert.equal(parsed("29801018812315").governorateName, "خارج الجمهورية");
});

test("Arabic-Indic digits, spaces and dashes are accepted", () => {
  assert.equal(parsed("٢٩٨٠١٠١٢٥١٢٣١٥").value, "29801012512315");
  assert.equal(parsed("2 980101 25 1231 5").value, "29801012512315");
  assert.equal(parsed("29801012-5123-15").value, "29801012512315");
});

test("wrong length or letters → FORMAT", () => {
  assert.equal(errorOf("2980101251231"), "FORMAT");
  assert.equal(errorOf("298010125123155"), "FORMAT");
  assert.equal(errorOf("2980101251231a"), "FORMAT");
  assert.equal(errorOf(""), "FORMAT");
});

test("wrong century → CENTURY", () => {
  assert.equal(errorOf("19801012512315"), "CENTURY");
  assert.equal(errorOf("49801012512315"), "CENTURY");
});

test("impossible dates → DATE", () => {
  assert.equal(errorOf("29802302512315"), "DATE"); // 30 Feb
  assert.equal(errorOf("29813012512315"), "DATE"); // month 13
  assert.equal(errorOf("29800012512315"), "DATE"); // month 00
  assert.equal(errorOf("29801002512315"), "DATE"); // day 00
  assert.equal(errorOf("29902292512315"), "DATE"); // 29 Feb 1999 (not leap)
  assert.ok(parsed("30002292512315")); // 29 Feb 2000 (leap)
});

test("birth date in the future → FUTURE (today allowed)", () => {
  assert.equal(errorOf("33001012512315"), "FUTURE"); // 2030
  assert.equal(errorOf("32612102512315"), "FUTURE"); // 2026-12-10, one day after TODAY
  assert.ok(parsed("32612092512315")); // 2026-12-09 = TODAY
});

test("unknown governorate code → GOVERNORATE", () => {
  assert.equal(errorOf("29801019912315"), "GOVERNORATE");
  assert.equal(errorOf("29801010012315"), "GOVERNORATE");
  assert.equal(errorOf("29801012012315"), "GOVERNORATE");
});

test("every error has an Arabic message", () => {
  for (const msg of Object.values(NATIONAL_ID_ERROR_MESSAGES)) assert.match(msg, /[؀-ۿ]/);
});

test("age at join date: at least 18", () => {
  const birth = makeDate(2005, 12, 10)!;
  assert.equal(isOldEnoughAt(birth, makeDate(2023, 12, 9)!), false); // one day before 18th birthday
  assert.equal(isOldEnoughAt(birth, makeDate(2023, 12, 10)!), true); // 18th birthday
  const leap = makeDate(2004, 2, 29)!;
  assert.equal(isOldEnoughAt(leap, makeDate(2022, 2, 28)!), false);
  assert.equal(isOldEnoughAt(leap, makeDate(2022, 3, 1)!), true);
});

test("mask: first 4 + 7 stars + last 3", () => {
  assert.equal(maskNationalId("29801012512315"), "2980*******315");
  assert.equal(maskNationalId("٢٩٨٠١٠١٢٥١٢٣١٥"), "2980*******315");
  assert.equal(maskNationalId("bad"), "**************");
});

test("mask from birth date + last4 equals mask of the full ID (no decryption needed)", () => {
  for (const full of ["29801012512315", "29811052512315", "30509302112324", "30012312588887"]) {
    const id = parsed(full);
    assert.equal(maskFromParts(id.birthDate, full.slice(-4)), maskNationalId(full), full);
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidEgyptianMobile, mobileNetwork, normalizePhone } from "../../src/lib/phone";

test("valid prefixes 010 011 012 015", () => {
  for (const p of ["01012345678", "01112345678", "01212345678", "01512345678"]) {
    assert.ok(isValidEgyptianMobile(p), p);
  }
});

test("invalid numbers", () => {
  for (const p of ["01312345678", "01412345678", "0101234567", "010123456789", "02123456789", "1012345678", "", "abcdefghijk"]) {
    assert.ok(!isValidEgyptianMobile(p), p);
  }
});

test("normalization: Arabic digits, separators, international prefixes", () => {
  assert.equal(normalizePhone("٠١٠١٢٣٤٥٦٧٨"), "01012345678");
  assert.equal(normalizePhone("010 1234 5678"), "01012345678");
  assert.equal(normalizePhone("010-1234-5678"), "01012345678");
  assert.equal(normalizePhone("(010) 1234.5678"), "01012345678");
  assert.equal(normalizePhone("+201012345678"), "01012345678");
  assert.equal(normalizePhone("00201012345678"), "01012345678");
  assert.equal(normalizePhone("201012345678"), "01012345678");
  assert.ok(isValidEgyptianMobile("+20 101 234 5678"));
});

test("network name", () => {
  assert.equal(mobileNetwork("01012345678"), "فودافون");
  assert.equal(mobileNetwork("01512345678"), "وي");
  assert.equal(mobileNetwork("0131234567"), null);
});

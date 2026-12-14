import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PARTY_CODE_EXAMPLE,
  PARTY_CODE_PATTERN,
  PARTY_CODE_PREFIX_PATTERN,
  PARTY_NAME,
} from "../../src/lib/constants";

test("party name is set", () => {
  assert.equal(PARTY_NAME, "المنظمة السياسية");
});

test("party code pattern: exactly 6 digits, leading zeros allowed", () => {
  for (const ok of ["048213", "000001", "999999"]) assert.match(ok, PARTY_CODE_PATTERN);
  for (const bad of ["48213", "0482130", "AST-00123", "04821a", " 048213", "", "٠٤٨٢١٣"]) {
    assert.doesNotMatch(bad, PARTY_CODE_PATTERN, bad);
  }
});

test("the example matches the pattern (keeps hint and rule in step)", () => {
  assert.match(PARTY_CODE_EXAMPLE, PARTY_CODE_PATTERN);
});

test("prefix pattern never accepts a full code, a phone or a national ID", () => {
  assert.match("048", PARTY_CODE_PREFIX_PATTERN);
  assert.match("04821", PARTY_CODE_PREFIX_PATTERN);
  for (const bad of ["04", "048213", "01012345678", "29801012512345"]) {
    assert.doesNotMatch(bad, PARTY_CODE_PREFIX_PATTERN, bad);
  }
});

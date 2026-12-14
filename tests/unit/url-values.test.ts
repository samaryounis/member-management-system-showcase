import { test } from "node:test";
import assert from "node:assert/strict";
import { clampPage, firstValue, isRecordId } from "../../src/lib/url-values";

test("isRecordId: cuid and UUID only", () => {
  assert.ok(isRecordId("cmxg8rx5d011dv22gr8ng7m64"));
  assert.ok(isRecordId("0f8fad5b-d9cb-469f-a165-70867728950e"));
  for (const bad of ["", "a\u0000", "../x", "a b", "x".repeat(41), null, undefined, ["a"]]) assert.ok(!isRecordId(bad), String(bad));
});

test("firstValue and clampPage", () => {
  assert.equal(firstValue(["a", "b"]), "a");
  assert.equal(firstValue("a"), "a");
  assert.equal(firstValue(undefined), undefined);
  assert.deepEqual([clampPage(99, 51, 25), clampPage(2, 51, 25), clampPage(5, 0, 25)], [3, 2, 1]);
});

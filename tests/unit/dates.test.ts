import { test } from "node:test";
import assert from "node:assert/strict";
import { makeDate, todayInCairo, toIsoDate, yearsBetween } from "../../src/lib/dates";

test("makeDate rejects impossible dates", () => {
  assert.equal(makeDate(2023, 2, 29), null);
  assert.equal(makeDate(2024, 2, 30), null);
  assert.equal(makeDate(2024, 13, 1), null);
  assert.equal(makeDate(2024, 0, 1), null);
  assert.equal(toIsoDate(makeDate(2024, 2, 29)!), "2024-02-29");
});

test("todayInCairo uses Egypt's calendar date, not UTC", () => {
  // 23:30 UTC on 9 Dec = 01:30 on 10 Dec in Cairo (UTC+2 in winter)
  assert.equal(toIsoDate(todayInCairo(new Date("2026-12-09T23:30:00Z"))), "2026-12-10");
  assert.equal(toIsoDate(todayInCairo(new Date("2026-12-09T12:00:00Z"))), "2026-12-09");
});

test("yearsBetween counts full years", () => {
  assert.equal(yearsBetween(makeDate(2000, 6, 15)!, makeDate(2026, 6, 14)!), 25);
  assert.equal(yearsBetween(makeDate(2000, 6, 15)!, makeDate(2026, 6, 15)!), 26);
});

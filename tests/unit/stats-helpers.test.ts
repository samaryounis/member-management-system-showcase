import { test } from "node:test";
import assert from "node:assert/strict";
import { makeDate, monthsBefore, toIsoDate } from "../../src/lib/dates";
import { formatTimeAgo } from "../../src/lib/format";
import { monthTrend } from "../../src/lib/trend";
import { formatPercent } from "../../src/lib/percent";
import { parseMemberFilters, filtersToParams } from "../../src/lib/validation/member-filters";
import { parseReportFilters } from "../../src/lib/validation/report";

test("percent never rounds an incomplete share to 100% or a small one to 0%", () => {
  assert.equal(formatPercent(5000, 5000), formatPercent(1, 1));
  assert.notEqual(formatPercent(9999, 10000), formatPercent(1, 1));
  assert.notEqual(formatPercent(1, 10000), formatPercent(0, 1));
  assert.equal(formatPercent(0, 0), "—");
});

test("missing filter: known values only, survives the URL round trip", () => {
  assert.equal(parseMemberFilters({ missing: "photo" }).missing, "photo");
  assert.equal(parseMemberFilters({ missing: "nationalId" }).missing, undefined);
  assert.equal(new URLSearchParams(filtersToParams({ missing: "any" })).get("missing"), "any");
});

test("report filters: broken values are ignored, other filters are not accepted", () => {
  const f = parseReportFilters({ from: "2026-01-01", to: "2026-02-31", center: "3", name: "x", missing: "any" });
  assert.deepEqual([f.from && toIsoDate(f.from), f.to, f.centerId, Object.keys(f)], ["2026-01-01", undefined, 3, ["from", "centerId"]]);
  assert.equal(parseReportFilters({ center: "none" }).centerId, "none");
});

test("month trend: percent, points, and nothing to compare", () => {
  assert.deepEqual(monthTrend([100, 110], "percent"), { direction: "up", size: 0.1, unit: "percent" });
  assert.deepEqual(monthTrend([0.5, 0.45], "points"), { direction: "down", size: 5, unit: "points" });
  assert.equal(monthTrend([100_000, 100_001], "percent")!.size, 0.001, "a real change is never 0");
  assert.equal(monthTrend([5, 5], "percent")!.direction, "same");
  assert.equal(monthTrend([0, 5], "percent"), null);
  assert.equal(monthTrend([null, 0.5], "points"), null);
});

test("months before: same day, or the last day of a shorter month", () => {
  const of = (y: number, m: number, d: number, n: number) => toIsoDate(monthsBefore(makeDate(y, m, d)!, n));
  assert.deepEqual([of(2026, 12, 10, 1), of(2026, 3, 31, 1), of(2028, 3, 31, 1), of(2026, 1, 15, 2)], ["2026-11-10", "2026-02-28", "2028-02-29", "2025-11-15"]);
});

test("time ago in Arabic", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const ago = (ms: number) => formatTimeAgo(new Date(now.getTime() - ms), now);
  assert.equal(ago(-5000), "الآن");
  assert.match(ago(5 * 60_000), /٥/);
  assert.match(ago(3 * 3_600_000), /٣/);
  assert.match(ago(60 * 86_400_000), /٢٠٢٦/);
});

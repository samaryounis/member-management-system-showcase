import { test } from "node:test";
import assert from "node:assert/strict";
import { activityScopeWhere, canSeeActivity } from "../../src/lib/permissions";
import { activityFiltersToParams, activitySchema, maxActivityDate, parseActivityFilters, parseAttendeeFilters, parsePartyCodes } from "../../src/lib/validation/activity";

const valid = { title: "  مؤتمر   الشباب ", type: "CONFERENCE", date: "2024-05-01", centerId: null, place: " ", description: "سطر\nآخر" };

test("activity form: tidies text, empty → null, keeps line breaks", () => {
  assert.deepEqual(activitySchema.parse(valid), {
    title: "مؤتمر الشباب", type: "CONFERENCE", date: new Date(Date.UTC(2024, 4, 1)), centerId: null, place: null, description: "سطر\nآخر",
  });
  assert.equal(activitySchema.safeParse({ ...valid, date: maxActivityDate() }).success, true, "planned activities are allowed");
});

test("activity form: rejects bad values", () => {
  for (const bad of [{ title: " ا " }, { title: "ا".repeat(201) }, { type: "PARTY" }, { date: "" }, { date: "2024-02-31" }, { date: "1924-05-01" }, { date: "2204-05-01" }, { centerId: NaN }, { centerId: 0 }, { place: "ا".repeat(201) }, { description: "ا".repeat(2001) }]) {
    assert.equal(activitySchema.safeParse({ ...valid, ...bad }).success, false, JSON.stringify(bad).slice(0, 40));
  }
});

test("pasted party codes: Arabic digits, separators, repeats, invalid entries, leading zeros", () => {
  assert.deepEqual(parsePartyCodes("048213\r\n٠٤٨٢١٣\n 123456 ,654321;‏111111\n48213\nabc\nabc\n\n"), {
    codes: ["048213", "123456", "654321", "111111"],
    invalid: ["48213", "abc"],
    repeated: 2,
  });
  assert.deepEqual(parsePartyCodes(" \n "), { codes: [], invalid: [], repeated: 0 });
});

test("activity filters: broken values ignored, round trip", () => {
  const f = parseActivityFilters({ type: "MEETING", center: "none", from: "2024-01-01", to: "2024-02-31" });
  assert.deepEqual(f, { type: "MEETING", centerId: "none", from: new Date(Date.UTC(2024, 0, 1)) });
  assert.deepEqual(parseActivityFilters(activityFiltersToParams(f)), f);
  assert.deepEqual(parseActivityFilters({ type: "X", center: "-1" }), {});
  assert.deepEqual(parseAttendeeFilters({ q: " احمد ", role: "BOSS" }), { q: "احمد" });
});

test("canSeeActivity agrees with activityScopeWhere", () => {
  const scoped = { role: "DATA_ENTRY", allCenters: false, centerIds: [1] } as const;
  const u = { ...scoped, centerIds: [1] };
  assert.deepEqual([canSeeActivity(u, 1), canSeeActivity(u, null), canSeeActivity(u, 2)], [true, true, false]);
  const none = { ...u, centerIds: [] };
  assert.equal(canSeeActivity(none, null), false);
  assert.deepEqual(activityScopeWhere(none), { id: { in: [] } });
  assert.equal(canSeeActivity({ ...none, allCenters: true }, 2), true);
});

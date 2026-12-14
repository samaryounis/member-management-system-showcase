import { before, test } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { normalizeArabic } from "../../src/lib/arabic";
import { makeDate, yearsBetween } from "../../src/lib/dates";
import { MISSING_FILTERS, type MissingFilter } from "../../src/lib/missing-data";
import type { SessionUser } from "../../src/lib/permissions";
import { searchMembers } from "../../src/server/members/query";
import { dashboardNumbers, dataCompleteness, latestActivities, recentAudit, topRows } from "../../src/server/stats/dashboard";
import { AGE_GROUPS, bornOnOrBefore, buildReport, reportCenterOptions, villageReport } from "../../src/server/stats/reports";
import type { Stat } from "../../src/server/stats/shared";
import { completenessHistory, recordCompleteness } from "../../src/server/stats/trends";
import { setMemberStatus } from "../../src/server/members/service";
import { db, makeOrigins, makeUser, resetDatabase } from "./helpers";

/** Phase 9: every number equals a direct SQL count written here by hand (no shared code), for every kind of user. */

const TODAY = makeDate(2026, 12, 10)!;
const d = (y: number, m: number, day: number) => makeDate(y, m, day)!;
let admin: SessionUser, orgAll: SessionUser, orgA: SessionUser, entry: SessionUser, viewer: SessionUser, nobody: SessionUser;
let A: number, B: number, C: number, unitA: number;
const acts: Record<string, string> = {};
const users = () => [admin, orgAll, orgA, entry, viewer, nobody];

/** The scope, written again on purpose. */
const scope = (u: SessionUser) => (u.role === "SUPER_ADMIN" || u.allCenters ? Prisma.sql`TRUE` : Prisma.sql`m."centerId" = ANY(${u.centerIds}::int[])`);
const count = async (u: SessionUser, cond: Prisma.Sql) =>
  (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "Member" m WHERE ${scope(u)} AND ${cond}`)[0]!.n;
const value = (rows: Stat[], key: string | number) => rows.find((r) => r.key === String(key))?.value;

const MISSING_SQL: Record<MissingFilter, Prisma.Sql> = (() => {
  const photo = Prisma.sql`m."photoPath" IS NULL`;
  const phone2 = Prisma.sql`m."phone2" IS NULL`;
  const unit = Prisma.sql`(m."partyUnitId" IS NULL AND m."centerId" IS NOT NULL)`;
  const occupation = Prisma.sql`(CASE m."occupationStatus"::text
    WHEN 'EMPLOYED' THEN m."jobTitle" IS NULL WHEN 'RETIRED' THEN m."jobTitle" IS NULL
    WHEN 'STUDENT' THEN m."university" IS NULL OR m."faculty" IS NULL OR m."academicYear" IS NULL
    WHEN 'GRADUATE' THEN coalesce(m."graduationYear"::text, m."qualification") IS NULL ELSE FALSE END)`;
  const consent = Prisma.sql`m."consentDate" IS NULL`;
  return { photo, phone2, unit, occupation, consent, any: Prisma.sql`(${photo} OR ${phone2} OR ${unit} OR ${occupation} OR ${consent})` };
})();

before(async () => {
  await resetDatabase();
  const origins = await makeOrigins();
  const center = async (name: string, sortOrder: number) => (await db.center.create({ data: { name, sortOrder } })).id;
  [A, B, C] = [await center("ديروط", 1), await center("منفلوط", 2), await center("أبنوب", 3)];
  const village = async (name: string, centerId: number) => (await db.village.create({ data: { name, nameNormalized: normalizeArabic(name), centerId } })).id;
  unitA = await village("قرية أولى", A);
  const unitA2 = await village("قرية ثانية", A);
  await village("قرية فارغة", A);
  const unitB = await village("قرية ب", B);
  const positions = [(await db.partyPosition.create({ data: { name: "عضو", sortOrder: 1 } })).id, (await db.partyPosition.create({ data: { name: "أمين مركز", sortOrder: 2 } })).id];
  const committee = (await db.committee.create({ data: { name: "أمانة الشباب", sortOrder: 1 } })).id;
  const roles = [(await db.committeeRole.create({ data: { name: "أمين أمانة", sortOrder: 1 } })).id, (await db.committeeRole.create({ data: { name: "عضو", sortOrder: 2 } })).id];
  admin =await makeUser("SUPER_ADMIN");
  orgAll = await makeUser("ORG_ADMIN", { allCenters: true });
  orgA = await makeUser("ORG_ADMIN", { centerIds: [A] });
  entry = await makeUser("DATA_ENTRY", { centerIds: [A, C] });
  viewer = await makeUser("READ_ONLY", { centerIds: [B] });
  nobody = await makeUser("DATA_ENTRY", { centerIds: [] });

  const activity = async (key: string, date: Date, centerId: number | null, cancelled = false) => {
    acts[key] = (await db.activity.create({ data: { title: `فعالية ${key}`, type: key.startsWith("conf") ? "CONFERENCE" : "MEETING", date, centerId, cancelledAt: cancelled ? new Date() : null, createdById: admin.id } })).id;
  };
  await activity("a", d(2026, 3, 1), A);
  await activity("b", d(2026, 4, 1), B);
  await activity("confGov", d(2026, 5, 1), null);
  await activity("cancelled", d(2026, 6, 1), A, true);
  await activity("future", d(2026, 12, 20), A);
  await activity("old", d(2025, 12, 31), A);

  const joins = [d(2026, 12, 10), d(2026, 11, 11), d(2026, 11, 10), d(2026, 1, 1), d(2025, 12, 31), d(2026, 1, 31), d(2015, 6, 1), d(2026, 12, 11)];
  const births = [d(2008, 12, 10), d(2000, 12, 11), d(2000, 12, 10), d(1990, 12, 11), d(1976, 12, 10), d(1975, 12, 10), d(1950, 2, 28), d(1990, 12, 10)];
  const occupations = ["EMPLOYED", "STUDENT", "GRADUATE", "NOT_WORKING", "RETIRED"] as const;
  for (let i = 0; i < 80; i++) {
    const occupationStatus = occupations[i % 5]!;
    const has = (n: number) => Math.floor(i / 5) % n !== 0;
    const centerId = i % 7 === 6 ? null : [A, A, B][i % 3]!;
    const fullName = `عضو تجريبي ${i}`;
    const m = await db.member.create({
      data: {
        fullName, nameNormalized: normalizeArabic(fullName), partyCode: i % 11 ? String(800000 + i) : null,
        nationalIdEncrypted: "v1:test", nationalIdHash: `stat-${i}`, nationalIdLast4: "0000",
        birthDate: births[i % 8]!, gender: i % 3 ? "MALE" : "FEMALE", phone: `0101000${String(i).padStart(4, "0")}`,
        phone2: i % 4 ? "01110000000" : null, photoPath: i % 6 ? "x.webp" : null,
        originGovernorateId: origins.asyut, originDistrictId: origins.dairut,
        centerId, partyUnitId: centerId === A && i % 4 ? (i % 2 ? unitA : unitA2) : centerId === B && i % 5 ? unitB : null,
        positionId: positions[i % 4 ? 0 : 1]!, occupationStatus,
        // Secretariat levels: the governorate, center B (another center for most), the member's own center.
        ...(i % 3 ? {} : { committeeId: committee, committeeRoleId: roles[i % 2]!, committeeCenterId: i % 4 === 0 ? null : i % 4 === 1 ? B : centerId }),
        jobTitle: (occupationStatus === "EMPLOYED" || occupationStatus === "RETIRED") && has(3) ? "مهندس" : null,
        university: occupationStatus === "STUDENT" && has(2) ? "جامعة أسيوط" : null,
        faculty: occupationStatus === "STUDENT" && has(3) ? "الهندسة" : null,
        academicYear: occupationStatus === "STUDENT" && has(5) ? 2 : null,
        graduationYear: occupationStatus === "GRADUATE" && has(2) ? 2015 : null,
        qualification: occupationStatus === "GRADUATE" && has(3) ? "بكالوريوس" : null,
        joinDate: joins[(i * 3) % 8]!, status: i % 5 ? "ACTIVE" : "INACTIVE", formType: "FIRST_TIME",
        ...(i % 9 ? { consentDate: d(2026, 1, 1), consentMethod: "PAPER_FORM" as const, consentRecordedById: admin.id } : {}),
        updatedAt: new Date(Date.UTC(2026, 0, 1 + i)),
      },
    });
    const keys = [...(centerId === A && i % 2 ? ["a", "old"] : []), ...(centerId === B ? ["b"] : []), ...(i % 3 === 0 ? ["confGov"] : []), ...(centerId === A && i % 4 === 0 ? ["cancelled"] : [])];
    for (const k of keys) await db.memberActivity.create({ data: { memberId: m.id, activityId: acts[k]!, addedById: admin.id } });
  }
});

test("dashboard: every card and chart equals a direct SQL count, for every user", async () => {
  for (const u of users()) {
    const n = await dashboardNumbers(u, TODAY);
    assert.equal(n.total, await count(u, Prisma.sql`TRUE`));
    for (const s of n.status) assert.equal(s.value, await count(u, Prisma.sql`m."status"::text = ${s.key}`));
    assert.equal(n.newMembers, await count(u, Prisma.sql`m."joinDate" BETWEEN '2026-11-11' AND '2026-12-10'`));
    for (const o of n.perOccupation) assert.equal(o.value, await count(u, Prisma.sql`m."occupationStatus"::text = ${o.key}`));
    for (const c of n.perCenter) assert.equal(c.value, await count(u, c.key === "none" ? Prisma.sql`m."centerId" IS NULL` : Prisma.sql`m."centerId" = ${Number(c.key)}`));
    assert.equal(n.monthly.length, 12);
    assert.deepEqual([n.monthly[0]!.key, n.monthly[11]!.key], ["2026-01", "2026-12"]);
    for (const m of n.monthly) assert.equal(m.value, await count(u, Prisma.sql`to_char(m."joinDate", 'YYYY-MM') = ${m.key} AND m."joinDate" <= '2026-12-10'`));
    for (const rows of [n.perCenter, topRows(n.perCenter, 1), n.perOccupation, n.status]) assert.equal(rows.reduce((s, r) => s + r.value, 0), n.total, "a chart adds up to the total");
  }
});

test("scope: a user only counts their centers; no center = zero", async () => {
  const keys = async (u: SessionUser) => (await dashboardNumbers(u, TODAY)).perCenter.map((c) => c.key).sort();
  assert.deepEqual(await keys(admin), [A, B, C, "none"].map(String).sort());
  assert.deepEqual(await keys(entry), [A, C].map(String).sort(), "an empty center in scope is shown with 0");
  assert.deepEqual(await keys(viewer), [String(B)]);
  const [all, a, b, none] = await Promise.all([admin, entry, viewer, nobody].map((u) => dashboardNumbers(u, TODAY)));
  assert.ok(a!.total > 0 && b!.total > 0 && a!.total + b!.total < all!.total, "أمانة المحافظة members are in neither");
  assert.deepEqual([none!.total, none!.active, none!.perCenter.length], [0, 0, 0]);
  assert.equal(await villageReport(nobody, {}, String(A)), null);
});

test("completeness = direct SQL = the total of /search?missing=, for every user and item", async () => {
  for (const u of users()) {
    const c = await dataCompleteness(u);
    assert.equal(c.complete, c.total - (await count(u, MISSING_SQL.any)));
    for (const f of MISSING_FILTERS) {
      const expected = await count(u, MISSING_SQL[f]);
      if (u === admin) assert.ok(expected > 0 && expected < c.total, `${f}: the test data has both kinds`);
      assert.equal((await searchMembers(u, { filters: { missing: f }, sort: "name", pageSize: 25, page: 1 })).total, expected, f);
      if (f !== "any") assert.equal(c.items.find((i) => i.item === f)!.missing, expected, f);
    }
  }
});

test("villages chart: counts, empty villages, «بدون قرية»; an out-of-scope or broken center falls back", async () => {
  const v = (await villageReport(admin, {}, String(A)))!;
  assert.equal(v.rows.length, 4);
  assert.equal(value(v.rows, unitA), await count(admin, Prisma.sql`m."partyUnitId" = ${unitA}`));
  assert.equal(value(v.rows, "none"), await count(admin, Prisma.sql`m."centerId" = ${A} AND m."partyUnitId" IS NULL`));
  assert.equal(v.rows.reduce((s, r) => s + r.value, 0), await count(admin, Prisma.sql`m."centerId" = ${A}`));
  for (const vc of [String(A), "999", "x", undefined]) {
    const w = (await villageReport(viewer, {}, vc))!;
    assert.deepEqual([w.center.id, w.centers.map((c) => c.id)], [B, [B]]);
  }
  assert.equal((await villageReport(admin, {}, undefined))!.center.id, A);
  // the report filters win and apply
  const p = (await villageReport(admin, { centerId: B, from: d(2026, 1, 1) }, String(A)))!;
  assert.equal(p.center.id, B);
  assert.equal(p.rows.reduce((s, r) => s + r.value, 0), await count(admin, Prisma.sql`m."centerId" = ${B} AND m."joinDate" >= '2026-01-01'`));
  assert.equal(await villageReport(admin, { centerId: "none" }, undefined), null);
  assert.equal(await villageReport(orgA, { centerId: B }, undefined), null);
});

test("latest activities: 5, newest date first, scoped with scoped attendee counts", async () => {
  const rows = await latestActivities(admin);
  assert.deepEqual(rows.map((r) => r.id), ["future", "cancelled", "confGov", "b", "a"].map((k) => acts[k]));
  const mine = await latestActivities(viewer);
  assert.deepEqual(mine.map((r) => r.id), [acts.confGov, acts.b]);
  const [{ n }] = (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "MemberActivity" x JOIN "Member" m ON m."id" = x."memberId" WHERE x."activityId" = ${acts.confGov} AND m."centerId" = ${B}`) as [{ n: number }];
  assert.equal(mine[0]!.attendees, n);
});

test("recent operations: others' entries for Super / Org Admin only, in scope, with the party code only", async () => {
  await db.auditLog.deleteMany();
  const inA = await db.member.findFirstOrThrow({ where: { centerId: A } });
  const inB = await db.member.findFirstOrThrow({ where: { centerId: B } });
  const log = (action: string, actorId: string, entityType: string, entityId: string | null, details: Prisma.InputJsonObject = {}) =>
    db.auditLog.create({ data: { action, actorId, entityType, entityId, summary: "ملخص", details } });
  await log("T_MEMBER_A", entry.id, "Member", inA.id, { partyCode: "800001" });
  await log("T_MEMBER_B", admin.id, "Member", inB.id);
  await log("T_ATT_A", admin.id, "Activity", acts.confGov!, { memberId: inA.id });
  await log("T_ATT_B", admin.id, "Activity", acts.confGov!, { memberId: inB.id });
  await log("T_ACT_B", admin.id, "Activity", acts.b!);
  await log("T_USER", admin.id, "User", viewer.id);
  await log("T_OWN", orgA.id, "User", orgA.id);
  await log("T_VIEWER", viewer.id, "User", viewer.id);
  const seen = async (u: SessionUser) => (await recentAudit(u, 10)).map((r) => r.action).sort();
  assert.equal((await seen(admin)).length, 8);
  assert.deepEqual(await seen(orgAll), ["T_ACT_B", "T_ATT_A", "T_ATT_B", "T_MEMBER_A", "T_MEMBER_B"]);
  assert.deepEqual(await seen(orgA), ["T_ATT_A", "T_MEMBER_A", "T_OWN"]);
  assert.deepEqual(await seen(entry), ["T_MEMBER_A"]);
  assert.deepEqual(await seen(viewer), ["T_VIEWER"]);
  const [row] = await recentAudit(entry);
  assert.deepEqual(Object.keys(row!).sort(), ["action", "actor", "createdAt", "id", "partyCode"]);
  assert.equal(row!.partyCode, "800001");
  for (let i = 0; i < 12; i++) await log(`T_MORE_${i}`, entry.id, "Member", inA.id);
  const last = await recentAudit(entry);
  assert.deepEqual([last.length, last[0]!.action], [5, "T_MORE_11"]);
});

test("report: every member table equals direct SQL, with and without period and center", async () => {
  const filters = [{}, { centerId: A }, { centerId: "none" as const }, { from: d(2026, 1, 1), to: d(2026, 11, 30) }, { from: d(2026, 11, 11), centerId: B }, { to: d(2025, 12, 31) }];
  for (const u of users())
    for (const f of filters) {
      const period = Prisma.sql`(${"from" in f ? Prisma.sql`m."joinDate" >= ${f.from!.toISOString().slice(0, 10)}::date` : Prisma.sql`TRUE`} AND ${"to" in f ? Prisma.sql`m."joinDate" <= ${f.to!.toISOString().slice(0, 10)}::date` : Prisma.sql`TRUE`})`;
      const inCenter = !("centerId" in f) ? Prisma.sql`TRUE` : f.centerId === "none" ? Prisma.sql`m."centerId" IS NULL` : Prisma.sql`m."centerId" = ${f.centerId}`;
      const n = (c: Prisma.Sql) => count(u, Prisma.sql`${period} AND ${inCenter} AND ${c}`);
      const r = await buildReport(u, f, TODAY);
      assert.equal(r.total, await n(Prisma.sql`TRUE`));
      // Secretariats: counted by the member's own center (scope); the level is any center.
      for (const x of r.secretariats.rows) {
        const sec = Prisma.sql`m."committeeId" = ${Number(x.key)}`;
        assert.equal(x.total, await n(sec));
        assert.equal(x.governorate, await n(Prisma.sql`${sec} AND m."committeeCenterId" IS NULL`));
        assert.equal(x.centers, await n(Prisma.sql`${sec} AND m."committeeCenterId" IS NOT NULL`));
        assert.equal(x.otherCenter, await n(Prisma.sql`${sec} AND m."committeeCenterId" IS NOT NULL AND m."committeeCenterId" IS DISTINCT FROM m."centerId"`));
      }
      assert.equal(r.secretariats.none, await n(Prisma.sql`m."committeeId" IS NULL`));
      assert.equal(r.secretariats.rows.reduce((s, x) => s + x.total, 0) + r.secretariats.none, r.total);
      for (const x of r.secretariatRoles) assert.equal(x.value, await n(Prisma.sql`m."committeeId" IS NOT NULL AND m."committeeRoleId" = ${Number(x.key)}`));
      for (const x of r.positions) assert.equal(x.value, await n(Prisma.sql`m."positionId" = ${Number(x.key)}`));
      for (const x of r.occupations) assert.equal(x.value, await n(Prisma.sql`m."occupationStatus"::text = ${x.key}`));
      for (const x of r.genders) assert.equal(x.value, await n(Prisma.sql`m."gender"::text = ${x.key}`));
      for (const x of r.status) assert.equal(x.value, await n(Prisma.sql`m."status"::text = ${x.key}`));
      for (const x of r.centers) assert.equal(x.value, await n(x.key === "none" ? Prisma.sql`m."centerId" IS NULL` : Prisma.sql`m."centerId" = ${Number(x.key)}`));
      for (const g of AGE_GROUPS) {
        const row = r.ages.find((a) => a.label === g.label);
        const age = Prisma.sql`date_part('year', age(${"2026-12-10"}::date, m."birthDate")) BETWEEN ${g.min} AND ${g.max ?? 200}`;
        assert.equal(row ? row.male + row.female : 0, await n(age), g.label);
      }
      for (const rows of [r.centers, r.positions, r.occupations, r.genders, r.status]) assert.equal(rows.reduce((s, x) => s + x.value, 0), r.total);
    }
});

test("report joins: months, then years for a long period; broken periods are empty", async () => {
  const months = (await buildReport(admin, { from: d(2025, 12, 1), to: d(2026, 1, 15) }, TODAY)).joins;
  assert.deepEqual(months.rows.map((r) => r.key), ["2025-12", "2026-01"]);
  assert.equal(months.rows[1]!.value, await count(admin, Prisma.sql`m."joinDate" BETWEEN '2026-01-01' AND '2026-01-15'`));
  const mid = (await buildReport(admin, { from: d(2026, 1, 15) }, TODAY)).joins.rows[0]!;
  assert.equal(mid.value, await count(admin, Prisma.sql`m."joinDate" BETWEEN '2026-01-15' AND '2026-01-31'`), "a period that starts mid-month");
  const years = (await buildReport(admin, { to: d(2026, 12, 10) }, TODAY)).joins;
  assert.equal(years.unit, "year");
  assert.equal(value(years.rows, "2015"), await count(admin, Prisma.sql`date_part('year', m."joinDate") = 2015`));
  const reversed = await buildReport(admin, { from: d(2026, 2, 1), to: d(2026, 1, 1) }, TODAY);
  assert.deepEqual([reversed.total, reversed.joins.rows.length, reversed.types.reduce((s, t) => s + t.activities, 0)], [0, 0, 0]);
});

test("report activities: held only (no cancelled or future), scoped attendance, participation per center", async () => {
  for (const [u, centerId, visible] of [
    [admin, undefined, ["a", "b", "confGov", "old"]], [admin, B, ["b", "confGov"]], [orgA, undefined, ["a", "confGov", "old"]], [orgA, B, []],
  ] as const) {
    const r = await buildReport(u, centerId ? { centerId } : {}, TODAY);
    if (u === orgA && centerId === B) {
      assert.deepEqual([r.total, r.centers.length, r.participation.length], [0, 0, 0], "a center outside the scope shows nothing");
      assert.equal(r.types.reduce((s, t) => s + t.attendance, 0), 0);
      continue;
    }
    const inCenter = centerId ? Prisma.sql`m."centerId" = ${centerId}` : Prisma.sql`TRUE`;
    const rows = await db.$queryRaw<{ centerId: number | null; type: string; memberId: string }[]>`
      SELECT m."centerId", a."type"::text AS type, m."id" AS "memberId" FROM "MemberActivity" x JOIN "Activity" a ON a."id" = x."activityId" JOIN "Member" m ON m."id" = x."memberId"
      WHERE ${scope(u)} AND ${inCenter} AND a."id" = ANY(${visible.map((k) => acts[k]!)})`;
    assert.equal(r.types.reduce((s, t) => s + t.activities, 0), visible.length);
    assert.equal(r.types.reduce((s, t) => s + t.attendance, 0), rows.length);
    assert.equal(r.participation.reduce((s, p) => s + p.attendance, 0), rows.length);
    assert.equal(r.participation.reduce((s, p) => s + p.participants, 0), new Set(rows.map((x) => x.memberId)).size);
    const rates = r.participation.map((p) => (p.members ? p.participants / p.members : 0));
    assert.deepEqual(rates, [...rates].sort((x, y) => y - x));
    assert.ok(rates.every((x) => x <= 1));
  }
  assert.deepEqual((await reportCenterOptions(orgA)).centers.map((c) => c.id), [A]);
});

test("age limits agree with the age shown in the member file, also on 29 February", () => {
  for (const today of [TODAY, d(2028, 2, 29), d(2027, 2, 28), d(2027, 3, 1)])
    for (const age of [18, 26, 36, 51])
      for (let k = -3; k <= 3; k++) {
        const born = new Date(bornOnOrBefore(today, age).getTime() + k * 86_400_000);
        assert.equal(born <= bornOnOrBefore(today, age), yearsBetween(born, today) >= age, `${born.toISOString()} ${today.toISOString()}`);
      }
});

test("card points: total and new members per month equal direct SQL; the last point is the card", async () => {
  const days = ["2026-07-10", "2026-08-10", "2026-09-10", "2026-10-10", "2026-11-10"];
  for (const u of users()) {
    const n = await dashboardNumbers(u, TODAY);
    assert.deepEqual([n.points.total.length, n.points.active.length, n.points.newMembers.length], [6, 6, 6]);
    assert.deepEqual([n.points.total[5], n.points.active[5], n.points.newMembers[5]], [n.total, n.active, n.newMembers]);
    for (const [k, day] of days.entries()) {
      assert.equal(n.points.total[k], await count(u, Prisma.sql`m."joinDate" <= ${day}::date`));
      assert.equal(n.points.active[k], await count(u, Prisma.sql`m."joinDate" <= ${day}::date AND m."status" = 'ACTIVE'`), "no status change logged yet");
    }
    assert.equal(n.points.newMembers[4], await count(u, Prisma.sql`m."joinDate" BETWEEN '2026-10-12' AND '2026-11-10'`));
  }
});

test("active members in the past come from the logged status changes", async () => {
  const m = await db.member.findFirstOrThrow({ where: { centerId: A, status: "ACTIVE", joinDate: d(2015, 6, 1) } });
  const before = (await dashboardNumbers(orgA, TODAY)).points.active;
  // really changed through the app, then dated in the past: stopped 10 Sep 23:30 Cairo, back on 1 Nov
  const change = async (status: "ACTIVE" | "INACTIVE", at: string) => {
    await setMemberStatus(admin, m.id, status);
    const row = await db.memberChangeLog.findFirstOrThrow({ where: { memberId: m.id, field: "status" }, orderBy: { createdAt: "desc" } });
    await db.memberChangeLog.update({ where: { id: row.id }, data: { changedAt: new Date(at) } });
  };
  await change("INACTIVE", "2026-09-10T20:30:00Z");
  await change("ACTIVE", "2026-11-01T10:00:00Z");
  const after = (await dashboardNumbers(orgA, TODAY)).points.active;
  assert.deepEqual(after, before.map((v, i) => (i === 2 || i === 3 ? v - 1 : v)), "inactive on 10 Sep and 10 Oct only");
  assert.deepEqual((await dashboardNumbers(viewer, TODAY)).points.active.length, 6);
});

test("completeness history: recorded once a day, scoped, unknown months stay unknown", async () => {
  assert.deepEqual(await completenessHistory(admin, TODAY), [null, null, null, null, null]);
  await Promise.all([recordCompleteness(d(2026, 11, 9)), recordCompleteness(d(2026, 11, 9))]);
  for (const u of users()) {
    const c = await dataCompleteness(u);
    const h = await completenessHistory(u, TODAY);
    assert.deepEqual(h, [null, null, null, null, c.total ? c.complete / c.total : null]);
  }
  // a later visit on the same day changes nothing; today's row is not a past month
  const rows = () => db.$queryRaw<unknown[]>`SELECT * FROM "CompletenessDaily" ORDER BY "day", "centerId"`;
  const kept = await rows();
  await recordCompleteness(d(2026, 11, 9));
  assert.deepEqual(await rows(), kept);
  await recordCompleteness(TODAY);
  assert.equal((await completenessHistory(admin, TODAY)).filter((x) => x !== null).length, 1);
});

test("donut: top rows + «أخرى», which never hides a single row or a member", () => {
  const rows = [9, 7, 5, 3, 1, 0].map((value, i) => ({ key: String(i), label: `م${i}`, value }));
  assert.deepEqual(topRows(rows, 3).map((r) => [r.key, r.value]), [["0", 9], ["1", 7], ["2", 5], ["other", 4]]);
  assert.deepEqual(topRows(rows, 4).map((r) => r.key), ["0", "1", "2", "3", "4"]);
});

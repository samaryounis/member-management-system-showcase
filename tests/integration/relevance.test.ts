import { before, test } from "node:test";
import assert from "node:assert/strict";
import type { Prisma } from "@prisma/client";
import { normalizeArabic } from "../../src/lib/arabic";
import { hashNationalId } from "../../src/lib/crypto";
import { MISSING_FILTERS } from "../../src/lib/missing-data";
import type { SessionUser } from "../../src/lib/permissions";
import { parseMemberListQuery, type MemberFilters, type MemberSort } from "../../src/lib/validation/member-filters";
import { exportMembersCsv } from "../../src/server/export/members-export";
import { buildMemberWhere, listAllMembers, quickSearch, searchMembers } from "../../src/server/members/query";
import { relevanceIds } from "../../src/server/members/relevance";
import { whereToSql } from "../../src/server/members/where-sql";
import { db, makeOrigins, makeUser, resetDatabase } from "./helpers";

/** «الأقرب للبحث» (SPEC §7). Synthetic names only. */

let admin: SessionUser, entry: SessionUser, viewer: SessionUser, nobody: SessionUser;
let centerA: number, centerB: number, unit: number, pos: number, committee: number, role: number, activity: string;
let origins: Awaited<ReturnType<typeof makeOrigins>>;
const NID = "29001152599133";

const NAMES = [
  "نهى شعبان يوسف حسانين", "إبراهيم شعبان محمود علي", "شعبان يوسف حسن", "شعبان أحمد علي", "شعبانة كامل سعد", "سعد كامل شعبان", "سعد كامل نصر شعبان",
  "إبراهيم أسامة أحمد النجار", "أحمد كمال يوسف", "احمد بدر سعيد", "أحمدي سالم فتحي", "إبراهيم أحمد سالم", "بدر سالم الأحمدي", "بدر أحمدين سالم",
  "محمد أحمد سعيد", "محمد أحمد", "محمد أحمدي كرم", "محمد علي أحمد", "محمد بدر الأحمد", "أحمد محمد سعيد", "كرم محمد أحمد",
  "محمد محمد كرم", "كرم عبد الله نصر", "كرم عبدالله بدر", "عبد الله كرم نصر", "كرم بدر نصر الله عبد",
];

before(async () => {
  await resetDatabase();
  origins = await makeOrigins();
  centerA = (await db.center.create({ data: { name: "ديروط", sortOrder: 1 } })).id;
  centerB = (await db.center.create({ data: { name: "منفلوط", sortOrder: 2 } })).id;
  unit = (await db.village.create({ data: { name: "قرية تجريبية", nameNormalized: "قريه تجريبيه", centerId: centerA } })).id;
  pos = (await db.partyPosition.create({ data: { name: "عضو", sortOrder: 1 } })).id;
  committee = (await db.committee.create({ data: { name: "أمانة الشباب", sortOrder: 1 } })).id;
  role = (await db.committeeRole.create({ data: { name: "عضو", sortOrder: 1 } })).id;
  admin =await makeUser("SUPER_ADMIN");
  entry = await makeUser("DATA_ENTRY", { centerIds: [centerA] });
  viewer = await makeUser("READ_ONLY", { centerIds: [centerB] });
  nobody = await makeUser("DATA_ENTRY", { centerIds: [] });
  activity = (await db.activity.create({ data: { title: "اجتماع", type: "MEETING", date: new Date(Date.UTC(2024, 0, 1)), centerId: centerB, createdById: admin.id } })).id;
  const gov = await db.activity.create({ data: { title: "مؤتمر", type: "CONFERENCE", date: new Date(Date.UTC(2024, 1, 1)), createdById: admin.id } });
  for (const [i, fullName] of NAMES.entries()) {
    const m = await db.member.create({
      data: {
        fullName, nameNormalized: normalizeArabic(fullName), partyCode: i === 5 ? null : String(700000 + i),
        nationalIdEncrypted: "v1:test", nationalIdHash: i === 0 ? hashNationalId(NID) : `test-${i}`, nationalIdLast4: "0000",
        birthDate: new Date(Date.UTC(1990, 0, 15)), gender: "MALE", phone: `0101000${String(i).padStart(4, "0")}`,
        originGovernorateId: i % 4 ? origins.asyut : origins.cairo, originDistrictId: i % 4 ? origins.dairut : null, originDistrictOther: i % 4 ? null : "غير مدرج",
        centerId: i % 5 === 4 ? null : i % 2 ? centerB : centerA, partyUnitId: i % 5 !== 4 && i % 4 === 0 ? unit : null,
        positionId: pos, ...(i % 3 ? {} : { committeeId: committee, committeeRoleId: role, committeeCenterId: i % 2 ? centerA : null }), occupationStatus: i % 2 ? "STUDENT" : "RETIRED",
        joinDate: new Date(Date.UTC(2010 + i, 0, 1)), status: i % 3 ? "ACTIVE" : "INACTIVE", formType: "FIRST_TIME",
      },
    });
    for (const a of i % 2 ? [activity, gov.id] : [gov.id]) await db.memberActivity.create({ data: { memberId: m.id, activityId: a, addedById: admin.id } });
  }
});

const list = async (filters: MemberFilters, user = admin, sort: MemberSort = "relevance") =>
  (await searchMembers(user, { filters, sort, pageSize: 100, page: 1 })).rows.map((r) => r.fullName);

test("«شعبان»: first name, then first name starting with it, then 2nd, 3rd, 4th name", async () => {
  assert.deepEqual(await list({ q: "شعبان" }), [
    "شعبان أحمد علي", "شعبان يوسف حسن", "شعبانة كامل سعد", "إبراهيم شعبان محمود علي", "نهى شعبان يوسف حسانين", "سعد كامل شعبان", "سعد كامل نصر شعبان",
  ]);
});

test("«احمد»: أحمد … before إبراهيم أسامة أحمد, in quick search and every list; أ / ا are the same", async () => {
  const r = await list({ name: "احمد" });
  assert.deepEqual(r.slice(0, 4), ["احمد بدر سعيد", "أحمد كمال يوسف", "أحمد محمد سعيد", "أحمدي سالم فتحي"]);
  const at = (n: string) => r.indexOf(n);
  assert.ok(at("إبراهيم أحمد سالم") < at("إبراهيم أسامة أحمد النجار"), "father before grandfather");
  assert.ok(at("إبراهيم أسامة أحمد النجار") < at("بدر أحمدين سالم"), "whole word before a word that starts with it");
  assert.ok(at("بدر أحمدين سالم") < at("بدر سالم الأحمدي"), "start of a word before inside a word");
  assert.deepEqual(await list({ name: "أَحْمَد" }), r);
  const quick = (await quickSearch(admin, "احمد")).map((m) => m.fullName);
  assert.deepEqual(quick, r.slice(0, 8));
  assert.deepEqual((await listAllMembers(admin, { name: "احمد" }, "relevance")).rows.map((m) => m.fullName), r, "print list");
  const csv = (await exportMembersCsv(admin, { name: "احمد" }, "relevance", "browse")).csv.trim().split("\r\n").slice(1);
  assert.deepEqual(csv.map((l) => l.split(",")[1]), r, "export");
});

test("«محمد احمد»: the full name, names starting with the words in order, then the rest", async () => {
  const r = await list({ q: "محمد احمد" });
  assert.deepEqual(r, [
    "محمد أحمد", "محمد أحمد سعيد", "محمد أحمدي كرم", "محمد علي أحمد", "محمد بدر الأحمد", "كرم محمد أحمد", "أحمد محمد سعيد",
  ]);
  assert.equal((await list({ q: "محمد محمد" }))[0], "محمد محمد كرم", "son and father with the same name");
});

test("compound names: «عبدالله» = «عبد الله», and it counts as one name", async () => {
  const r = await list({ q: "عبدالله" });
  assert.deepEqual(r, ["عبد الله كرم نصر", "كرم عبد الله نصر", "كرم عبدالله بدر"]);
  assert.deepEqual((await list({ q: "عبد الله" })).slice(0, 3), r, "typed as two words: same people first");
});

test("the ranked list holds exactly the same members as the filters, for every filter and role", async () => {
  const filters: MemberFilters[] = [
    {}, { centerId: centerA }, { centerId: centerB }, { centerId: "none" }, { partyUnitId: unit }, { partyUnitId: "none" },
    { originGovernorateId: origins.cairo }, { originGovernorateId: origins.cairo, originDistrictId: "other" }, { originDistrictId: origins.dairut },
    { positionId: pos }, { committeeId: committee }, { committeeLevel: "gov" }, { committeeLevel: centerA }, { committeeRoleId: role }, { occupationStatus: "STUDENT" }, { status: "INACTIVE" },
    { joinFrom: new Date(Date.UTC(2015, 0, 1)) }, { joinFrom: new Date(Date.UTC(2015, 0, 1)), joinTo: new Date(Date.UTC(2020, 0, 1)) },
    { consentMissing: true }, ...MISSING_FILTERS.map((missing) => ({ missing })), { activityId: activity }, { minActivities: 2 }, { minActivities: 9 }, { partyCode: "7000" }, { partyCode: "700001" },
    { phone: "01010000001" }, { nationalId: NID }, { status: "ACTIVE", centerId: centerB, minActivities: 2, activityId: activity },
  ];
  let found = 0;
  for (const user of [admin, entry, viewer, nobody]) {
    for (const f of filters) {
      const where = await buildMemberWhere(user, { ...f, name: "م" });
      const expected = (await db.member.findMany({ where, select: { id: true } })).map((m) => m.id).sort();
      const ranked = await relevanceIds(where, ["م"], { skip: 0, take: 1000 });
      assert.deepEqual([...ranked].sort(), expected, `${user.role} ${JSON.stringify(f)}`);
      found += expected.length;
    }
  }
  assert.ok(found > 100, "the comparison was not empty");
  assert.deepEqual(await list({ name: "احمد" }, nobody), []);
});

test("a filter the translator does not know is refused, never skipped", () => {
  const bad: Prisma.MemberWhereInput[] = [
    { fullName: "x" }, { NOT: { status: "ACTIVE" } }, { partyCode: { endsWith: "1" } }, { status: undefined }, { partyCode: {} },
    { activities: { none: {} } }, { activities: { some: { activityId: "x" } } },
    { activities: { some: { activityId: "x", activity: {}, participationRole: undefined } } }, { AND: [{ center: { name: "x" } }] },
  ];
  for (const w of bad) assert.throws(() => whereToSql(w), /where-sql/, JSON.stringify(w));
});

test("paging: correct totals, no member twice or missing; picked sorts still work", async () => {
  const whole = await list({ q: "ا" });
  const p1 = await searchMembers(admin, { filters: { q: "ا" }, sort: "relevance", pageSize: 25, page: 1 });
  assert.equal(p1.total, whole.length);
  const ids: string[] = [];
  const where = await buildMemberWhere(admin, { q: "ا" });
  for (let skip = 0; skip < whole.length; skip += 4) ids.push(...(await relevanceIds(where, ["ا"], { skip, take: 4 })));
  assert.deepEqual([ids.length, new Set(ids).size], [whole.length, whole.length]);
  const byDate = await list({ q: "شعبان" }, admin, "joinDateAsc");
  assert.equal(byDate[0], "نهى شعبان يوسف حسانين");
});

test("codes, phone and national ID searches are unchanged", async () => {
  const quick = async (q: string, user = admin) => (await quickSearch(user, q)).map((m) => m.fullName);
  assert.deepEqual(await quick("700001"), [NAMES[1]]);
  assert.equal((await quick("7000")).length, 8);
  assert.deepEqual(await quick(NID), [NAMES[0]]);
  for (const q of ["01010000001", "+20 101 000 0001", "0020 101 000 0001"]) assert.deepEqual(await quick(q), [NAMES[1]], q);
  assert.deepEqual(await quick("01010000001", viewer), [], "Read Only can't search by phone");
  assert.equal(parseMemberListQuery({ q: "700001" }).sort, "newest");
});

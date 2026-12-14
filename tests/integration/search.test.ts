import { before, test } from "node:test";
import assert from "node:assert/strict";
import { normalizeArabic } from "../../src/lib/arabic";
import { hashNationalId } from "../../src/lib/crypto";
import type { SessionUser } from "../../src/lib/permissions";
import type { MemberFilters, MemberListQuery } from "../../src/lib/validation/member-filters";
import { browseTree, resolveBrowseGroup } from "../../src/server/browse/queries";
import { auditFilterDetails, exportMembersCsv } from "../../src/server/export/members-export";
import { MAX_PER_HOUR, nationalIdSearchProblem } from "../../src/server/members/national-id-search";
import { quickSearch, QUICK_SEARCH_LIMIT, searchMembers } from "../../src/server/members/query";
import { importVillagesCsv, previewVillagesCsv } from "../../src/server/structure/villages-csv";
import { UserFacingError } from "../../src/server/result";
import { db, makeOrigins, makeUser, resetDatabase } from "./helpers";

let origins: Awaited<ReturnType<typeof makeOrigins>>;
let admin: SessionUser, entryA: SessionUser, viewerAll: SessionUser, orgExport: SessionUser;
let centerA: number, centerB: number, villageA1: number, villageA2: number, villageB1: number, pos1: number, pos2: number, committee: number, role: number;
let activityA: string, activityGov: string;
const ids: Record<string, string> = {};

// Synthetic national IDs: serial 99xx (clearly fake), born 1990-01-15 in Asyut.
const nid = (n: number) => `290011525${String(9900 + n).padStart(4, "0")}${n % 2 ? 3 : 2}`;
let serial = 0;

async function member(
  key: string,
  fullName: string,
  extra: Partial<{
    centerId: number | null;
    partyUnitId: number | null;
    partyCode: string | null;
    phone: string;
    phone2: string | null;
    positionId: number;
    committeeId: number | null;
    /** the secretariat's level: null = the governorate */
    committeeCenterId: number | null;
    status: "ACTIVE" | "INACTIVE";
    occupationStatus: "EMPLOYED" | "STUDENT" | "GRADUATE" | "NOT_WORKING" | "RETIRED";
    joinDate: Date;
    consent: boolean;
    originGovernorateId: number;
    originDistrictId: number | null;
    originDistrictOther: string | null;
  }> = {},
) {
  serial++;
  const consent = extra.consent ?? true;
  const m = await db.member.create({
    data: {
      partyCode: extra.partyCode === undefined ? String(500000 + serial) : extra.partyCode,
      fullName,
      nameNormalized: normalizeArabic(fullName),
      nationalIdEncrypted: "v1:test",
      nationalIdHash: hashNationalId(nid(serial)),
      nationalIdLast4: nid(serial).slice(-4),
      birthDate: new Date(Date.UTC(1990, 0, 15)),
      gender: "MALE",
      phone: extra.phone ?? `0101000${String(serial).padStart(4, "0")}`,
      phone2: extra.phone2 ?? null,
      originGovernorateId: extra.originGovernorateId ?? origins.asyut,
      originDistrictId: extra.originDistrictId === undefined ? origins.dairut : extra.originDistrictId,
      originDistrictOther: extra.originDistrictOther ?? null,
      centerId: extra.centerId === undefined ? centerA : extra.centerId,
      partyUnitId: extra.partyUnitId ?? null,
      positionId: extra.positionId ?? pos1,
      ...(extra.committeeId ? { committeeId: extra.committeeId, committeeCenterId: extra.committeeCenterId ?? null, committeeRoleId: role } : {}),
      occupationStatus: extra.occupationStatus ?? "NOT_WORKING",
      joinDate: extra.joinDate ?? new Date(Date.UTC(2020, 0, 1)),
      status: extra.status ?? "ACTIVE",
      formType: "FIRST_TIME",
      ...(consent ? { consentDate: new Date(Date.UTC(2020, 0, 1)), consentMethod: "PAPER_FORM" as const, consentRecordedById: admin.id } : {}),
    },
  });
  ids[key] = m.id;
  return m;
}

const q = (filters: MemberFilters, extra: Partial<MemberListQuery> = {}): MemberListQuery => ({ filters, sort: "name", pageSize: 25, page: 1, ...extra });
const names = async (user: SessionUser, filters: MemberFilters) => (await searchMembers(user, q(filters, { pageSize: 100 }))).rows.map((r) => r.fullName).sort();
const total = async (user: SessionUser, filters: MemberFilters) => (await searchMembers(user, q(filters))).total;

before(async () => {
  await resetDatabase();
  origins = await makeOrigins();
  centerA = (await db.center.create({ data: { name: "ديروط", sortOrder: 1 } })).id;
  centerB = (await db.center.create({ data: { name: "منفلوط", sortOrder: 2 } })).id;
  const village = async (name: string, centerId: number) => (await db.village.create({ data: { name, nameNormalized: normalizeArabic(name), centerId } })).id;
  villageA1 = await village("النخيلة", centerA);
  villageA2 = await village("دشلوط", centerA);
  villageB1 = await village("النخيلة", centerB);
  pos1 = (await db.partyPosition.create({ data: { name: "عضو", sortOrder: 1 } })).id;
  pos2 = (await db.partyPosition.create({ data: { name: "أمين قرية", sortOrder: 2 } })).id;
  committee = (await db.committee.create({ data: { name: "أمانة الشباب", sortOrder: 1 } })).id;
  role = (await db.committeeRole.create({ data: { name: "عضو", sortOrder: 1 } })).id;
  admin =await makeUser("SUPER_ADMIN");
  entryA = await makeUser("DATA_ENTRY", { centerIds: [centerA] });
  viewerAll = await makeUser("READ_ONLY", { allCenters: true });
  orgExport = await makeUser("ORG_ADMIN", { allCenters: true, canExport: true });

  await member("ahmedHamza", "أحمد محمد علي حسن", { partyUnitId: villageA1, phone: "01011112222", phone2: "01233334444", partyCode: "048213" });
  await member("ahmedPlain", "احمد محمود سيد علي", { partyUnitId: villageA1, positionId: pos2, committeeId: committee });
  // A ديروط member in منفلوط's secretariat: the level is information only.
  await member("mohamed", "محمد أحمد إبراهيم", { partyUnitId: villageA2, occupationStatus: "STUDENT", joinDate: new Date(Date.UTC(2023, 5, 1)), committeeId: committee, committeeCenterId: centerB });
  await member("fatma", "فاطمة الزهراء علي", { partyUnitId: null, status: "INACTIVE", consent: false });
  await member("inB", "أحمد سعيد عبد الله", { centerId: centerB, partyUnitId: villageB1, phone: "01155556666" });
  await member("noCenter", "أحمد كمال يوسف", { centerId: null, partyCode: null, originGovernorateId: origins.cairo, originDistrictId: null, originDistrictOther: "حي غير مدرج" });
  await member("cairo", "سيد عبد الرحيم", { originGovernorateId: origins.cairo, originDistrictId: origins.heliopolis });
  // 30 more in center A for paging
  for (let i = 1; i <= 30; i++) await member(`bulk${i}`, `عضو تجريبي للصفحات ${i}`, { partyUnitId: i % 2 ? villageA2 : null });

  activityA = (await db.activity.create({ data: { title: "اجتماع ديروط", type: "MEETING", date: new Date(Date.UTC(2024, 0, 10)), centerId: centerA, createdById: admin.id } })).id;
  activityGov = (await db.activity.create({ data: { title: "مؤتمر المحافظة", type: "CONFERENCE", date: new Date(Date.UTC(2024, 2, 10)), createdById: admin.id } })).id;
  const attend = (memberKey: string, activityId: string) => db.memberActivity.create({ data: { memberId: ids[memberKey]!, activityId, addedById: admin.id } });
  await attend("ahmedHamza", activityA);
  await attend("ahmedHamza", activityGov);
  await attend("mohamed", activityGov);
  await attend("inB", activityGov);
});

test("Arabic variants: احمد finds أحمد and احمد; diacritics and ة/ه don't matter", async () => {
  const found = await names(admin, { name: "احمد" });
  assert.ok(found.includes("أحمد محمد علي حسن") && found.includes("احمد محمود سيد علي") && found.includes("محمد أحمد إبراهيم"));
  assert.deepEqual(await names(admin, { name: "أحمد" }), found, "أ and ا give the same result");
  assert.deepEqual(await names(admin, { name: "أَحْمَد" }), found, "diacritics are ignored");
  assert.deepEqual(await names(admin, { name: "فاطمه" }), ["فاطمة الزهراء علي"]);
});

test("multi-word names: every word must match, in any order", async () => {
  assert.deepEqual(await names(admin, { name: "محمد علي" }), ["أحمد محمد علي حسن"]);
  assert.deepEqual(await names(admin, { name: "علي محمد" }), ["أحمد محمد علي حسن"]);
  assert.deepEqual(await names(admin, { name: "احمد ابراهيم" }), ["محمد أحمد إبراهيم"]);
  assert.deepEqual(await names(admin, { name: "احمد غيرموجود" }), []);
  assert.deepEqual(await names(admin, { name: "%" }), (await names(admin, {})), "LIKE wildcards are stripped, not used");
});

test("national ID: exact match only (through the HMAC)", async () => {
  assert.equal(await total(admin, { q: nid(1) }), 1);
  assert.equal(await total(admin, { nationalId: nid(1).slice(0, 7) + " " + nid(1).slice(7) }), 1, "spaces ignored");
  assert.equal(await total(admin, { nationalId: nid(1).slice(0, 13) }), 0, "partial ID finds nothing");
  assert.equal(await total(admin, { nationalId: "29001152599999" }), 0);
});

const searches = (u: SessionUser, action = "nationalId.search") => db.auditLog.count({ where: { actorId: u.id, action } });

test("national ID: Read Only can't search by it, in any box", async () => {
  assert.equal(await total(viewerAll, { q: nid(1) }), 0);
  assert.equal(await total(viewerAll, { nationalId: nid(1) }), 0);
  assert.deepEqual(await quickSearch(viewerAll, nid(1)), []);
  assert.ok(await nationalIdSearchProblem(viewerAll, { q: nid(1) }), "the page gets a message");
});

test("national ID: every search is audited once, without the number", async () => {
  const org = await makeUser("ORG_ADMIN", { allCenters: true });
  assert.equal(await total(org, { q: nid(1) }), 1);
  assert.equal(await total(org, { nationalId: nid(1) }), 1); // Enter after the quick search, next page, refresh
  assert.equal(await searches(org), 1, "the same number again at once is the same search");
  assert.equal(await total(org, { q: nid(2) }), 1);
  assert.equal(await searches(org), 2);
  await total(org, { name: "احمد" });
  await total(org, { nationalId: nid(1).slice(0, 13) });
  assert.equal(await searches(org), 2, "other searches are not logged");
  const rows = await db.auditLog.findMany({ where: { actorId: org.id } });
  const text = JSON.stringify(rows.map((r) => [r.summary, r.details, r.entityId]));
  assert.ok(!/\d{5}/.test(text) && !text.includes(hashNationalId(nid(1))), text);
});

test("national ID: Data Entry is limited per hour, also with parallel requests; admins are not", async () => {
  const entry = await makeUser("DATA_ENTRY", { centerIds: [centerA] });
  const guess = (n: number) => `290011525${String(n).padStart(5, "0")}`;
  assert.equal(await total(entry, { q: nid(1) }), 1, "exact match works");
  const problems = await Promise.all(Array.from({ length: MAX_PER_HOUR + 5 }, (_, i) => nationalIdSearchProblem(entry, { q: guess(i) })));
  assert.equal(problems.filter((p) => p === null).length, MAX_PER_HOUR - 1);
  assert.equal(await searches(entry), MAX_PER_HOUR);
  assert.equal(await searches(entry, "nationalId.search.limited"), 1, "the refusal is logged once");
  assert.equal(await total(entry, { nationalId: nid(1) }), 0, "a real number finds nothing after the limit");
  assert.ok((await total(entry, { name: "احمد" })) > 0, "other searches still work");
  await db.auditLog.updateMany({ where: { actorId: entry.id }, data: { createdAt: new Date(Date.now() - 3_700_000) } });
  assert.equal(await total(entry, { q: nid(3) }), 1, "an hour later it works again");
  const org = await makeUser("ORG_ADMIN", { allCenters: true });
  for (let i = 0; i <= MAX_PER_HOUR; i++) assert.equal(await nationalIdSearchProblem(org, { q: guess(i) }), null);
});

test("phone: matches phone and phone2 (+20 form too); Read Only can't search by phone", async () => {
  assert.deepEqual(await names(entryA, { q: "01011112222" }), ["أحمد محمد علي حسن"]);
  assert.deepEqual(await names(entryA, { phone: "+20 123 333 4444" }), ["أحمد محمد علي حسن"], "second phone");
  assert.equal(await total(viewerAll, { q: "01011112222" }), 0, "Read Only: no phone search");
  assert.equal(await total(viewerAll, { phone: "01011112222" }), 0);
  assert.equal(await total(entryA, { q: "01155556666" }), 0, "member of another center stays hidden");
});

test("party code: exact for 6 digits, prefix for 3–5, leading zero kept", async () => {
  assert.deepEqual(await names(admin, { q: "048213" }), ["أحمد محمد علي حسن"]);
  assert.deepEqual(await names(admin, { partyCode: "٠٤٨" }), ["أحمد محمد علي حسن"]);
  assert.equal(await total(admin, { q: "48213" }), 0, "without the leading zero it is another code (prefix)");
  assert.equal(await total(admin, { partyCode: "5000" }), 35, "prefix: 500001…500037 minus the two members without a generated code");
  assert.equal(await total(admin, { partyCode: "50000" }), 7, "500001…500009 minus serial 1 (048213) and 6 (no code)");
});

test("pagination: totals, page sizes, last page, out-of-range page clamps", async () => {
  const all = await total(entryA, {});
  assert.equal(all, 5 + 30, "entryA sees only center A");
  const p1 = await searchMembers(entryA, q({}, { pageSize: 25, page: 1 }));
  const p2 = await searchMembers(entryA, q({}, { pageSize: 25, page: 2 }));
  assert.equal(p1.rows.length, 25);
  assert.equal(p2.rows.length, all - 25);
  assert.equal(new Set([...p1.rows, ...p2.rows].map((r) => r.id)).size, all, "no row twice, none missing");
  const far = await searchMembers(entryA, q({}, { page: 99 }));
  assert.equal(far.page, 2);
  assert.equal(far.rows.length, all - 25);
  assert.equal((await searchMembers(entryA, q({}, { pageSize: 50 }))).rows.length, all);
});

test("scope: filters never widen it; أمانة المحافظة only for all-centers users", async () => {
  assert.equal(await total(entryA, { centerId: centerB }), 0);
  assert.equal(await total(entryA, { centerId: "none" }), 0);
  assert.equal(await total(entryA, { name: "أحمد سعيد" }), 0);
  assert.equal(await total(viewerAll, { centerId: "none" }), 1);
  assert.equal(await total(admin, {}), 37);
  assert.ok((await quickSearch(entryA, "احمد")).every((r) => r.center === "ديروط"));
});

test("structure, origin and other filters", async () => {
  assert.equal(await total(admin, { centerId: centerA, partyUnitId: villageA1 }), 2);
  assert.equal(await total(admin, { centerId: centerA, partyUnitId: "none" }), 1 + 1 + 15, "fatma + cairo + even bulk rows");
  assert.equal(await total(admin, { originGovernorateId: origins.cairo }), 2);
  assert.deepEqual(await names(admin, { originGovernorateId: origins.cairo, originDistrictId: "other" }), ["أحمد كمال يوسف"]);
  assert.deepEqual(await names(admin, { originGovernorateId: origins.cairo, originDistrictId: origins.heliopolis }), ["سيد عبد الرحيم"]);
  assert.deepEqual(await names(admin, { positionId: pos2 }), ["احمد محمود سيد علي"]);
  assert.deepEqual(await names(admin, { committeeId: committee }), ["احمد محمود سيد علي", "محمد أحمد إبراهيم"]);
  assert.deepEqual(await names(admin, { committeeId: committee, committeeLevel: "gov" }), ["احمد محمود سيد علي"]);
  assert.deepEqual(await names(admin, { committeeLevel: centerB }), ["محمد أحمد إبراهيم"]);
  assert.deepEqual(await names(admin, { committeeRoleId: role }), ["احمد محمود سيد علي", "محمد أحمد إبراهيم"]);
  // Scope is the member's own center: a ديروط user finds them by the منفلوط level, a منفلوط-only user would not.
  assert.deepEqual(await names(entryA, { committeeLevel: centerB }), ["محمد أحمد إبراهيم"]);
  assert.deepEqual(await names(admin, { occupationStatus: "STUDENT" }), ["محمد أحمد إبراهيم"]);
  assert.deepEqual(await names(admin, { status: "INACTIVE" }), ["فاطمة الزهراء علي"]);
  assert.deepEqual(await names(admin, { consentMissing: true }), ["فاطمة الزهراء علي"]);
  assert.deepEqual(await names(admin, { joinFrom: new Date(Date.UTC(2023, 0, 1)) }), ["محمد أحمد إبراهيم"]);
  assert.equal(await total(admin, { joinTo: new Date(Date.UTC(2022, 0, 1)) }), 36);
});

test("activities: attended filter, minimum count, sort by activity count; scoped users only see their activities", async () => {
  assert.deepEqual(await names(admin, { activityId: activityGov }), ["أحمد سعيد عبد الله", "أحمد محمد علي حسن", "محمد أحمد إبراهيم"]);
  assert.deepEqual(await names(entryA, { activityId: activityGov }), ["أحمد محمد علي حسن", "محمد أحمد إبراهيم"]);
  assert.deepEqual(await names(admin, { minActivities: 2 }), ["أحمد محمد علي حسن"]);
  const sorted = await searchMembers(admin, q({}, { sort: "activities" }));
  assert.deepEqual(sorted.rows.slice(0, 4).map((r) => r.activityCount), [2, 1, 1, 0]);
  assert.equal(sorted.rows[0]!.fullName, "أحمد محمد علي حسن");
});

test("quick search: max 8, scoped, no phone or national ID in the result", async () => {
  const r = await quickSearch(admin, "عضو");
  assert.equal(r.length, QUICK_SEARCH_LIMIT);
  assert.deepEqual(Object.keys(r[0]!).sort(), ["center", "fullName", "hasPhoto", "id", "partyCode", "status"]);
  assert.deepEqual(await quickSearch(admin, "  "), []);
  assert.equal((await quickSearch(viewerAll, "احمد كمال"))[0]?.center, null, "أمانة المحافظة member: center null");
  assert.deepEqual(await quickSearch(entryA, "احمد كمال"), []);
});

test("browse: tree counts equal the member lists; scope and «أمانة المحافظة» card", async () => {
  const tree = await browseTree(admin);
  for (const c of tree.centers) {
    assert.equal(c.total, await total(admin, { centerId: c.id }), `center ${c.name}`);
    for (const v of c.villages) assert.equal(v.total, await total(admin, { centerId: c.id, partyUnitId: v.id }), `village ${v.name}`);
    assert.equal(c.noVillage, await total(admin, { centerId: c.id, partyUnitId: "none" }));
    assert.equal(c.total, c.villages.reduce((n, v) => n + v.total, 0) + c.noVillage, "villages + none = center");
  }
  assert.deepEqual(tree.noCenter, { total: 1, active: 1 });
  const a = tree.centers.find((c) => c.id === centerA)!;
  assert.equal(a.active, a.total - 1, "fatma is inactive");

  const scoped = await browseTree(entryA);
  assert.deepEqual(scoped.centers.map((c) => c.id), [centerA]);
  assert.equal(scoped.noCenter, null);

  assert.equal(await resolveBrowseGroup(entryA, String(centerB)), "forbidden");
  assert.equal(await resolveBrowseGroup(entryA, "none"), "forbidden");
  assert.equal(await resolveBrowseGroup(admin, String(centerA), String(villageB1)), "notFound", "village of another center");
  assert.equal(await resolveBrowseGroup(admin, "none", "1"), "notFound", "أمانة المحافظة has no villages");
  assert.equal(await resolveBrowseGroup(admin, "abc"), "notFound");
  assert.equal(await resolveBrowseGroup(admin, "999999"), "notFound");
  const g = await resolveBrowseGroup(entryA, String(centerA), String(villageA1));
  assert.ok(typeof g === "object" && g.village?.name === "النخيلة");
});

test("export: scoped rows, formula-safe CSV, audited without personal data", async () => {
  const before = await db.auditLog.count({ where: { action: "member.export" } });
  const { csv, rows } = await exportMembersCsv(orgExport, { centerId: centerA, partyUnitId: villageA1, name: "احمد" }, "name", "browse");
  assert.equal(rows, 2);
  assert.ok(csv.startsWith("﻿"));
  assert.ok(csv.includes("048213") && csv.includes("النخيلة") && !csv.includes("01011112222"), "code yes, phone no");
  const log = await db.auditLog.findFirstOrThrow({ where: { action: "member.export" }, orderBy: { createdAt: "desc" } });
  assert.equal(await db.auditLog.count({ where: { action: "member.export" } }), before + 1);
  const text = JSON.stringify([log.summary, log.details]);
  assert.ok(!text.includes("احمد") && !text.includes("أحمد"), "the typed name is not in the audit");
  assert.ok(text.includes("name=[set]") && text.includes(`center=${centerA}`));
  assert.deepEqual(auditFilterDetails({ q: "01011112222", status: "ACTIVE" }), ["q=[set]", "status=ACTIVE"]);
});

const csvFile = (text: string, name = "villages.csv") => new File([new TextEncoder().encode(text)], name, { type: "text/csv" });

test("villages CSV: preview reports every problem; confirm adds the valid rows only, audited", async () => {
  const text = [
    "center,village",
    "ديروط,قرية جديدة أ", // ok
    "ديروط,قريه جديده ا", // same after normalization → duplicate in file
    "ديروط,النخيله", // already exists in ديروط
    "منفلوط,قرية جديدة أ", // same name, other center → ok
    "مركز غير موجود,قرية", // unknown center
    "ديروط,ق", // too short
    "ديروط,قرية <script>", // bad characters
    "ديروط,قرية, زائدة", // three columns
    "  ديروط , قرية بمسافات  ", // trimmed → ok
  ].join("\r\n");
  const p = await previewVillagesCsv(csvFile(text));
  assert.equal(p.total, 9);
  assert.equal(p.valid, 3);
  assert.deepEqual(p.errors.map((e) => e.line), [3, 4, 6, 7, 8, 9]);
  assert.match(p.errors[0]!.message, /مكررة في الملف/);
  assert.match(p.errors[1]!.message, /موجودة بالفعل/);
  assert.match(p.errors[2]!.message, /غير موجود/);
  assert.deepEqual(p.perCenter, [{ center: "ديروط", count: 2 }, { center: "منفلوط", count: 1 }]);

  const r = await importVillagesCsv(admin, csvFile(text));
  assert.deepEqual(r, { created: 3, skipped: 6 });
  assert.equal(await db.village.count({ where: { centerId: centerA } }), 4);
  const log = await db.auditLog.findFirstOrThrow({ where: { action: "village.import" } });
  assert.deepEqual(log.details, { created: 3, skipped: 6 });

  // Same file again: everything now exists → nothing to import.
  await assert.rejects(importVillagesCsv(admin, csvFile(text)), (e) => e instanceof UserFacingError && /لا توجد صفوف صالحة/.test(e.message));
  await assert.rejects(previewVillagesCsv(csvFile(text, "villages.xlsx")), /بصيغة CSV/);
  await assert.rejects(previewVillagesCsv(new File([new Uint8Array([0xff, 0xfe, 0x41])], "bad.csv")), /UTF-8/);
  await assert.rejects(previewVillagesCsv(csvFile("center,village\n")), /لا يحتوي على صفوف/);
  // Arabic header and semicolons are accepted.
  const ar = await previewVillagesCsv(csvFile("المركز;القرية\nمنفلوط;قرية عربية"));
  assert.deepEqual([ar.total, ar.valid], [1, 1]);
});

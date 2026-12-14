import { before, test } from "node:test";
import assert from "node:assert/strict";
import type { SessionUser } from "../../src/lib/permissions";
import { makeDate } from "../../src/lib/dates";
import { NO_CENTER_LABEL } from "../../src/lib/member-labels";
import { ORIGIN_DISTRICT_OTHER, parseMemberForm, type MemberData, type MemberFormInput } from "../../src/lib/validation/member";
import { getMemberFile, memberFormOptions } from "../../src/server/members/queries";
import { searchMembers } from "../../src/server/members/query";
import type { MemberFilters } from "../../src/lib/validation/member-filters";
import { createMember, loadMemberInScope, updateMember } from "../../src/server/members/service";
import { FieldError, ForbiddenError } from "../../src/server/result";
import { db, makeOrigins, makeUser, resetDatabase } from "./helpers";

// Synthetic national IDs (serial 99xx): 1990-01-15, Asyut.
const IDS = ["29001152599133", "29001152599153", "29001152599173", "29001152599193"] as const;
const TODAY = makeDate(2026, 12, 9)!;

let origins: Awaited<ReturnType<typeof makeOrigins>>;
let admin: SessionUser, entryA: SessionUser, viewerAll: SessionUser;
let centerA: number, villageA: number, pos: number;

before(async () => {
  await resetDatabase();
  origins = await makeOrigins();
  centerA = (await db.center.create({ data: { name: "ديروط", sortOrder: 1 } })).id;
  villageA = (await db.village.create({ data: { name: "النخيلة", nameNormalized: "النخيله", centerId: centerA } })).id;
  pos = (await db.partyPosition.create({ data: { name: "عضو", sortOrder: 1 } })).id;
  admin = await makeUser("SUPER_ADMIN");
  entryA = await makeUser("DATA_ENTRY", { centerIds: [centerA] });
  viewerAll = await makeUser("READ_ONLY", { allCenters: true });
});

const listMembers = (user: SessionUser, filters: MemberFilters, page: number) =>
  searchMembers(user, { filters, page, pageSize: 25, sort: "newest" });

function parse(extra: MemberFormInput = {}, mode: "create" | "edit" = "create", requireCenter = false) {
  return parseMemberForm(
    {
      fullName: "محمود سيد علي حسن",
      nationalId: IDS[0],
      phone: "01012345678",
      originGovernorateId: String(origins.asyut),
      originDistrictId: String(origins.dairut),
      centerId: String(centerA),
      positionId: String(pos),
      occupationStatus: "NOT_WORKING",
      joinDate: "2020-05-01",
      consentDate: "2020-05-01",
      consentMethod: "PAPER_FORM",
      formType: "FIRST_TIME",
      ...extra,
    },
    mode,
    TODAY,
    { requireCenter },
  );
}
function data(extra: MemberFormInput = {}, mode: "create" | "edit" = "create"): MemberData {
  const r = parse(extra, mode);
  assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
  return r.data;
}
const errorsOf = (r: ReturnType<typeof parse>) => (r.ok ? {} : r.errors);

test("validation: governorate and district required; «أخرى» needs the text; party unit needs a center", () => {
  assert.ok(errorsOf(parse({ originGovernorateId: "" })).originGovernorateId);
  assert.ok(errorsOf(parse({ originDistrictId: "" })).originDistrictId);
  assert.ok(errorsOf(parse({ originDistrictId: ORIGIN_DISTRICT_OTHER })).originDistrictOther);
  const other = parse({ originDistrictId: ORIGIN_DISTRICT_OTHER, originDistrictOther: "حي تجريبي" });
  assert.ok(other.ok && other.data.originDistrictId === null && other.data.originDistrictOther === "حي تجريبي");
  // A listed district clears any leftover «أخرى» text.
  const listed = parse({ originDistrictOther: "بقايا" });
  assert.ok(listed.ok && listed.data.originDistrictOther === null);
  assert.ok(errorsOf(parse({ originVillage: "ق".repeat(101) })).originVillage);
  assert.ok(errorsOf(parse({ centerId: "", partyUnitId: String(villageA) })).partyUnitId);
  assert.ok(errorsOf(parse({ centerId: "" }, "create", true)).centerId, "scoped users must choose a center");
  assert.ok(parse({ centerId: "" }).ok, "all-centers users may leave it empty");
  assert.ok(parse({ partyCode: "" }).ok, "party code is optional");
  assert.ok(errorsOf(parse({ partyCode: "12" })).partyCode, "but checked when filled");
});

test("the district must belong to the chosen governorate", async () => {
  await assert.rejects(
    createMember(admin, data({ originGovernorateId: String(origins.cairo), originDistrictId: String(origins.dairut) })),
    (e) => e instanceof FieldError && e.field === "originDistrictId",
  );
  await assert.rejects(createMember(admin, data({ originGovernorateId: "999999" })), (e) => e instanceof FieldError && e.field === "originGovernorateId");
});

test("database CHECK: exactly one of listed district / «أخرى» text", async () => {
  const r = await createMember(admin, data({ nationalId: IDS[3], partyCode: "400004", fullName: "عضو فحص القيود تجريبي", partyUnitId: String(villageA) }));
  assert.equal(r.kind, "saved");
  const id = r.kind === "saved" ? r.id : "";
  await assert.rejects(db.member.update({ where: { id }, data: { originDistrictOther: "نص" } }), /Member_originDistrict_one_chk/);
  await assert.rejects(db.member.update({ where: { id }, data: { originDistrictId: null } }), /Member_originDistrict_one_chk/);
  await assert.rejects(db.member.update({ where: { id }, data: { centerId: null } }), /Member_partyUnit_needs_center_chk/, "unit without center");
  await db.member.delete({ where: { id } });
});

let noCenterId: string;

test("أمانة المحافظة: only all-centers users create and see members without a center", async () => {
  await assert.rejects(createMember(entryA, data({ centerId: "" })), (e) => e instanceof FieldError && e.field === "centerId");

  const r = await createMember(admin, data({ centerId: "", partyCode: "" }));
  assert.equal(r.kind, "saved");
  noCenterId = r.kind === "saved" ? r.id : "";
  const m = await db.member.findUniqueOrThrow({ where: { id: noCenterId } });
  assert.equal(m.centerId, null);
  assert.equal(m.partyCode, null);

  await assert.rejects(loadMemberInScope(entryA, noCenterId), ForbiddenError);
  assert.equal((await listMembers(entryA, {}, 1)).total, 0);
  assert.equal((await listMembers(entryA, { centerId: "none" }, 1)).total, 0, "the filter can't widen a scoped user's view");
  assert.equal((await listMembers(viewerAll, { centerId: "none" }, 1)).total, 1);
  assert.equal((await memberFormOptions(viewerAll)).allowNoCenter, true);
  assert.equal((await memberFormOptions(entryA)).allowNoCenter, false);

  const file = await getMemberFile(viewerAll, noCenterId);
  assert.equal(file.center, null);
  assert.equal(file.partyCode, null);
  assert.equal(file.origin.district, "مركز ديروط");

  const audit = await db.auditLog.findFirstOrThrow({ where: { action: "member.create", entityId: noCenterId } });
  assert.match(audit.summary, /بدون كود حزب/);
});

test("party code: empty allowed many times, unique when filled", async () => {
  const second = await createMember(admin, data({ nationalId: IDS[1], centerId: "", partyCode: "", fullName: "سعيد محمود عبد الله" }));
  assert.equal(second.kind, "saved");
  assert.equal(await db.member.count({ where: { partyCode: null } }), 2);
  const coded = await createMember(admin, data({ nationalId: IDS[2], partyCode: "300003", fullName: "أحمد كمال يوسف علي" }));
  assert.equal(coded.kind, "saved");
  await assert.rejects(
    createMember(admin, data({ nationalId: IDS[3], partyCode: "300003", fullName: "يوسف كمال أحمد علي" })),
    (e) => e instanceof FieldError && e.field === "partyCode",
  );
});

test("moves to and from أمانة المحافظة write history and readable change-log values", async () => {
  const join = await updateMember(admin, noCenterId, data({ nationalId: "", partyCode: "", centerId: String(centerA), partyUnitId: String(villageA), moveReason: "تكليف بمركز" }, "edit"));
  assert.equal(join.kind, "saved");
  const leave = await updateMember(admin, noCenterId, data({ nationalId: "", partyCode: "", centerId: "", moveReason: "تصعيد للمحافظة" }, "edit"));
  assert.equal(leave.kind, "saved");

  const h = await db.memberCenterHistory.findMany({ where: { memberId: noCenterId }, orderBy: { movedAt: "asc" } });
  assert.deepEqual(
    h.map((x) => [x.fromCenterId, x.toCenterId, x.fromPartyUnitId, x.toPartyUnitId]),
    [
      [null, centerA, null, villageA],
      [centerA, null, villageA, null],
    ],
  );
  const centerLog = await db.memberChangeLog.findMany({ where: { memberId: noCenterId, field: "centerId" }, orderBy: { changedAt: "asc" } });
  assert.deepEqual(centerLog.map((l) => [l.oldValue, l.newValue]), [
    [NO_CENTER_LABEL, "ديروط"],
    [centerLog[1]!.oldValue, NO_CENTER_LABEL],
  ]);
  assert.equal(centerLog[1]!.oldValue, "ديروط");
  const file = await getMemberFile(admin, noCenterId);
  assert.equal(file.moves.length, 2);
});

test("change log: governorate and district as values; village and «أخرى» text as 'changed' only", async () => {
  const r = await updateMember(
    admin,
    noCenterId,
    data({ nationalId: "", partyCode: "", centerId: "", originGovernorateId: String(origins.cairo), originDistrictId: ORIGIN_DISTRICT_OTHER, originDistrictOther: "حي سري تجريبي", originVillage: "قرية سرية تجريبية" }, "edit"),
  );
  assert.equal(r.kind, "saved");
  const log = await db.memberChangeLog.findMany({ where: { memberId: noCenterId, field: { startsWith: "origin" } } });
  const by = Object.fromEntries(log.map((l) => [l.field, l]));
  assert.deepEqual([by.originGovernorateId?.oldValue, by.originGovernorateId?.newValue], ["أسيوط", "القاهرة"]);
  assert.deepEqual([by.originDistrictId?.oldValue, by.originDistrictId?.newValue], ["مركز ديروط", null]);
  assert.deepEqual([by.originDistrictOther?.oldValue, by.originDistrictOther?.newValue], [null, null]);
  assert.deepEqual([by.originVillage?.oldValue, by.originVillage?.newValue], [null, null]);
  const text = JSON.stringify(await db.memberChangeLog.findMany({ where: { memberId: noCenterId } }));
  assert.ok(!text.includes("سري"), "free text never stored in the log");

  const file = await getMemberFile(admin, noCenterId);
  assert.deepEqual(file.origin, { governorate: "القاهرة", district: "حي سري تجريبي", village: "قرية سرية تجريبية" });

  // Back to a listed district in the new governorate.
  const back = await updateMember(admin, noCenterId, data({ nationalId: "", partyCode: "", centerId: "", originGovernorateId: String(origins.cairo), originDistrictId: String(origins.heliopolis) }, "edit"));
  assert.equal(back.kind, "saved");
  assert.equal((await getMemberFile(admin, noCenterId)).origin.district, "قسم مصر الجديدة");
});

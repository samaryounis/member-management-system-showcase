import { before, test } from "node:test";
import assert from "node:assert/strict";
import type { SessionUser } from "../../src/lib/permissions";
import { makeDate } from "../../src/lib/dates";
import { parseMemberForm, type MemberData, type MemberFormInput } from "../../src/lib/validation/member";
import { getMemberFile, getMemberFormValues } from "../../src/server/members/queries";
import { createMember, updateMember } from "../../src/server/members/service";
import { FieldError, UserFacingError } from "../../src/server/result";
import { createStructureItem, deleteStructureItem, listStructure } from "../../src/server/structure/service";
import { db, makeOrigins, makeUser, resetDatabase } from "./helpers";

/** Official membership form (استمارة عضوية, SPEC §5): save rules, change log, field visibility, DB constraints. */

// Synthetic national IDs (serial 99xx): born 1990-01-15, Asyut. 13th digit odd = male, even = female.
const MALE_ID = "29001152599133";
const FEMALE_ID = "29001152599124";
const TODAY = makeDate(2026, 12, 9)!;

let admin: SessionUser, org: SessionUser, entry: SessionUser, viewer: SessionUser;
let origins: Awaited<ReturnType<typeof makeOrigins>>;
let centerA: number, centerB: number, unitA: number, unitB: number, pos: number;

before(async () => {
  await resetDatabase();
  origins = await makeOrigins();
  centerA = (await db.center.create({ data: { name: "أبنوب", sortOrder: 1 } })).id;
  centerB = (await db.center.create({ data: { name: "الفتح", sortOrder: 2 } })).id;
  pos = (await db.partyPosition.create({ data: { name: "عضو", sortOrder: 1 } })).id;
  admin = await makeUser("SUPER_ADMIN");
  org = await makeUser("ORG_ADMIN", { allCenters: true });
  entry = await makeUser("DATA_ENTRY", { allCenters: true });
  viewer = await makeUser("READ_ONLY", { allCenters: true });
  // Party units are the villages of a center.
  unitA = await createStructureItem(admin, "village", "وحدة الشباب", centerA);
  unitB = await createStructureItem(admin, "village", "وحدة الشباب", centerB); // same name, other center: allowed
});

function data(extra: MemberFormInput = {}, mode: "create" | "edit" = "create", canFee = true): MemberData {
  const r = parseMemberForm(
    {
      fullName: "حسن محمود علي سيد",
      nationalId: MALE_ID,
      partyCode: "300001",
      phone: "01012345678",
      originGovernorateId: String(origins.asyut),
      originDistrictId: String(origins.dairut),
      centerId: String(centerA),
      positionId: String(pos),
      occupationStatus: "EMPLOYED",
      jobTitle: "محاسب",
      joinDate: "2021-01-01",
      consentDate: "2021-01-01",
      consentMethod: "PAPER_FORM",
      formType: "FIRST_TIME",
      ...extra,
    },
    mode,
    TODAY,
    { canFee },
  );
  assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
  return r.data;
}

const full: MemberFormInput = {
  partyUnitId: "",
  email: "member1@example.com",
  idIssueDate: "2020-01-01",
  idExpiryDate: "2027-01-01",
  maritalStatus: "MARRIED",
  militaryStatus: "COMPLETED",
  higherDegrees: "ماجستير",
  employerAddress: "شارع الجمهورية",
  hasPreviousParty: "yes",
  prevPartyName: "حزب سابق",
  wasParliamentMember: "no",
  hasAwards: "no",
  feeAmount: "100",
  feePaidDate: "2021-01-01",
  feeReceiptNumber: "R-001",
  attIdCopy: "on",
  syndicates: [{ institutionName: "نقابة التجاريين", membershipNumber: "5511" }],
};

let memberId: string;

test("create saves every official form field, the syndicates list and the party unit", async () => {
  const r = await createMember(org, data({ ...full, partyUnitId: String(unitA) }));
  assert.equal(r.kind, "saved");
  memberId = r.kind === "saved" ? r.id : "";
  const m = await db.member.findUniqueOrThrow({ where: { id: memberId }, include: { syndicates: true } });
  assert.equal(m.formType, "FIRST_TIME");
  assert.equal(m.partyUnitId, unitA);
  assert.equal(m.militaryStatus, "COMPLETED");
  assert.equal(Number(m.feeAmount), 100);
  assert.deepEqual([m.attIdCopy, m.attReceiptCopy], [true, false]);
  assert.deepEqual(m.syndicates.map((s) => [s.institutionName, s.membershipNumber]), [["نقابة التجاريين", "5511"]]);
});

test("party unit must belong to the member's center", async () => {
  await assert.rejects(
    updateMember(admin, memberId, data({ ...full, nationalId: "", partyUnitId: String(unitB) }, "edit")),
    (e) => e instanceof FieldError && e.field === "partyUnitId",
  );
});

test("military service for a female is refused by the service and by the database", async () => {
  await assert.rejects(
    createMember(admin, { ...data({ nationalId: FEMALE_ID, partyCode: "300002", fullName: "منى محمود علي سيد" }), militaryStatus: "EXEMPT" }),
    (e) => e instanceof FieldError && e.field === "militaryStatus",
  );
  const r = await createMember(admin, data({ nationalId: FEMALE_ID, partyCode: "300002", fullName: "منى محمود علي سيد" }));
  assert.equal(r.kind, "saved");
  const femaleId = r.kind === "saved" ? r.id : "";
  // edit with the national ID left empty: the stored gender is used
  await assert.rejects(
    updateMember(admin, femaleId, { ...data({ nationalId: "", partyCode: "300002", fullName: "منى محمود علي سيد" }, "edit"), militaryStatus: "EXEMPT" }),
    (e) => e instanceof FieldError && e.field === "militaryStatus",
  );
  await assert.rejects(db.member.update({ where: { id: femaleId }, data: { militaryStatus: "EXEMPT" } }), /Member_military_males_only_chk/);
});

test("database CHECK constraints: expiry after issue, 'no' answers keep their fields empty, fee ≥ 0", async () => {
  const bad = [
    { idIssueDate: new Date("2020-01-01"), idExpiryDate: new Date("2020-01-01") },
    { hasPreviousParty: false, prevPartyName: "حزب" },
    { wasParliamentMember: false, parliamentDistrict: "دائرة" },
    { hasAwards: false, awardBody: "جهة" },
    { hasPreviousParty: true, prevPartyName: "حزب", prevPartyJoinDate: new Date("2015-01-01"), prevPartyEndDate: new Date("2014-01-01") },
    { feeAmount: -1 },
  ];
  for (const d of bad) await assert.rejects(db.member.update({ where: { id: memberId }, data: d }), /_chk/, JSON.stringify(d));
});

test("change log: allow-listed values stored; email, ID dates, syndicate numbers, receipt only 'changed'", async () => {
  await db.memberChangeLog.deleteMany({ where: { memberId } });
  const r = await updateMember(
    org,
    memberId,
    data(
      {
        ...full,
        nationalId: "",
        partyUnitId: String(unitA),
        formType: "RENEWAL",
        maritalStatus: "DIVORCED",
        email: "member2@example.com",
        idExpiryDate: "2028-01-01",
        hasPreviousParty: "no",
        feeAmount: "150",
        feeReceiptNumber: "R-002",
        employerAddress: "شارع النيل",
        syndicates: [
          { institutionName: "نقابة التجاريين", membershipNumber: "9999" },
          { institutionName: "نقابة المعلمين", membershipNumber: "" },
        ],
      },
      "edit",
    ),
  );
  assert.equal(r.kind, "saved");
  const by = Object.fromEntries((await db.memberChangeLog.findMany({ where: { memberId } })).map((l) => [l.field, [l.oldValue, l.newValue]]));
  assert.deepEqual(by.formType, ["FIRST_TIME", "RENEWAL"]);
  assert.deepEqual(by.maritalStatus, ["MARRIED", "DIVORCED"]);
  assert.deepEqual(by.hasPreviousParty, ["true", "false"]);
  assert.deepEqual(by.feeAmount, ["100.00", "150.00"]);
  assert.deepEqual(by.syndicates, ["نقابة التجاريين", "نقابة التجاريين، نقابة المعلمين"]);
  for (const f of ["email", "idExpiryDate", "syndicateNumbers", "feeReceiptNumber", "employerAddress", "prevPartyName"]) {
    assert.deepEqual(by[f], [null, null], `${f}: changed only`);
  }
  const all = JSON.stringify(await db.memberChangeLog.findMany({ where: { memberId } }));
  for (const secret of ["member2@example.com", "9999", "5511", "R-002", "2028-01-01"]) assert.ok(!all.includes(secret), secret);
  const audit = await db.auditLog.findFirstOrThrow({ where: { action: "member.update", entityId: memberId }, orderBy: { createdAt: "desc" } });
  assert.ok(!JSON.stringify([audit.summary, audit.details]).includes("member2@example.com"));

  const m = await db.member.findUniqueOrThrow({ where: { id: memberId }, include: { syndicates: { orderBy: { id: "asc" } } } });
  assert.equal(m.prevPartyName, null, "'no' cleared the previous-party fields");
  assert.deepEqual(m.syndicates.map((s) => s.membershipNumber), ["9999", null]);
});

test("Data Entry can't see or change the fee: their save keeps it", async () => {
  const values = await getMemberFormValues(entry, memberId);
  assert.equal(values.values.feeAmount, undefined, "fee not sent to the Data Entry form");
  const r = await updateMember(entry, memberId, data({ ...full, nationalId: "", partyUnitId: String(unitA), formType: "RENEWAL", feeAmount: "1", jobTitle: "مدير حسابات" }, "edit", false));
  assert.equal(r.kind, "saved");
  const m = await db.member.findUniqueOrThrow({ where: { id: memberId } });
  assert.equal(Number(m.feeAmount), 150, "fee untouched");
  assert.equal(m.jobTitle, "مدير حسابات");
});

test("member file shaping: Read Only gets no ID card dates, fee or email; Data Entry gets ID dates but no fee", async () => {
  const v = await getMemberFile(viewer, memberId);
  assert.equal(v.idCard, null);
  assert.equal(v.fee, null);
  assert.equal(v.email, null);
  assert.equal(v.formType, "RENEWAL");
  assert.equal(v.syndicates.length, 1, "the Data Entry save above replaced the list with one row");
  const e = await getMemberFile(entry, memberId);
  assert.ok(e.idCard?.expiryDate);
  assert.equal(e.fee, null);
  const o = await getMemberFile(org, memberId);
  assert.equal(o.fee?.amount, 150);
  assert.equal(o.partyUnit, "وحدة الشباب");
});

test("villages / party units settings: unique per center, can't delete while used, center delete blocked", async () => {
  await assert.rejects(createStructureItem(admin, "village", "وحده الشباب", centerA), /بنفس الاسم/);
  assert.equal((await listStructure("village", { parentId: centerA })).length, 1);
  await assert.rejects(deleteStructureItem(admin, "village", unitA), /لا يمكن الحذف/);
  await assert.rejects(deleteStructureItem(admin, "center", centerB), (e) => e instanceof UserFacingError && /وحدات حزبية/.test(e.message));
  await deleteStructureItem(admin, "village", unitB);
  assert.equal(await db.village.count({ where: { id: unitB } }), 0);
});

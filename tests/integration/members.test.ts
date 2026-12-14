import { before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { SessionUser } from "../../src/lib/permissions";
import { makeDate } from "../../src/lib/dates";
import { CONSENT_BEFORE_BIRTH, parseMemberForm, type MemberData, type MemberFormInput } from "../../src/lib/validation/member";
import { listAudit } from "../../src/server/audit-query";
import { createCorrectionRequest, handleCorrectionRequest, listCorrections } from "../../src/server/corrections/service";
import { getMemberFile, getMemberFormValues } from "../../src/server/members/queries";
import { createMember, loadMemberInScope, revealNationalId, setMemberPhoto, setMemberStatus, updateMember } from "../../src/server/members/service";
import { MAX_PER_HOUR } from "../../src/server/members/national-id-search";
import { EditConflictError } from "../../src/server/members/version";
import { photoDir } from "../../src/server/photos";
import { FieldError, ForbiddenError, NotFoundError, UserFacingError } from "../../src/server/result";
import { db, makeOrigins, makeUser, resetDatabase } from "./helpers";

// Synthetic national IDs (serial 99xx): 1990-01-15, Asyut.
const ID_A = "29001152599133";
const ID_B = "29001152599153";
const ID_C = "29001152599173";
const TODAY = makeDate(2026, 12, 9)!;

let admin: SessionUser, entryA: SessionUser, orgA: SessionUser, viewerAll: SessionUser;
let origins: Awaited<ReturnType<typeof makeOrigins>>;
let centerA: number, centerB: number, villageA: number, villageB: number, pos1: number, pos2: number;

before(async () => {
  await resetDatabase();
  if (photoDir().includes("asyut-members-test-photos")) rmSync(photoDir(), { recursive: true, force: true });
  origins = await makeOrigins();
  centerA = (await db.center.create({ data: { name: "ديروط", sortOrder: 1 } })).id;
  centerB = (await db.center.create({ data: { name: "منفلوط", sortOrder: 2 } })).id;
  villageA = (await db.village.create({ data: { name: "النخيلة", nameNormalized: "النخيله", centerId: centerA } })).id;
  villageB = (await db.village.create({ data: { name: "النخيلة", nameNormalized: "النخيله", centerId: centerB } })).id;
  pos1 = (await db.partyPosition.create({ data: { name: "عضو", sortOrder: 1 } })).id;
  pos2 = (await db.partyPosition.create({ data: { name: "أمين مركز", sortOrder: 2 } })).id;
  admin = await makeUser("SUPER_ADMIN");
  entryA = await makeUser("DATA_ENTRY", { centerIds: [centerA] });
  orgA = await makeUser("ORG_ADMIN", { centerIds: [centerA] });
  viewerAll = await makeUser("READ_ONLY", { allCenters: true });
});

function data(extra: MemberFormInput = {}, mode: "create" | "edit" = "create"): MemberData {
  const r = parseMemberForm(
    {
      fullName: "محمد أحمد علي حسن",
      nationalId: ID_A,
      partyCode: "100001",
      phone: "01012345678",
      centerId: String(centerA),
      originGovernorateId: String(origins.asyut),
      originDistrictId: String(origins.dairut),
      partyUnitId: String(villageA),
      positionId: String(pos1),
      occupationStatus: "NOT_WORKING",
      joinDate: "2020-05-01",
      consentDate: "2020-05-01",
      consentMethod: "PAPER_FORM",
      notes: "ملاحظة سرية",
      formType: "FIRST_TIME",
      ...extra,
    },
    mode,
    TODAY,
  );
  assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
  return r.data;
}

async function jpegWithExif(): Promise<File> {
  const buf = await sharp({ create: { width: 1200, height: 900, channels: 3, background: { r: 200, g: 30, b: 30 } } })
    .jpeg()
    .withMetadata({ exif: { IFD0: { Make: "TestCam", Copyright: "secret-location" } } })
    .toBuffer();
  assert.ok((await sharp(buf).metadata()).exif, "fixture has EXIF");
  return new File([new Uint8Array(buf)], "p.jpg", { type: "image/jpeg" });
}

let memberId: string;

test("create: encrypted ID, consent recorder, photo re-encoded without EXIF, audit without personal data", async () => {
  const r = await createMember(entryA, data(), await jpegWithExif());
  assert.equal(r.kind, "saved");
  memberId = r.kind === "saved" ? r.id : "";
  const m = await db.member.findUniqueOrThrow({ where: { id: memberId } });
  assert.ok(m.nationalIdEncrypted.startsWith("v1:") && !m.nationalIdEncrypted.includes(ID_A));
  assert.equal(m.nationalIdLast4, "9133");
  assert.equal(m.gender, "MALE");
  assert.equal(m.consentRecordedById, entryA.id);
  assert.equal(m.nameNormalized, "محمد احمد علي حسن");

  const file = path.join(photoDir(), m.photoPath!);
  const meta = await sharp(readFileSync(file)).metadata(); // buffer: sharp keeps files it opens by path
  assert.equal(meta.format, "webp");
  assert.ok(meta.width! <= 600 && meta.height! <= 600);
  assert.equal(meta.exif, undefined, "EXIF stripped");

  const audit = await db.auditLog.findFirstOrThrow({ where: { action: "member.create", entityId: memberId } });
  const text = JSON.stringify([audit.summary, audit.details]);
  for (const secret of [ID_A, "محمد", "01012345678", "ملاحظة"]) assert.ok(!text.includes(secret), secret);
  assert.equal(await db.memberChangeLog.count({ where: { memberId } }), 0, "no change log on create");
});

test("create: a center outside the user's scope is refused", async () => {
  await assert.rejects(createMember(entryA, data({ nationalId: ID_B, partyCode: "100002", centerId: String(centerB), partyUnitId: "" })), (e) => e instanceof FieldError && e.field === "centerId");
});

test("duplicates: national ID and party code blocked (link only within scope); same name needs confirmation", async () => {
  await assert.rejects(createMember(entryA, data({ partyCode: "100002" })), (e) => e instanceof FieldError && e.field === "nationalId" && e.link?.href === `/members/${memberId}`);
  const inB = await createMember(admin, data({ nationalId: ID_B, partyCode: "200001", centerId: String(centerB), partyUnitId: String(villageB), fullName: "سعيد محمود عبد الله" }));
  assert.equal(inB.kind, "saved");
  await assert.rejects(createMember(entryA, data({ nationalId: ID_C, partyCode: "200001" })), (e) => e instanceof FieldError && e.field === "partyCode" && !e.link);

  const dup = await createMember(entryA, data({ nationalId: ID_C, partyCode: "100003", fullName: "محمد احمد على حسن" }));
  assert.equal(dup.kind, "duplicateName");
  const confirmed = await createMember(entryA, { ...data({ nationalId: ID_C, partyCode: "100003", fullName: "محمد احمد على حسن" }), confirmDuplicateName: true });
  assert.equal(confirmed.kind, "saved");
});

test("party unit (village) must belong to the chosen center", async () => {
  await assert.rejects(updateMember(admin, memberId, data({ nationalId: "", partyUnitId: String(villageB) }, "edit")), (e) => e instanceof FieldError && e.field === "partyUnitId");
});

test("update: change log stores readable values for allow-listed fields only; audit has field names only", async () => {
  const r = await updateMember(entryA, memberId, data({ nationalId: "", positionId: String(pos2), phone: "01112345678", notes: "تغيير" }, "edit"));
  assert.equal(r.kind, "saved");
  const log = await db.memberChangeLog.findMany({ where: { memberId }, orderBy: { field: "asc" } });
  const by = Object.fromEntries(log.map((l) => [l.field, l]));
  assert.deepEqual([by.positionId?.oldValue, by.positionId?.newValue], ["عضو", "أمين مركز"]);
  assert.deepEqual([by.phone?.oldValue, by.phone?.newValue], [null, null]);
  assert.deepEqual([by.notes?.oldValue, by.notes?.newValue], [null, null]);
  const audit = await db.auditLog.findFirstOrThrow({ where: { action: "member.update", entityId: memberId } });
  assert.deepEqual((audit.details as { fields: string[] }).fields.sort(), ["notes", "phone", "positionId"]);
  assert.ok(!JSON.stringify([audit.summary, audit.details]).includes("01112345678"));

  const again = await updateMember(entryA, memberId, data({ nationalId: "", positionId: String(pos2), phone: "01112345678", notes: "تغيير" }, "edit"));
  assert.equal(again.kind === "saved" && again.changedFields.length, 0, "unchanged save writes nothing");
  assert.equal(await db.memberChangeLog.count({ where: { memberId } }), 3);
});

test("update: consent can't be removed; age is checked against the stored birth date", async () => {
  await assert.rejects(updateMember(admin, memberId, data({ nationalId: "", consentDate: "", consentMethod: "" }, "edit")), (e) => e instanceof FieldError && e.field === "consentDate");
  await assert.rejects(updateMember(admin, memberId, data({ nationalId: "", joinDate: "2007-01-01" }, "edit")), (e) => e instanceof FieldError && e.field === "joinDate");
});

test("center move: reason required, history row written, scope enforced both ways", async () => {
  const move = (reason: string) =>
    updateMember(admin, memberId, data({ nationalId: "", positionId: String(pos2), phone: "01112345678", notes: "تغيير", centerId: String(centerB), partyUnitId: String(villageB), moveReason: reason }, "edit"));
  await assert.rejects(move(""), (e) => e instanceof FieldError && e.field === "moveReason");
  await assert.rejects(
    updateMember(entryA, memberId, data({ nationalId: "", centerId: String(centerB), partyUnitId: "", moveReason: "انتقال" }, "edit")),
    (e) => e instanceof FieldError && e.field === "centerId",
  );
  await move("انتقال السكن");
  const h = await db.memberCenterHistory.findFirstOrThrow({ where: { memberId } });
  assert.deepEqual([h.fromCenterId, h.toCenterId, h.fromPartyUnitId, h.toPartyUnitId, h.reason], [centerA, centerB, villageA, villageB, "انتقال السكن"]);
  const c = await db.memberChangeLog.findFirstOrThrow({ where: { memberId, field: "centerId" } });
  assert.deepEqual([c.oldValue, c.newValue], ["ديروط", "منفلوط"]);
  // Same village NAME in both centers, but a different village → still logged.
  assert.equal(await db.memberChangeLog.count({ where: { memberId, field: "partyUnitId" } }), 1);

  await assert.rejects(loadMemberInScope(entryA, memberId), ForbiddenError);
  await assert.rejects(loadMemberInScope(entryA, "does-not-exist"), NotFoundError);
});

test("status change is logged; reveal returns the ID once and is audited without the digits", async () => {
  assert.equal(await setMemberStatus(admin, memberId, "INACTIVE"), true);
  assert.equal(await setMemberStatus(admin, memberId, "INACTIVE"), false);
  const s = await db.memberChangeLog.findFirstOrThrow({ where: { memberId, field: "status" } });
  assert.deepEqual([s.oldValue, s.newValue], ["ACTIVE", "INACTIVE"]);

  assert.equal(await revealNationalId(admin, memberId), ID_A);
  const a = await db.auditLog.findFirstOrThrow({ where: { action: "nationalId.reveal", entityId: memberId } });
  assert.ok(!JSON.stringify([a.summary, a.details]).includes(ID_A));
});

test("photo replace deletes the old file; remove deletes it too", async () => {
  const before = (await db.member.findUniqueOrThrow({ where: { id: memberId } })).photoPath!;
  await setMemberPhoto(admin, memberId, await jpegWithExif());
  const after = (await db.member.findUniqueOrThrow({ where: { id: memberId } })).photoPath!;
  assert.notEqual(before, after);
  assert.ok(!existsSync(path.join(photoDir(), before)));
  await setMemberPhoto(admin, memberId, null);
  assert.ok(!existsSync(path.join(photoDir(), after)));
  assert.equal((await db.member.findUniqueOrThrow({ where: { id: memberId } })).photoPath, null);
  await assert.rejects(setMemberPhoto(admin, memberId, new File([new Uint8Array([1, 2, 3])], "x.jpg", { type: "image/jpeg" })), UserFacingError);
  const orphans = readdirSync(photoDir()).filter((f) => f.endsWith(".webp"));
  const referenced = (await db.member.findMany({ where: { photoPath: { not: null } }, select: { photoPath: true } })).map((m) => m.photoPath);
  assert.deepEqual(orphans.filter((f) => !referenced.includes(f)), [], "no orphan files");
});

test("member file is shaped per role: Read Only gets no phones, notes, move reasons or change log", async () => {
  const v = await getMemberFile(viewerAll, memberId);
  assert.equal(v.phone, null);
  assert.equal(v.notes, null);
  assert.equal(v.changeLog, null);
  assert.equal(v.moves[0]?.reason, null);
  assert.equal(v.moves.length, 1, "the move itself is visible");
  const a = await getMemberFile(admin, memberId);
  assert.equal(a.phone, "01112345678");
  assert.equal(a.moves[0]?.reason, "انتقال السكن");
  assert.ok(a.changeLog && a.changeLog.length >= 5);
  assert.ok(!JSON.stringify(v).includes(ID_A) && !JSON.stringify(a).includes(ID_A), "full ID never in the file data");
});

test("correction requests: created, handled once, scope enforced, description never audited", async () => {
  const inA = (await db.member.findFirstOrThrow({ where: { centerId: centerA } })).id;
  const reqId = await createCorrectionRequest(entryA, inA, "تصحيح تاريخ الميلاد حسب البطاقة");
  const reqB = await createCorrectionRequest(admin, memberId, "تصحيح رقم الهاتف");
  await assert.rejects(handleCorrectionRequest(orgA, reqB, "DONE", null), UserFacingError, "member B is outside orgA's scope");
  await handleCorrectionRequest(orgA, reqId, "DONE", "تم");
  await assert.rejects(handleCorrectionRequest(admin, reqId, "REJECTED", null), /بالفعل/);
  const r = await db.dataCorrectionRequest.findUniqueOrThrow({ where: { id: reqId } });
  assert.deepEqual([r.status, r.handledById, r.handlingNote], ["DONE", orgA.id, "تم"]);
  const [seen] = (await getMemberFile(viewerAll, inA)).corrections;
  assert.deepEqual([seen?.status, seen?.description, seen?.handlingNote], ["DONE", null, null], "Read Only: status without the free text");
  assert.equal((await getMemberFile(entryA, inA)).corrections[0]?.description, "تصحيح تاريخ الميلاد حسب البطاقة");
  const audits = await db.auditLog.findMany({ where: { action: { startsWith: "correction." } } });
  assert.equal(audits.length, 3);
  assert.ok(!JSON.stringify(audits.map((x) => [x.summary, x.details])).includes("تصحيح تاريخ"));
});

test("lists: a page past the end shows the last page, not an empty one", async () => {
  const [requests, audit] = [await listCorrections(admin, { status: "ALL" }, 99), await listAudit({}, 99)];
  assert.ok(requests.rows.length > 0 && requests.page === 1);
  assert.ok(audit.rows.length > 0 && audit.page < 99);
});

test("two people edit the same member: the second save is refused, nothing is overwritten", async () => {
  const r = await createMember(admin, data({ nationalId: "29001152599793", partyCode: "300777", fullName: "كريم سامي فؤاد نجيب" }));
  assert.equal(r.kind, "saved");
  const id = r.kind === "saved" ? r.id : "";
  const form = (extra: MemberFormInput) => data({ nationalId: "", partyCode: "300777", fullName: "كريم سامي فؤاد نجيب", ...extra }, "edit");
  const version = async (u: SessionUser) => (await getMemberFormValues(u, id)).version;
  const opened = await version(entryA);
  assert.equal(opened, await version(admin), "the same for every role");

  // The photo and the status are saved outside the form: they don't block it.
  await setMemberPhoto(entryA, id, await jpegWithExif());
  await setMemberStatus(admin, id, "INACTIVE");
  assert.equal(await version(entryA), opened);

  await updateMember(admin, id, form({ address: "عنوان جديد" }), {}, opened);
  await assert.rejects(updateMember(entryA, id, form({ phone: "01099998888" }), {}, opened), EditConflictError);
  await assert.rejects(updateMember(entryA, id, form({}), {}, ""), EditConflictError, "a form without a version is not trusted");
  const m = await db.member.findUniqueOrThrow({ where: { id } });
  assert.deepEqual([m.address, m.phone], ["عنوان جديد", "01012345678"]);

  // After opening the page again it works; a change of the syndicates alone counts too.
  const before = await version(entryA);
  await updateMember(entryA, id, form({ address: "عنوان جديد", phone: "01099998888" }), {}, before);
  const base = await version(entryA);
  await db.memberSyndicate.create({ data: { memberId: id, institutionName: "نقابة تجريبية" } });
  assert.notEqual(await version(entryA), base);

  // Both press save at the same moment.
  const now = await version(admin);
  const both = await Promise.allSettled([updateMember(admin, id, form({ address: "أ" }), {}, now), updateMember(entryA, id, form({ address: "ب" }), {}, now)]);
  assert.deepEqual(both.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
  assert.ok(both.some((x) => x.status === "rejected" && x.reason instanceof EditConflictError));
});

test("edit without typing the national ID: consent before the stored birth date is refused", async () => {
  const m = await db.member.findFirstOrThrow({ where: { partyCode: "300777" } });
  const d = data({ nationalId: "", partyCode: "300777", fullName: m.fullName, consentDate: "1950-01-01" }, "edit");
  await assert.rejects(updateMember(admin, m.id, d), (e) => e instanceof FieldError && e.field === "consentDate" && e.message === CONSENT_BEFORE_BIRTH);
});

test("guessing a national ID in the form: limited for Data Entry, right or wrong; normal adding is not", async () => {
  const entry = await makeUser("DATA_ENTRY", { centerIds: [centerA] });
  const nid = (n: number) => `290011525${String(8000 + n)}3`;
  const registered = await createMember(admin, data({ nationalId: nid(999), partyCode: "", fullName: "هاني وليد رأفت شوقي" }));
  assert.equal(registered.kind, "saved");
  const add = (n: number, fullName: string) => createMember(entry, data({ nationalId: nid(n), partyCode: "", fullName }));

  // More new members than the limit: fine.
  const letters = "ابتثجحخدذرزسشصضطظعغفقكلم";
  for (let i = 0; i < MAX_PER_HOUR + 2; i++) assert.equal((await add(i, `عضو جديد ${letters[i]!.repeat(3)} تجريبي`)).kind, "saved");

  // Guessing: a name that already exists is never saved, only "duplicate name" or "registered" comes back.
  const guess = (n: number) => add(n, "هاني وليد رأفت شوقي");
  const first = await Promise.allSettled(Array.from({ length: MAX_PER_HOUR + 5 }, (_, i) => guess(100 + i)));
  assert.equal(first.filter((r) => r.status === "fulfilled" && r.value.kind === "duplicateName").length, MAX_PER_HOUR);
  const refused = first.filter((r) => r.status === "rejected");
  assert.ok(refused.length === 5 && refused.every((r) => r.reason instanceof FieldError && r.reason.field === "nationalId"));
  await assert.rejects(guess(999), (e) => e instanceof FieldError && !e.message.includes("مسجل") && !e.link, "the right number is not confirmed either");
  assert.equal((await guess(100)).kind, "duplicateName", "correcting the form with the same number still works");
  assert.equal(await db.auditLog.count({ where: { actorId: entry.id, action: "nationalId.check.limited" } }), 1);

  // Through the edit form too.
  const own = await db.member.findFirstOrThrow({ where: { createdById: entry.id } });
  await assert.rejects(updateMember(entry, own.id, data({ nationalId: nid(999), partyCode: "", fullName: own.fullName }, "edit")), (e) => e instanceof FieldError && !e.message.includes("مسجل"));
});

test("«already registered» is audited without the number", async () => {
  const entry = await makeUser("DATA_ENTRY", { centerIds: [centerA] });
  await assert.rejects(createMember(entry, data({ nationalId: "29001152589993", partyCode: "" })), (e) => e instanceof FieldError && e.message.includes("مسجل"));
  const rows = await db.auditLog.findMany({ where: { actorId: entry.id } });
  assert.deepEqual(rows.map((r) => [r.action, r.entityId, r.details]), [["nationalId.duplicate", null, null]]);
  assert.ok(!/[0-9٠-٩]/.test(rows[0]!.summary));
});

test("secretariat: any center as the level (scope stays on the party center), a role required, values in the change log", async () => {
  const youth = (await db.committee.create({ data: { name: "أمانة الشباب", sortOrder: 2 } })).id;
  const general = (await db.committee.create({ data: { name: "أمانة المحافظة", centerLevelName: "أمانة المركز", sortOrder: 1 } })).id;
  const member = (await db.committeeRole.create({ data: { name: "عضو", sortOrder: 2 } })).id;
  const deputy = (await db.committeeRole.create({ data: { name: "أمين مساعد", sortOrder: 1 } })).id;
  const base = { nationalId: "29001152599813", partyCode: "400881", fullName: "حسام وليد ناصر شريف" };

  // orgA sees only center A, but may put an A member in center B's secretariat: information only.
  const r = await createMember(orgA, data({ ...base, committeeId: String(youth), committeeLevel: String(centerB), committeeRoleId: String(member) }));
  assert.equal(r.kind, "saved");
  const id = r.kind === "saved" ? r.id : "";
  const file = await getMemberFile(orgA, id);
  assert.deepEqual([file.committee, file.committeeRole], ["أمانة الشباب — منفلوط", "عضو"]);
  assert.equal((await getMemberFormValues(orgA, id)).values.committeeLevel, String(centerB));

  // The level changes to the governorate, the secretariat to the general one, the role too: three readable rows.
  const edit = (extra: MemberFormInput) => data({ ...base, nationalId: "", ...extra }, "edit");
  await updateMember(orgA, id, edit({ committeeId: String(general), committeeLevel: "gov", committeeRoleId: String(deputy) }));
  const log = Object.fromEntries((await db.memberChangeLog.findMany({ where: { memberId: id } })).map((l) => [l.field, [l.oldValue, l.newValue]]));
  assert.deepEqual(log.committeeId, ["أمانة الشباب", "أمانة المحافظة"]);
  assert.deepEqual(log.committeeLevel, ["منفلوط", "المحافظة"]);
  assert.deepEqual(log.committeeRoleId, ["عضو", "أمين مساعد"]);
  assert.equal((await getMemberFile(orgA, id)).committee, "أمانة المحافظة");
  await updateMember(orgA, id, edit({ committeeId: String(general), committeeLevel: String(centerA), committeeRoleId: String(deputy) }));
  assert.equal((await getMemberFile(orgA, id)).committee, "أمانة المركز — ديروط");

  // Unknown level or role; and the database refuses a secretariat without a role.
  await assert.rejects(updateMember(orgA, id, edit({ committeeId: String(youth), committeeLevel: "999999", committeeRoleId: String(member) })), (e) => e instanceof FieldError && e.field === "committeeLevel");
  await assert.rejects(updateMember(orgA, id, edit({ committeeId: String(youth), committeeLevel: "gov", committeeRoleId: "999999" })), (e) => e instanceof FieldError && e.field === "committeeRoleId");
  await assert.rejects(db.member.update({ where: { id }, data: { committeeRoleId: null } }), /Member_committee_chk/);
  await assert.rejects(db.member.update({ where: { id }, data: { committeeId: null } }), /Member_committee_chk/);

  // Removing the secretariat clears the level and the role.
  await updateMember(orgA, id, edit({}));
  const row = await db.member.findUniqueOrThrow({ where: { id }, select: { committeeId: true, committeeCenterId: true, committeeRoleId: true } });
  assert.deepEqual(row, { committeeId: null, committeeCenterId: null, committeeRoleId: null });
  // A role or center in use can't be deleted (Restrict).
  await updateMember(orgA, id, edit({ committeeId: String(youth), committeeLevel: String(centerB), committeeRoleId: String(member) }));
  await assert.rejects(db.committeeRole.delete({ where: { id: member } }));
});

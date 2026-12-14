import { before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SECRETARIATS, SECRETARIAT_ROLES } from "../../prisma/data/party-lists";
import { hashNationalId } from "../../src/lib/crypto";
import { parseCsvRows, toCsv } from "../../src/lib/csv";
import type { SessionUser } from "../../src/lib/permissions";
import { getFormation } from "../../src/server/formation/queries";
import { formationUnregisteredCsv, importFormation, previewFormationImport } from "../../src/server/import/formation-import";
import { importMembers, previewMemberImport } from "../../src/server/import/members-import";
import { UserFacingError } from "../../src/server/result";
import { db, makeOrigins, makeUser, resetDatabase } from "./helpers";

// Fake data only: docs/samples/import-test.csv (three valid synthetic members) and docs/samples/formation-test.csv.
const P1 = "29001152599131"; // عضو تجريبي وهمي أول, ديروط
const P2 = "28505202599151"; // عضو تجريبي وهمي ثاني, منفلوط
const P3 = "29503102599121"; // عضوة تجريبية وهمية ثالثة, ديروط
const HEADER = ["الموقع التنظيمي", "الاسم", "الوظيفة", "الرقم القومي", "التلفون", "العنوان"];

let admin: SessionUser, orgDairut: SessionUser;
let dairut: number;
let general: number, youth: number;
let head: number, assistant: number, office: number;

const sampleFile = () => new File([readFileSync("docs/samples/formation-test.csv")], "formation-test.csv");
const sheetFile = (title: string, rows: string[][]) => new File([toCsv([[title], HEADER, ...rows])], "sheet.csv");
const member = (nid: string) =>
  db.member.findUniqueOrThrow({
    where: { nationalIdHash: hashNationalId(nid) },
    select: { id: true, fullName: true, phone: true, committeeId: true, committeeCenterId: true, committeeRoleId: true },
  });
async function assign(user: SessionUser, f: File, warningsAccepted = true) {
  return importFormation(user, f, { token: (await previewFormationImport(user, f)).token, warningsAccepted });
}
const rejects = (p: Promise<unknown>, message: RegExp) => assert.rejects(p, (e: unknown) => e instanceof UserFacingError && message.test(e.message));

before(async () => {
  await resetDatabase();
  await makeOrigins();
  dairut = (await db.center.create({ data: { name: "ديروط", sortOrder: 1 } })).id;
  await db.center.create({ data: { name: "منفلوط", sortOrder: 2 } });
  await db.partyPosition.create({ data: { name: "عضو" } });
  await db.committee.createMany({ data: SECRETARIATS.map((s, i) => ({ name: s.name, centerLevelName: s.centerLevelName ?? null, sortOrder: i + 1 })) });
  await db.committeeRole.createMany({ data: SECRETARIAT_ROLES.map((name, i) => ({ name, sortOrder: i + 1 })) });
  general = (await db.committee.findFirstOrThrow({ where: { name: "أمانة المحافظة" } })).id;
  youth = (await db.committee.findFirstOrThrow({ where: { name: "أمانة الشباب" } })).id;
  const role = async (name: string) => (await db.committeeRole.findFirstOrThrow({ where: { name } })).id;
  [head, assistant, office] = [await role("أمين أمانة"), await role("أمين مساعد"), await role("عضو هيئة مكتب")];
  admin = await makeUser("SUPER_ADMIN");
  orgDairut = await makeUser("ORG_ADMIN", { centerIds: [dairut] });

  const members = new File([readFileSync("docs/samples/import-test.csv")], "import-test.csv");
  const r = await importMembers(admin, members, { token: (await previewMemberImport(admin, members)).token, warningsAccepted: true });
  assert.equal(r.created, 3, "the three valid fake members of import-test.csv");
});

test("the fake sheet: level from the title, every row explained, nothing of the members leaks into the preview", async () => {
  const p = await previewFormationImport(admin, sampleFile());
  assert.equal(p.title, "تشكيل أمانة مركز ديروط");
  assert.deepEqual(
    { total: p.total, vacant: p.vacant, assign: p.assign, unchanged: p.unchanged, errorRows: p.errorRows, unregistered: p.unregistered, warningRows: p.warningRows },
    { total: 17, vacant: 2, assign: 3, unchanged: 0, errorRows: 12, unregistered: 4, warningRows: 2 },
  );
  const errorRows = [...new Set(p.errors.map((e) => e.row))];
  assert.deepEqual(errorRows, [8, 10, 12, 13, 15, 16, 17, 18, 19, 20, 21, 22]);
  for (const row of [8, 10, 12, 13]) assert.deepEqual(p.errors.filter((e) => e.row === row).map((e) => e.message.slice(0, 9)), ["غير مسجل:"]);
  assert.deepEqual(
    p.warnings.map((w) => [w.row, w.column]),
    [
      [7, "الاسم"], // «عضوة تجريبية ثالثة» ≠ the registered name
      [9, "التلفون"], // name spelled with ى matches; the phone differs
    ],
  );
  assert.match(p.warnings[0]!.message, /«عضوة تجريبية وهمية ثالثة»/);
  assert.deepEqual(
    p.sample.map((s) => [s.row, s.slot, s.fullName, s.change]),
    [
      [6, "أمين المركز", "عضو تجريبي وهمي أول", true],
      [7, "أمين مساعد", "عضوة تجريبية وهمية ثالثة", true],
      [9, "عضو هيئة مكتب", "عضو تجريبي وهمي ثاني", true],
    ],
  );
  const { token, ...shown } = p; // the token is a hex hash: it may hold a run of digits by chance
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(shown), /\d{11}/, "no national ID or phone number in the preview");
});

test("A: warnings must be accepted; then only secretariat, level and role change; change log; one audit row with counts", async () => {
  await rejects(assign(admin, sampleFile(), false), /راجع التنبيهات/);
  assert.equal((await member(P1)).committeeId, null, "nothing saved without the acceptance");

  assert.deepEqual(await assign(admin, sampleFile()), { assigned: 3, unchanged: 0, errors: 12 });
  const [p1, p2, p3] = [await member(P1), await member(P2), await member(P3)];
  assert.deepEqual([p1.committeeId, p1.committeeCenterId, p1.committeeRoleId], [general, dairut, head]);
  assert.deepEqual([p3.committeeId, p3.committeeCenterId, p3.committeeRoleId], [general, dairut, assistant]);
  assert.deepEqual([p2.committeeId, p2.committeeCenterId, p2.committeeRoleId], [general, dairut, office], "a Manfalout member in Dairut's formation");
  assert.equal(p2.phone, "01000000002", "the sheet's phone is never written");
  assert.equal(p3.fullName, "عضوة تجريبية وهمية ثالثة", "the sheet's name is never written");

  const log = await db.memberChangeLog.findMany({ where: { memberId: p1.id }, orderBy: { field: "asc" } });
  assert.deepEqual(
    log.map((l) => [l.field, l.oldValue, l.newValue]),
    [
      ["committeeId", null, "أمانة المحافظة"],
      ["committeeLevel", null, "ديروط"],
      ["committeeRoleId", null, "أمين أمانة"],
    ],
  );
  assert.equal(await db.memberChangeLog.count(), 9);
  const audit = await db.auditLog.findMany({ where: { action: "formation.import" } });
  assert.equal(audit.length, 1);
  assert.deepEqual(audit[0]!.details, { level: "ديروط", assigned: 3, unchanged: 0, errors: 12 });
  assert.equal(audit[0]!.summary, "استيراد تشكيل أمانة مركز ديروط: تعيين 3 عضو");

  const formation = await getFormation(admin, { kind: "center", centerId: dairut, centerName: "ديروط" });
  const rows = formation.secretariats[0]!.slots.map((s) => [s.label, s.rows.map((r) => (r.kind === "member" ? r.fullName : r.text))]);
  assert.deepEqual(rows, [
    ["أمين المركز", ["عضو تجريبي وهمي أول"]],
    ["أمين مساعد", ["عضوة تجريبية وهمية ثالثة"]],
    ["عضو هيئة مكتب", ["عضو تجريبي وهمي ثاني"]],
  ]);
});

test("the same sheet again changes nothing", async () => {
  const p = await previewFormationImport(admin, sampleFile());
  assert.deepEqual([p.assign, p.unchanged], [0, 3]);
  await rejects(assign(admin, sampleFile()), /لا يوجد أعضاء لتعيينهم/);
  assert.equal(await db.auditLog.count({ where: { action: "formation.import" } }), 1);
});

test("a one-person slot already held: a warning naming the holder; the holder is never changed; both show with the badge", async () => {
  const f = sheetFile("تشكيل أمانة مركز ديروط", [["أمين المركز", "عضوة تجريبية وهمية ثالثة", "", P3, "", ""]]);
  const p = await previewFormationImport(admin, f);
  assert.deepEqual(
    p.warnings.map((w) => w.message.split("،")[0]!.split(".")[0]),
    ["مسجل حاليًا في أمانة المركز — ديروط (أمين مساعد)", "«أمين المركز» يشغله الآن: «عضو تجريبي وهمي أول»"],
  );
  assert.deepEqual(await assign(admin, f), { assigned: 1, unchanged: 0, errors: 0 });
  assert.equal((await member(P1)).committeeRoleId, head, "the current holder keeps the slot");
  assert.equal((await member(P3)).committeeRoleId, head);
  const formation = await getFormation(admin, { kind: "center", centerId: dairut, centerName: "ديروط" });
  const slot = formation.secretariats[0]!.slots[0]!;
  assert.equal(slot.rows.length, 2);
  assert.ok(slot.duplicate);
  assert.equal(formation.duplicateSlots, 1);
});

test("scope: a member outside the importer's scope is an error; a holder outside it is named only by center", async () => {
  // P2 (Manfalout) becomes أمين أمانة الشباب at Dairut level, by the admin.
  assert.equal((await assign(admin, sheetFile("تشكيل أمانة مركز ديروط", [["أمانة الشباب", "", "", P2, "", ""]]))).assigned, 1);

  const p = await previewFormationImport(orgDairut, sampleFile());
  assert.equal(p.errors.find((e) => e.row === 9)?.message, "العضو خارج نطاق صلاحيتك");
  const q = await previewFormationImport(orgDairut, sheetFile("تشكيل أمانة مركز ديروط", [["أمين أمانة الشباب", "", "", P1, "", ""]]));
  assert.match(q.warnings.map((w) => w.message).join(" | "), /يشغله الآن: عضو من مركز منفلوط — خارج نطاق صلاحيتك/);
  assert.doesNotMatch(JSON.stringify([p, q]), /ثاني|ثانى/, "the out-of-scope member's name never reaches a scoped importer");
});

test("confirm saves what the preview showed, or nothing", async () => {
  const f = sheetFile("تشكيل أمانة مركز ديروط", [["أمين مساعد", "", "", P1, "", ""]]);
  const g = sheetFile("تشكيل أمانة مركز ديروط", [["عضو هيئة مكتب", "", "", P1, "", ""]]);
  await rejects(importFormation(admin, g, { token: (await previewFormationImport(admin, f)).token, warningsAccepted: true }), /تغيرت البيانات/);
  const token = (await previewFormationImport(admin, f)).token;
  await db.member.update({ where: { id: (await member(P1)).id }, data: { notes: "تعديل بعد المعاينة" } });
  await rejects(importFormation(admin, f, { token, warningsAccepted: true }), /تغيرت البيانات/);
  assert.equal((await member(P1)).committeeRoleId, head, "nothing saved");
});

test("refused files and governorate sheets", async () => {
  await rejects(previewFormationImport(admin, new File([toCsv([HEADER])], "x.csv")), /عنوان يحدد المستوى/);
  await rejects(previewFormationImport(admin, new File([toCsv([["تشكيل أمانة مركز ديروط"], [...HEADER, "ملاحظات"]])], "x.csv")), /أعمدة غير معروفة/);
  const p = await previewFormationImport(admin, sheetFile("تشكيل أمانة المحافظة", [["أمين المحافظة", "", "", P3, "", ""], ["أمين المركز", "", "", P1, "", ""]]));
  assert.equal(p.title, "تشكيل أمانة المحافظة");
  assert.deepEqual([p.assign, p.errorRows], [1, 1]);
});

test("D: the «غير مسجل» rows as the members file; filled in and imported, they land in their slots", async () => {
  const { csv, count } = await formationUnregisteredCsv(admin, sampleFile());
  assert.equal(count, 4);
  const rows = parseCsvRows(csv);
  const keys = rows[0]!.cells;
  const data = rows.slice(2).map((r) => Object.fromEntries(keys.map((k, i) => [k, r.cells[i] ?? ""])));
  assert.deepEqual(
    data.map((d) => [d.national_id, d.committee, d.committee_level, d.committee_role, d.center, d.join_date]),
    [
      ["27805012599111", "أمانة المحافظة", "ديروط", "أمين مساعد", "", ""],
      ["28207142599121", "أمانة المحافظة", "ديروط", "عضو هيئة مكتب", "", ""],
      ["28810232599131", "أمانة الشباب", "ديروط", "أمين أمانة", "", ""],
      ["29102282599141", "أمانة المرأة", "ديروط", "أمين أمانة", "", ""],
    ],
    "what the sheet gives; the required columns stay empty",
  );
  // The office completes the required columns, then imports normally.
  const filled = data.map((d): Record<string, string> => ({
    ...d,
    form_type: "أول مرة",
    phone: d.phone || "01000000014",
    origin_governorate: "أسيوط",
    origin_district: "مركز ديروط",
    center: "ديروط",
    position: "عضو",
    join_date: "2025-01-15",
    occupation_status: d.job_title ? "يعمل" : "لا يعمل",
  }));
  const file = new File([toCsv([keys, rows[1]!.cells, ...filled.map((d) => keys.map((k) => d[k] ?? ""))])], "filled.csv");
  const created = await importMembers(admin, file, { token: (await previewMemberImport(admin, file)).token, warningsAccepted: true });
  assert.equal(created.created, 4);
  const youthHead = await member("28810232599131");
  assert.deepEqual([youthHead.committeeId, youthHead.committeeCenterId, youthHead.committeeRoleId], [youth, dairut, head]);
  const p = await previewFormationImport(admin, sampleFile());
  assert.equal(p.unregistered, 0, "now registered");
});

import { before, test } from "node:test";
import assert from "node:assert/strict";
import { SECRETARIATS, SECRETARIAT_ROLES } from "../../prisma/data/party-lists";
import { normalizeArabic } from "../../src/lib/arabic";
import { encryptNationalId, hashNationalId } from "../../src/lib/crypto";
import { toCsv } from "../../src/lib/csv";
import type { FormationLevel } from "../../src/lib/formation";
import type { SessionUser } from "../../src/lib/permissions";
import { getFormation, type Formation, type FormationRow } from "../../src/server/formation/queries";
import { previewFormationImport } from "../../src/server/import/formation-import";
import { ForbiddenError, UserFacingError } from "../../src/server/result";
import { db, makeOrigins, makeUser, resetDatabase } from "./helpers";

// SPEC §7B: the formation lists the leadership only. Synthetic members (serial 99), made directly.
let admin: SessionUser, orgAll: SessionUser, orgA: SessionUser, entryA: SessionUser, viewerA: SessionUser;
let dairut: number, manfalut: number;
let general: number, organization: number, youth: number;
let head: number, assistant: number, office: number, plain: number;
const id: Record<string, string> = {};
let serial = 0;
const DAIRUT: () => FormationLevel = () => ({ kind: "center", centerId: dairut, centerName: "ديروط" });

async function makeMember(
  key: string,
  fullName: string,
  centerId: number | null,
  slot: { committeeId: number; level: number | null; roleId: number } | null,
  extra: { status?: "ACTIVE" | "INACTIVE" } = {},
) {
  serial++;
  const d = new Date(Date.UTC(1970, 0, 1) + serial * 86_400_000).toISOString().slice(2, 10).replace(/-/g, "");
  const nid = `2${d}25${"9915"}1`;
  const [originGovernorateId, positionId] = await Promise.all([
    db.originGovernorate.findFirstOrThrow().then((g) => g.id),
    db.partyPosition.findFirstOrThrow().then((p) => p.id),
  ]);
  const m = await db.member.create({
    data: {
      fullName,
      nameNormalized: normalizeArabic(fullName),
      nationalIdEncrypted: encryptNationalId(nid),
      nationalIdHash: hashNationalId(nid),
      nationalIdLast4: nid.slice(-4),
      birthDate: new Date(Date.UTC(1970, 0, 1) + serial * 86_400_000),
      gender: "MALE",
      phone: `0101111${String(serial).padStart(4, "0")}`,
      originGovernorateId,
      originDistrictOther: "غير مدرج",
      centerId,
      positionId,
      occupationStatus: "NOT_WORKING",
      joinDate: new Date(Date.UTC(2020, 0, 1)),
      formType: "FIRST_TIME",
      status: extra.status ?? "ACTIVE",
      ...(slot ? { committeeId: slot.committeeId, committeeCenterId: slot.level, committeeRoleId: slot.roleId } : {}),
    },
  });
  id[key] = m.id;
  return nid;
}

const text = (r: FormationRow) => (r.kind === "member" ? r.fullName : r.text);
/** label → rows, for the slots with somebody */
const filled = (f: Formation) =>
  Object.fromEntries(f.secretariats.flatMap((s) => s.slots.filter((x) => x.rows.length).map((x) => [x.label, x.rows.map(text)])));
const memberIds = (f: Formation) => f.secretariats.flatMap((s) => s.slots.flatMap((x) => x.rows.flatMap((r) => (r.kind === "member" ? [r.id] : []))));

before(async () => {
  await resetDatabase();
  await makeOrigins();
  dairut = (await db.center.create({ data: { name: "ديروط", sortOrder: 1 } })).id;
  manfalut = (await db.center.create({ data: { name: "منفلوط", sortOrder: 2 } })).id;
  await db.partyPosition.create({ data: { name: "عضو" } });
  await db.committee.createMany({ data: SECRETARIATS.map((s, i) => ({ name: s.name, centerLevelName: s.centerLevelName ?? null, sortOrder: i + 1 })) });
  await db.committeeRole.createMany({ data: SECRETARIAT_ROLES.map((name, i) => ({ name, sortOrder: i + 1 })) });
  const committee = async (name: string) => (await db.committee.findFirstOrThrow({ where: { name } })).id;
  const role = async (name: string) => (await db.committeeRole.findFirstOrThrow({ where: { name } })).id;
  [general, organization, youth] = [await committee("أمانة المحافظة"), await committee("أمانة التنظيم"), await committee("أمانة الشباب")];
  [head, assistant, office, plain] = [await role("أمين أمانة"), await role("أمين مساعد"), await role("عضو هيئة مكتب"), await role("عضو")];

  const at = (committeeId: number, roleId: number, level: number | null = dairut) => ({ committeeId, level, roleId });
  // Dairut level
  await makeMember("m1", "أحمد أمين المركز", dairut, at(general, head));
  await makeMember("m2", "بكر مساعد أول", dairut, at(general, assistant));
  await makeMember("m3", "جمال مساعد من منفلوط", manfalut, at(general, assistant));
  await makeMember("m4", "دينا هيئة مكتب", dairut, at(general, office));
  await makeMember("m5", "هاني عضو عادي", dairut, at(general, plain));
  await makeMember("m6", "وليد أمين الشباب", dairut, at(youth, head));
  await makeMember("m7", "زكي أمين الشباب الثاني", manfalut, at(youth, head));
  await makeMember("m8", "حسن مساعد الشباب", dairut, at(youth, assistant));
  await makeMember("m9", "طارق مكتب الشباب", dairut, at(youth, office));
  await makeMember("m10", "يوسف أمين التنظيم", dairut, at(organization, head), { status: "INACTIVE" });
  await makeMember("m11", "كريم مساعد التنظيم", dairut, at(organization, assistant));
  await makeMember("m12", "لؤي عضو الشباب من منفلوط", manfalut, at(youth, plain));
  // Governorate level
  await makeMember("g1", "مصطفى أمين المحافظة", null, at(general, head, null));
  await makeMember("g2", "نادر أمين شباب المحافظة", dairut, at(youth, head, null));
  // No secretariat
  await makeMember("n1", "سامي بلا أمانة", dairut, null);

  admin = await makeUser("SUPER_ADMIN");
  orgAll = await makeUser("ORG_ADMIN", { allCenters: true });
  orgA = await makeUser("ORG_ADMIN", { centerIds: [dairut] });
  entryA = await makeUser("DATA_ENTRY", { centerIds: [dairut] });
  viewerA = await makeUser("READ_ONLY", { centerIds: [dairut] });
});

test("leadership only: the general secretariat's أمين, أمين مساعد and عضو هيئة مكتب; the أمين of every other one", async () => {
  const f = await getFormation(admin, DAIRUT());
  assert.equal(f.title, "تشكيل أمانة مركز ديروط");
  assert.deepEqual(filled(f), {
    "أمين المركز": ["أحمد أمين المركز"],
    "أمين مساعد": ["بكر مساعد أول", "جمال مساعد من منفلوط"],
    "عضو هيئة مكتب": ["دينا هيئة مكتب"],
    "أمين التنظيم": ["يوسف أمين التنظيم"],
    "أمين أمانة الشباب": ["زكي أمين الشباب الثاني", "وليد أمين الشباب"], // by name
  });
  for (const k of ["m5", "m8", "m9", "m11", "m12", "g1", "g2", "n1"]) assert.ok(!memberIds(f).includes(id[k]!), `${k} is not in Dairut's formation`);
  assert.equal(f.secretariats.length, SECRETARIATS.length);
  assert.equal(f.secretariats[0]!.name, "أمانة المركز");
  assert.deepEqual(
    { total: f.total, slotCount: f.slotCount, filledSlots: f.filledSlots, duplicateSlots: f.duplicateSlots, outOfScope: f.outOfScope },
    { total: 7, slotCount: 3 + 1 + 43, filledSlots: 5, duplicateSlots: 1, outOfScope: 0 },
  );
  const slots = f.secretariats.flatMap((s) => s.slots);
  assert.deepEqual(slots.filter((s) => s.duplicate).map((s) => s.label), ["أمين أمانة الشباب"]);
  assert.ok(!slots.find((s) => s.label === "أمين مساعد")!.duplicate, "أمين مساعد may hold several");
  const inactive = slots.find((s) => s.label === "أمين التنظيم")!.rows[0]!;
  assert.ok(inactive.kind === "member" && !inactive.active, "inactive members are shown, marked");
  assert.deepEqual(f.missingNames, []);
});

test("scope: members outside it are placeholders, only in leadership slots, and still make a duplicate", async () => {
  const f = await getFormation(entryA, DAIRUT());
  const placeholder = "عضو من مركز منفلوط — خارج نطاق صلاحيتك";
  assert.deepEqual(filled(f), {
    "أمين المركز": ["أحمد أمين المركز"],
    "أمين مساعد": ["بكر مساعد أول", placeholder],
    "عضو هيئة مكتب": ["دينا هيئة مكتب"],
    "أمين التنظيم": ["يوسف أمين التنظيم"],
    "أمين أمانة الشباب": ["وليد أمين الشباب", placeholder],
  });
  assert.equal(f.outOfScope, 2, "m12 (plain عضو from Manfalout) is not counted");
  assert.equal(f.total, 7);
  assert.equal(f.duplicateSlots, 1);
  for (const k of ["m3", "m7", "m12"]) assert.ok(!memberIds(f).includes(id[k]!));
  assert.doesNotMatch(JSON.stringify(f), /جمال|زكي|لؤي/, "no name of an out-of-scope member anywhere in the result");
});

test("fields by role: masked ID and reveal for admins, masked for Data Entry, neither ID nor phone for Read Only", async () => {
  const row = async (user: SessionUser) => {
    const f = await getFormation(user, DAIRUT());
    const r = f.secretariats[0]!.slots[0]!.rows[0]!;
    assert.ok(r.kind === "member");
    return { columns: f.columns, nationalId: r.nationalId, phone: r.phone };
  };
  const a = await row(admin);
  assert.deepEqual(a.columns, { nationalId: true, phone: true, reveal: true });
  assert.match(a.nationalId!, /^\d{4}\*+\d{3}$/);
  assert.match(a.phone!, /^01\d{9}$/);
  assert.deepEqual((await row(orgA)).columns, { nationalId: true, phone: true, reveal: true });
  const e = await row(entryA);
  assert.deepEqual(e.columns, { nationalId: true, phone: true, reveal: false });
  assert.match(e.nationalId!, /\*/);
  assert.deepEqual(await row(viewerA), { columns: { nationalId: false, phone: false, reveal: false }, nationalId: null, phone: null });
});

test("governorate page: all-centers users only; a center outside the scope is refused", async () => {
  const gov = { kind: "governorate" } as const;
  for (const user of [admin, orgAll]) {
    const f = await getFormation(user, gov);
    assert.equal(f.title, "تشكيل أمانة المحافظة");
    assert.deepEqual(filled(f), { "أمين المحافظة": ["مصطفى أمين المحافظة"], "أمين أمانة الشباب": ["نادر أمين شباب المحافظة"] });
  }
  for (const user of [orgA, entryA, viewerA]) await assert.rejects(getFormation(user, gov), ForbiddenError);
  await assert.rejects(getFormation(entryA, { kind: "center", centerId: manfalut, centerName: "منفلوط" }), ForbiddenError);
  // A Manfalout-scoped view of Dairut's formation is refused even though Manfalout members sit in it.
  const entryB = await makeUser("DATA_ENTRY", { centerIds: [manfalut] });
  await assert.rejects(getFormation(entryB, DAIRUT()), ForbiddenError);
});

test("full national IDs (print): only with nationalId.reveal, only for members in scope, ONE audit row without numbers", async () => {
  const before = await db.auditLog.count({ where: { action: "formation.printFullId" } });
  const f = await getFormation(admin, DAIRUT(), { fullNationalIds: true });
  assert.ok(f.fullNationalIds);
  const ids = f.secretariats.flatMap((s) => s.slots.flatMap((x) => x.rows.flatMap((r) => (r.kind === "member" ? [r.nationalId] : []))));
  assert.equal(ids.length, 7);
  assert.ok(ids.every((n) => /^\d{14}$/.test(n!)));
  const rows = await db.auditLog.findMany({ where: { action: "formation.printFullId" }, orderBy: { id: "asc" } });
  assert.equal(rows.length, before + 1);
  assert.deepEqual(rows.at(-1)!.details, { level: "ديروط", count: 7 });
  assert.equal(rows.at(-1)!.entityId, String(dairut));
  assert.doesNotMatch(JSON.stringify([rows.at(-1)!.summary, rows.at(-1)!.details]), /\d{6,}/);

  const scoped = await getFormation(orgA, DAIRUT(), { fullNationalIds: true });
  const scopedRows = scoped.secretariats.flatMap((s) => s.slots.flatMap((x) => x.rows));
  assert.equal(scopedRows.filter((r) => r.kind === "member" && /^\d{14}$/.test(r.nationalId!)).length, 5);
  assert.equal(scopedRows.filter((r) => r.kind === "outOfScope").length, 2);
  assert.deepEqual((await db.auditLog.findMany({ where: { action: "formation.printFullId" }, orderBy: { id: "desc" }, take: 1 }))[0]!.details, {
    level: "ديروط",
    count: 5,
  });

  const entry = await getFormation(entryA, DAIRUT(), { fullNationalIds: true });
  assert.ok(!entry.fullNationalIds, "asked without the permission: ignored");
  assert.ok(entry.secretariats[0]!.slots[0]!.rows.every((r) => r.kind !== "member" || r.nationalId!.includes("*")));
  assert.equal(await db.auditLog.count({ where: { action: "formation.printFullId" } }), before + 2, "no audit row for Data Entry");
});

test("a list entry renamed in the settings: the page names it, the import refuses the sheet", async () => {
  await db.committeeRole.update({ where: { id: office }, data: { name: "عضو المكتب" } });
  try {
    const f = await getFormation(admin, DAIRUT());
    assert.deepEqual(f.missingNames, ["عضو هيئة مكتب"]);
    assert.deepEqual(f.secretariats[0]!.slots.map((s) => s.label), ["أمين المركز", "أمين مساعد"]);
    const sheet = new File([toCsv([["تشكيل أمانة مركز ديروط"], ["الموقع التنظيمي", "الاسم", "الوظيفة", "الرقم القومي", "التلفون", "العنوان"], ["أمين مساعد", "", "", "29001152599131", "", ""]])], "s.csv");
    await assert.rejects(previewFormationImport(admin, sheet), (e: unknown) => e instanceof UserFacingError && /«عضو هيئة مكتب»/.test(e.message));
  } finally {
    await db.committeeRole.update({ where: { id: office }, data: { name: "عضو هيئة مكتب" } });
  }
  assert.deepEqual((await getFormation(admin, DAIRUT())).missingNames, []);
});

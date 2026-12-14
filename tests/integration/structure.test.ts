import { before, test } from "node:test";
import assert from "node:assert/strict";
import {
  createStructureItem,
  deleteStructureItem,
  listStructure,
  moveStructureItem,
  renameStructureItem,
} from "../../src/server/structure/service";
import { UserFacingError } from "../../src/server/result";
import { db, makeUser, resetDatabase } from "./helpers";
import type { SessionUser } from "../../src/lib/permissions";

let admin: SessionUser;
let originGovernorateId: number;

before(async () => {
  await resetDatabase();
  admin = await makeUser("SUPER_ADMIN");
  originGovernorateId = (await db.originGovernorate.create({ data: { name: "سوهاج", nameNormalized: "سوهاج", sortOrder: 1 } })).id;
});

async function makeMember(centerId: number, partyUnitId: number | null, positionId: number, origin: { districtId?: number } = {}) {
  const n = Math.random().toString(36).slice(2, 10);
  return db.member.create({
    data: {
      partyCode: n.slice(0, 6), fullName: "عضو اختبار تجريبي", nameNormalized: "عضو اختبار تجريبي",
      nationalIdEncrypted: "v1:test", nationalIdHash: `hash-${n}`, nationalIdLast4: "0000",
      birthDate: new Date("1990-01-01"), gender: "MALE", phone: "01000000000",
      originGovernorateId, originDistrictId: origin.districtId ?? null, originDistrictOther: origin.districtId ? null : "غير مدرج",
      centerId, partyUnitId, positionId, occupationStatus: "NOT_WORKING", joinDate: new Date("2020-01-01"), formType: "FIRST_TIME",
    },
  });
}

test("create: new items get the next order; duplicates are blocked after Arabic normalization", async () => {
  const a = await createStructureItem(admin, "center", "مركز ألف");
  const b = await createStructureItem(admin, "center", "مركز باء");
  const centers = await listStructure("center");
  assert.deepEqual(centers.map((c) => c.id), [a, b]);
  await assert.rejects(createStructureItem(admin, "center", "مركز الف"), UserFacingError); // أ vs ا
});

test("villages: same name allowed in another center, not twice in one center", async () => {
  const [c1, c2] = await listStructure("center");
  await createStructureItem(admin, "village", "قرية النخيل", c1!.id);
  await createStructureItem(admin, "village", "قرية النخيل", c2!.id);
  await assert.rejects(createStructureItem(admin, "village", "قريه النخيل", c1!.id), /توجد قرية بنفس الاسم/);
  await assert.rejects(createStructureItem(admin, "village", "قرية بلا مركز", 999_999), /المركز غير موجود/);
  assert.equal((await listStructure("village", { parentId: c1!.id })).length, 1);
});

test("rename updates the name and the village's normalized name; clash refused", async () => {
  const [v] = await listStructure("village");
  await renameStructureItem(admin, "village", v!.id, "قرية الزيتون");
  const row = await db.village.findUniqueOrThrow({ where: { id: v!.id } });
  assert.equal(row.name, "قرية الزيتون");
  assert.equal(row.nameNormalized, "قريه الزيتون");
  const [, c2] = await listStructure("center");
  await assert.rejects(renameStructureItem(admin, "center", c2!.id, "مركز ألف"), UserFacingError);
});

test("reorder swaps neighbours and rewrites 1..n; villages can't be reordered", async () => {
  const p1 = await createStructureItem(admin, "position", "عضو");
  const p2 = await createStructureItem(admin, "position", "أمين مركز");
  const p3 = await createStructureItem(admin, "position", "أمين شباب");
  await moveStructureItem(admin, "position", p3, "up");
  assert.deepEqual((await listStructure("position")).map((p) => p.id), [p1, p3, p2]);
  await moveStructureItem(admin, "position", p1, "up"); // already first: no change
  assert.deepEqual((await listStructure("position")).map((p) => p.id), [p1, p3, p2]);
  const orders = (await db.partyPosition.findMany({ orderBy: { sortOrder: "asc" } })).map((p) => p.sortOrder);
  assert.deepEqual(orders, [1, 2, 3]);
  const [v] = await listStructure("village");
  await assert.rejects(moveStructureItem(admin, "village", v!.id, "up"), UserFacingError);
});

test("delete: refused while in use (with the reason), allowed when unused", async () => {
  const [c1] = await listStructure("center");
  const [pos] = await listStructure("position");
  const village = (await listStructure("village", { parentId: c1!.id }))[0]!;
  await makeMember(c1!.id, village.id, pos!.id);

  const center = (await listStructure("center")).find((c) => c.id === c1!.id)!;
  assert.match(center.inUse ?? "", /أعضاء/);
  assert.match(center.inUse ?? "", /قرى/);
  await assert.rejects(deleteStructureItem(admin, "center", c1!.id), /لا يمكن الحذف/);
  await assert.rejects(deleteStructureItem(admin, "village", village.id), /لا يمكن الحذف/);
  await assert.rejects(deleteStructureItem(admin, "position", pos!.id), /لا يمكن الحذف/);

  const spare = await createStructureItem(admin, "committee", "لجنة مؤقتة");
  await deleteStructureItem(admin, "committee", spare);
  assert.equal(await db.committee.count({ where: { id: spare } }), 0);
});

test("a center assigned to a user can't be deleted", async () => {
  const c = await createStructureItem(admin, "center", "مركز مخصص لمستخدم");
  await makeUser("DATA_ENTRY", { centerIds: [c] });
  await assert.rejects(deleteStructureItem(admin, "center", c), /صلاحيات مستخدمين/);
});

test("every change is audited with the actor", async () => {
  const actions = await db.auditLog.groupBy({ by: ["action"], where: { actorId: admin.id }, _count: true });
  const has = (a: string) => actions.some((x) => x.action === a);
  assert.ok(["settings.create", "settings.rename", "settings.reorder", "settings.delete"].every(has), JSON.stringify(actions));
});

test("origin lists: governorates reorderable; districts unique per governorate AND type; delete blocked while used", async () => {
  const gov = await createStructureItem(admin, "originGov", "محافظة اختبار");
  assert.deepEqual((await listStructure("originGov")).map((g) => g.id), [originGovernorateId, gov]);
  await moveStructureItem(admin, "originGov", gov, "up");
  assert.deepEqual((await listStructure("originGov")).map((g) => g.id), [gov, originGovernorateId]);

  const markaz = await createStructureItem(admin, "originDistrict", "طهطا", originGovernorateId, "MARKAZ");
  const qism = await createStructureItem(admin, "originDistrict", "طهطا", originGovernorateId, "QISM"); // same name, other type: allowed
  await assert.rejects(createStructureItem(admin, "originDistrict", "طهطا", originGovernorateId, "MARKAZ"), /يوجد مركز طهطا/);
  await createStructureItem(admin, "originDistrict", "طهطا", gov, "MARKAZ"); // other governorate: allowed
  await assert.rejects(createStructureItem(admin, "originDistrict", "اختبار", 999_999, "MARKAZ"), /المحافظة غير موجودة/);
  await assert.rejects(moveStructureItem(admin, "originDistrict", markaz, "up"), UserFacingError);

  // Listed by type (مركز, قسم, مدينة) then name.
  const list = await listStructure("originDistrict", { parentId: originGovernorateId });
  assert.deepEqual(list.map((d) => d.id), [markaz, qism]);
  await renameStructureItem(admin, "originDistrict", qism, "طهطا", "CITY");
  assert.equal((await db.originDistrict.findUniqueOrThrow({ where: { id: qism } })).type, "CITY");

  const [pos] = await listStructure("position");
  const [c1] = await listStructure("center");
  await makeMember(c1!.id, null, pos!.id, { districtId: markaz });
  await assert.rejects(deleteStructureItem(admin, "originDistrict", markaz), /لا يمكن الحذف/);
  await assert.rejects(deleteStructureItem(admin, "originGov", originGovernorateId), /لا يمكن الحذف/);
  await deleteStructureItem(admin, "originDistrict", qism);
  assert.equal(await db.originDistrict.count({ where: { id: qism } }), 0);
});

test("secretariats: a center-level name (never the same as another name); roles are their own list", async () => {
  const general = await createStructureItem(admin, "committee", "أمانة المحافظة");
  const youth = await createStructureItem(admin, "committee", "أمانة الشباب");
  await renameStructureItem(admin, "committee", general, "أمانة المحافظة", undefined, "أمانة المركز");
  const item = (await listStructure("committee")).find((c) => c.id === general)!;
  assert.equal(item.centerLevelName, "أمانة المركز");
  // undefined keeps it; the same as the name, or another secretariat's name, is refused; "" removes it
  await renameStructureItem(admin, "committee", general, "أمانة المحافظة");
  assert.equal((await db.committee.findUniqueOrThrow({ where: { id: general } })).centerLevelName, "أمانة المركز");
  await assert.rejects(renameStructureItem(admin, "committee", general, "أمانة المحافظة", undefined, "امانة المحافظة"), UserFacingError);
  await assert.rejects(renameStructureItem(admin, "committee", general, "أمانة المحافظة", undefined, "أمانة الشباب"), UserFacingError);
  await assert.rejects(createStructureItem(admin, "committee", "أمانة المركز"), /يوجد/);
  await assert.rejects(renameStructureItem(admin, "committee", youth, "أمانة المركز"), /يوجد/);
  await renameStructureItem(admin, "committee", general, "أمانة المحافظة", undefined, "");
  assert.equal((await db.committee.findUniqueOrThrow({ where: { id: general } })).centerLevelName, null);
  const audit = await db.auditLog.findFirstOrThrow({ where: { entityType: "Committee", entityId: String(general), action: "settings.rename" }, orderBy: { createdAt: "asc" } });
  assert.match(audit.summary, /على مستوى المركز: أمانة المركز/);

  const roleA = await createStructureItem(admin, "committeeRole", "أمين أمانة");
  const roleB = await createStructureItem(admin, "committeeRole", "عضو");
  await moveStructureItem(admin, "committeeRole", roleB, "up");
  assert.deepEqual((await listStructure("committeeRole")).map((r) => r.id), [roleB, roleA]);
  await renameStructureItem(admin, "committeeRole", roleA, "أمين أمانة");
  await assert.rejects(createStructureItem(admin, "committeeRole", "عضو"), /يوجد/);
  await deleteStructureItem(admin, "committeeRole", roleA);
  assert.equal(await db.committeeRole.count(), 1);
});

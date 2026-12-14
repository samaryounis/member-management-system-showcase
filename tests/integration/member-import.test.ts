import { before, test } from "node:test";
import assert from "node:assert/strict";
import { toCsv } from "../../src/lib/csv";
import type { SessionUser } from "../../src/lib/permissions";
import { IMPORT_COLUMNS, IMPORT_MAX_ROWS } from "../../src/lib/validation/member-import";
import { exportMembersCsv } from "../../src/server/export/members-export";
import { importMembers, previewMemberImport } from "../../src/server/import/members-import";
import { ForbiddenError, UserFacingError } from "../../src/server/result";
import { db, makeOrigins, makeUser, resetDatabase } from "./helpers";

let admin: SessionUser, orgA: SessionUser;
let centerA: number, centerB: number;

// Synthetic national IDs (serial 99xx): a different birth day for every n; male.
const nid = (n: number) => {
  const d = new Date(Date.UTC(1960, 0, 1) + n * 86_400_000).toISOString().slice(2, 10).replace(/-/g, "");
  return `2${d}25${"9913"}1`;
};
type Row = Partial<Record<string, string>>;
const row = (n: number, extra: Row = {}): Row => ({
  form_type: "أول مرة",
  full_name: `محمد اختبار ${"ابتثجحخدذر"[n % 10]}${"سشصضطظعغفق"[Math.floor(n / 10) % 10]}${"كلمنهوي"[Math.floor(n / 100) % 7]} حسن`,
  phone: "01012345678",
  origin_governorate: "أسيوط",
  origin_district: "ديروط",
  national_id: nid(n),
  center: "ديروط",
  position: "عضو",
  join_date: "2020-05-01",
  occupation_status: "لا يعمل",
  ...extra,
});
const file = (rows: Row[], name = "members.csv") =>
  new File([toCsv([IMPORT_COLUMNS.map((c) => c.key), ...rows.map((r) => IMPORT_COLUMNS.map((c) => r[c.key] ?? ""))])], name);
async function confirm(user: SessionUser, f: File, warningsAccepted = false) {
  return importMembers(user, f, { token: (await previewMemberImport(user, f)).token, warningsAccepted });
}

before(async () => {
  await resetDatabase();
  await makeOrigins();
  centerA = (await db.center.create({ data: { name: "ديروط" } })).id;
  centerB = (await db.center.create({ data: { name: "منفلوط" } })).id;
  await db.village.create({ data: { name: "النخيلة", nameNormalized: "النخيله", centerId: centerA } });
  await db.partyPosition.create({ data: { name: "عضو" } });
  admin = await makeUser("SUPER_ADMIN");
  orgA = await makeUser("ORG_ADMIN", { centerIds: [centerA], canExport: true });
});

test("mixed file: every bad row is explained, only the good rows are saved, audited without row contents", async () => {
  const f = file([
    row(1, { party_code: "048213", party_unit: "النخيلة", consent_date: "2020-05-01", consent_method: "paper_form", syndicates: "نقابة المهندسين:123;نادي أسيوط" }), // 2
    row(2, { center: "", phone: "+20 101 234 5678" }), // 3: أمانة المحافظة, no consent
    row(3, { national_id: "123" }), // 4
    row(4, { phone: "0123" }), // 5
    row(5, { center: "مركز وهمي" }), // 6
    row(6, { position: "منصب وهمي" }), // 7
    row(7), // 8 + 9: same national ID
    row(8, { national_id: nid(7) }),
    row(9, { consent_date: "2020-05-01" }), // 10: half a consent
    row(10, { origin_district: "مصر الجديدة" }), // 11: in another governorate
    row(11, { full_name: "" }), // 12
  ]);
  const p = await previewMemberImport(admin, f);
  assert.deepEqual([p.total, p.valid, p.errorRows, p.noConsent, p.warningRows], [11, 2, 9, 1, 0]);
  assert.deepEqual([...new Set(p.errors.map((e) => e.row))], [4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const messages = (r: number) => p.errors.filter((e) => e.row === r).map((e) => `${e.column}: ${e.message}`).join("|");
  assert.match(messages(6), /غير موجود في قائمة المراكز/);
  assert.match(messages(7), /المناصب/);
  assert.match(messages(8), /مكرر في الملف/);
  assert.match(messages(11), /هذه المحافظة/);
  assert.deepEqual(p.sample.map((s) => s.row), [2, 3]);
  assert.equal(await db.member.count(), 0, "a preview saves nothing");

  assert.deepEqual(await confirm(admin, f), { created: 2, errors: 9 });
  const saved = await db.member.findMany({ include: { syndicates: true }, orderBy: { birthDate: "asc" } });
  assert.equal(saved.length, 2);
  const [a, b] = [saved[0]!, saved[1]!];
  assert.deepEqual([a.partyCode, a.centerId, a.status, a.gender, a.consentRecordedById, a.createdById], ["048213", centerA, "ACTIVE", "MALE", admin.id, admin.id]);
  assert.deepEqual(a.syndicates.map((s) => s.membershipNumber).sort(), ["123", null].sort());
  assert.deepEqual([b.centerId, b.phone, b.consentDate, b.consentMethod, b.consentRecordedById], [null, "01012345678", null, null, null]);

  const log = await db.auditLog.findFirstOrThrow({ where: { action: "member.import" } });
  assert.deepEqual(log.details, { created: 2, errors: 9 }, "no file name: it could hold a person's name");
  assert.ok(!/محمد|048213|010/.test(log.summary));

  const again = await previewMemberImport(admin, f);
  assert.equal(again.valid, 0);
  assert.match(again.errors.filter((e) => e.row === 2).map((e) => e.message).join("|"), /مسجل بالفعل لعضو آخر.*مستخدم بالفعل/);
  await assert.rejects(confirm(admin, f), /لا توجد صفوف صالحة/);
});

test("scoped Org Admin: only their centers, a center in every row, and no details of members outside", async () => {
  await confirm(admin, file([row(20, { center: "منفلوط" })]));
  const p = await previewMemberImport(orgA, file([row(21), row(22, { center: "منفلوط" }), row(23, { center: "" }), row(20)]));
  assert.equal(p.valid, 1);
  assert.deepEqual([...new Set(p.errors.map((e) => e.row))], [3, 4, 5]);
  assert.match(p.errors.find((e) => e.row === 3)!.message, /لا يمكنك/);
  assert.match(p.errors.find((e) => e.row === 5)!.message, /خارج نطاقك/);
});

test("same name in the same center is a warning that must be accepted", async () => {
  const f = file([row(30, { full_name: "سعيد محمود علي" }), row(31, { full_name: "سعيد محمود على" })]);
  const p = await previewMemberImport(admin, f);
  assert.deepEqual([p.valid, p.warningRows], [2, 2]);
  await assert.rejects(confirm(admin, f), /التنبيهات/);
  assert.equal((await confirm(admin, f, true)).created, 2);
});

test("confirm saves what was previewed or nothing: changed file, changed data, and a failure in the middle", async () => {
  const f = file([row(40), row(41)]);
  const { token } = await previewMemberImport(admin, f);
  const count = await db.member.count();
  await assert.rejects(importMembers(admin, file([row(40), row(42)]), { token, warningsAccepted: true }), /تغيرت البيانات/);
  await confirm(admin, file([row(41)]));
  await assert.rejects(importMembers(admin, f, { token, warningsAccepted: true }), /تغيرت البيانات/);
  assert.equal(await db.member.count(), count + 1);

  // A database error in the LAST batch removes the earlier batches too.
  await db.$executeRawUnsafe(`ALTER TABLE "Member" ADD CONSTRAINT test_fail CHECK ("partyCode" <> '999999')`);
  try {
    const big = file(Array.from({ length: 900 }, (_, i) => row(1000 + i, i === 899 ? { party_code: "999999" } : {})));
    await assert.rejects(confirm(admin, big, true));
    assert.equal(await db.member.count(), count + 1);
  } finally {
    await db.$executeRawUnsafe(`ALTER TABLE "Member" DROP CONSTRAINT test_fail`);
  }
});

test("file problems: type, encoding, size, header, row limit", async () => {
  const bad = (f: unknown) => previewMemberImport(admin, f);
  await assert.rejects(bad(null), /اختر ملف/);
  await assert.rejects(bad("text"), UserFacingError);
  await assert.rejects(bad(file([row(50)], "members.xlsx")), /بصيغة CSV/);
  await assert.rejects(bad(new File([new Uint8Array([0xff, 0xfe, 0x41, 0])], "a.csv")), /UTF-8/);
  await assert.rejects(bad(new File(["a\0b"], "a.csv")), /UTF-8/);
  await assert.rejects(bad(new File([new Uint8Array(5 * 1024 * 1024 + 1)], "a.csv")), /أكبر من/);
  await assert.rejects(bad(file([])), /لا يحتوي على صفوف/);
  await assert.rejects(bad(file(Array.from({ length: IMPORT_MAX_ROWS + 1 }, () => ({ full_name: "x" })))), /الحد الأقصى/);
});

test("10,000 rows: preview and import finish in reasonable time", async () => {
  const before = await db.member.count();
  const f = file(Array.from({ length: IMPORT_MAX_ROWS }, (_, i) => row(3000 + i, { center: "منفلوط" })));
  const t0 = performance.now();
  const p = await previewMemberImport(admin, f);
  const t1 = performance.now();
  assert.equal(p.valid, IMPORT_MAX_ROWS, JSON.stringify(p.errors.slice(0, 3)));
  const r = await importMembers(admin, f, { token: p.token, warningsAccepted: true });
  const t2 = performance.now();
  console.log(`preview ${Math.round(t1 - t0)} ms, import ${Math.round(t2 - t1)} ms`);
  assert.equal(await db.member.count(), before + r.created);
  assert.ok(t1 - t0 < 15_000 && t2 - t1 < 60_000);
});

test("export: phone and full national ID only for Super Admin and only when asked; audited", async () => {
  const filters = { centerId: centerA, partyCode: "048213" };
  const plain = await exportMembersCsv(admin, filters, "name", "search");
  assert.ok(!plain.csv.includes("01012345678") && !plain.csv.includes(nid(1)));
  const full = await exportMembersCsv(admin, filters, "name", "search", ["phone", "nationalId"]);
  assert.equal(full.rows, 1);
  assert.ok(full.csv.includes("01012345678") && full.csv.includes(nid(1)));
  const log = await db.auditLog.findFirstOrThrow({ where: { action: "member.export" }, orderBy: { createdAt: "desc" } });
  assert.deepEqual((log.details as { columns: string[] }).columns, ["phone", "nationalId"]);
  assert.ok(!JSON.stringify([log.summary, log.details]).includes(nid(1)));
  const n = await db.auditLog.count();
  await assert.rejects(exportMembersCsv(orgA, filters, "name", "search", ["phone"]), ForbiddenError);
  assert.equal(await db.auditLog.count(), n);
  assert.equal((await exportMembersCsv(orgA, { centerId: centerB }, "name", "search")).rows, 0, "another center stays out of reach");
});

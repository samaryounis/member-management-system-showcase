import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SECRETARIATS, SECRETARIAT_ROLES } from "../../prisma/data/party-lists";
import { normalizeArabic } from "../../src/lib/arabic";
import { parseCsv, parseCsvRows, toCsv, type CsvRow } from "../../src/lib/csv";
import { formationPlan, type FormationLevel } from "../../src/lib/formation";
import {
  checkFormationRows,
  formationSlotIndex,
  formationSlotKey,
  formationTemplateCsv,
  formationTitleLevel,
  readFormationSheet,
  type FormationSheetRow,
} from "../../src/lib/formation-import";
import { IMPORT_COLUMNS, readImportHeader } from "../../src/lib/validation/member-import";

const centers = [
  { id: 1, name: "أسيوط" },
  { id: 2, name: "ديروط" },
  { id: 3, name: "قسم أول" },
  { id: 4, name: "منفلوط" },
];
const committees = SECRETARIATS.map((s, i) => ({ id: i + 1, name: s.name, centerLevelName: s.centerLevelName ?? null }));
const roles = SECRETARIAT_ROLES.map((name, i) => ({ id: i + 1, name }));
const dairut: FormationLevel = { kind: "center", centerId: 2, centerName: "ديروط" };
const TODAY = new Date(Date.UTC(2026, 11, 12));
const HEADER = ["الموقع التنظيمي", "الاسم", "الوظيفة", "الرقم القومي", "التلفون", "العنوان"];
const sheet = (rows: string[][]): CsvRow[] => parseCsvRows(toCsv(rows));
const sample = () => parseCsvRows(readFileSync("docs/samples/formation-test.csv", "utf8"));

test("the level comes from a title: center (with or without «مركز»), governorate, never guessed", () => {
  assert.deepEqual(formationTitleLevel("تشكيل أمانة مركز ديروط", centers), dairut);
  assert.deepEqual(formationTitleLevel("تشكيل امانه مركز ديروط ٢٠٢٦", centers), dairut);
  assert.deepEqual(formationTitleLevel("تشكيل أمانة قسم أول", centers), { kind: "center", centerId: 3, centerName: "قسم أول" });
  assert.deepEqual(formationTitleLevel("تشكيل أمانة مركز أسيوط", centers), { kind: "center", centerId: 1, centerName: "أسيوط" });
  assert.deepEqual(formationTitleLevel("تشكيل أمانة المحافظة", centers), { kind: "governorate" });
  assert.deepEqual(formationTitleLevel("تشكيل أمانة محافظة أسيوط", centers), { kind: "governorate" });
  assert.equal(formationTitleLevel("تشكيل أمانة أسيوط", centers)?.kind, "ambiguous");
  assert.equal(formationTitleLevel("تشكيل أمانة مركز ديروطي", centers)?.kind, "unknown");
  assert.equal(formationTitleLevel("تشكيل أمانة مركز وهمي", centers)?.kind, "unknown");
  assert.equal(formationTitleLevel("أمانة محافظة أسيوط", centers), null);
  assert.equal(formationTitleLevel("المنظمة السياسية", centers), null);
});

test("the fake sample: title rows, a blank row, the header, then 17 rows with their real row numbers", () => {
  const s = readFormationSheet(sample(), centers);
  assert.ok(s.ok);
  assert.deepEqual(s.level, dairut);
  assert.equal(s.rows.length, 17);
  assert.deepEqual(s.rows[0], {
    row: 6,
    slot: "أمين المركز",
    fullName: "عضو تجريبي وهمي أول",
    jobTitle: "مهندس",
    nationalId: "29001152599131",
    phone: "01000000001",
    address: "شارع تجريبي ١ - ديروط",
  });
  assert.equal(s.rows.at(-1)!.row, 22);
});

test("the header is found by its six names, in any order; anything else refuses the file", () => {
  const title = ["تشكيل أمانة مركز ديروط"];
  const reordered = readFormationSheet(sheet([title, [...HEADER].reverse(), ["", "", "29001152599131", "", "عضو أول", "أمين المركز"]]), centers);
  assert.ok(reordered.ok && reordered.rows[0]!.slot === "أمين المركز" && reordered.rows[0]!.nationalId === "29001152599131");

  const refused = (rows: string[][]) => {
    const r = readFormationSheet(sheet(rows), centers);
    assert.ok(!r.ok, JSON.stringify(rows));
    return r.error;
  };
  assert.match(refused([title, ["م", ...HEADER]]), /أعمدة غير معروفة.*«م»/);
  assert.match(refused([title, [...HEADER, "الاسم"]]), /أعمدة مكررة: «الاسم»/);
  assert.match(refused([title, HEADER.filter((h) => h !== "التلفون")]), /أعمدة ناقصة: «التلفون»/);
  assert.match(refused([title, ["الاسم", "رقم", "عنوان"]]), /لم يُعثر على صف أسماء الأعمدة/);
  assert.match(refused([HEADER]), /عنوان يحدد المستوى/);
  assert.match(refused([["تشكيل أمانة مركز وهمي"], HEADER]), /لا يذكر مركزًا موجودًا/);
  assert.match(refused([["تشكيل أمانة أسيوط"], HEADER]), /يحتمل المركز والمحافظة/);
  assert.match(refused([title, ["تشكيل أمانة المحافظة"], HEADER]), /أكثر من مستوى/);
  assert.match(refused([title, [...HEADER, ""], ["أمين المركز", "عضو", "", "29001152599131", "", "", "ملاحظة"]]), /الصف ٣: قيمة في عمود بلا اسم/);

  const repeatedHeader = readFormationSheet(sheet([title, HEADER, ["أمانة الشباب", "عضو", "", "29001152599131", "", ""], HEADER]), centers);
  assert.ok(repeatedHeader.ok && repeatedHeader.rows.length === 1, "a repeated header row (a sheet over two pages) is skipped");
});

test("a title line without separators, then rows with «;» (Excel in some locales)", () => {
  const text = "تشكيل أمانة مركز ديروط\r\n" + HEADER.join(";") + "\r\nأمانة الشباب;عضو;;29001152599131;;\r\n";
  assert.deepEqual(parseCsv(text)[1], HEADER);
  const s = readFormationSheet(parseCsvRows(text), centers);
  assert.ok(s.ok && s.rows[0]!.slot === "أمانة الشباب");
});

test("slots: the formation's labels, and a secretariat's name for its أمين; per level", () => {
  const index = formationSlotIndex(formationPlan(dairut, committees, roles));
  const slot = (text: string) => index.get(formationSlotKey(text))?.key;
  assert.equal(slot("أمين المركز"), "1:1");
  assert.equal(slot("أمانة المركز"), "1:1");
  assert.equal(slot("أمين مساعد"), "1:2");
  assert.equal(slot("عضو هيئة مكتب"), "1:3");
  assert.equal(slot("عضو هيئه مكتب"), "1:3", "spelling variants match after normalization");
  assert.equal(slot("أمين التنظيم"), "2:1");
  assert.equal(slot("أمانة التنظيم"), "2:1");
  assert.equal(slot("أمانة الشباب"), "3:1");
  assert.equal(slot("أمين أمانة الشباب"), "3:1");
  assert.equal(slot("أمين المحافظة"), undefined, "the governorate's head is not a slot of a center sheet");
  assert.equal(slot("عضو"), undefined);
  assert.equal(slot("أمين مساعد أمانة الشباب"), undefined, "only the أمين of a specialized secretariat");

  const gov = formationSlotIndex(formationPlan({ kind: "governorate" }, committees, roles));
  assert.equal(gov.get(formationSlotKey("أمين المحافظة"))?.key, "1:1");
  assert.equal(gov.get(formationSlotKey("أمانة المحافظة"))?.key, "1:1");
  assert.equal(gov.get(formationSlotKey("أمين المركز")), undefined);
});

test("the owner's variants: «هيئة المكتب», «أمينة» / «مساعدة», «عضوة»; nothing else", () => {
  const plan = formationPlan(dairut, committees, roles);
  const index = formationSlotIndex(plan);
  const slot = (text: string) => index.get(formationSlotKey(text))?.key;
  const accepted: [string, string][] = [
    ["عضو هيئة المكتب", "1:3"],
    ["عضوة هيئة مكتب", "1:3"],
    ["عضوة هيئة المكتب", "1:3"],
    ["عضوه هيئه المكتب", "1:3"],
    ["أمينة المركز", "1:1"],
    ["أمينة مساعدة", "1:2"],
    ["أمينة مساعد", "1:2"],
    ["أمين مساعدة", "1:2"],
    ["أمينة التنظيم", "2:1"],
    ["أمينة أمانة المرأة", "4:1"],
  ];
  for (const [text, key] of accepted) assert.equal(slot(text), key, text);
  for (const text of ["عضو الهيئة", "عضو هيئة", "عضو مكتب", "أمين الأمانة", "الأمين المساعد", "أمينة عامة", "عضو هيئة المكتب التنفيذي", "عضوات هيئة المكتب", "أمينات مساعدات"]) {
    assert.equal(slot(text), undefined, text);
  }
  assert.equal(formationSlotKey("  عضوة   هيئة  المكتب "), formationSlotKey("عضو هيئة مكتب"));
  assert.equal(formationSlotKey("أمانة المساعدات"), normalizeArabic("أمانة المساعدات"), "whole words only");

  // In a sheet: the variants are rows like any other; a one-person slot written two ways is still the same slot twice.
  const rows: FormationSheetRow[] = [
    { row: 3, slot: "أمينة المركز", fullName: "أ", jobTitle: "", nationalId: "29503102599121", phone: "", address: "" },
    { row: 4, slot: "عضوة هيئة المكتب", fullName: "ب", jobTitle: "", nationalId: "28207142599121", phone: "", address: "" },
    { row: 5, slot: "أمين المركز", fullName: "ج", jobTitle: "", nationalId: "29001152599131", phone: "", address: "" },
    { row: 6, slot: "عضو الهيئة", fullName: "د", jobTitle: "", nationalId: "27805012599111", phone: "", address: "" },
  ];
  const { checked } = checkFormationRows(rows, plan, TODAY);
  const seen = checked.map((c) => [c.sheet.row, c.slot?.label ?? null, c.issues.map((i) => i.message).join(" | ")] as const);
  assert.deepEqual(seen.map(([row, label]) => [row, label]), [[3, "أمين المركز"], [4, "عضو هيئة مكتب"], [5, "أمين المركز"], [6, null]]);
  assert.match(seen[0]![2], /^موقع لفرد واحد مكرر في الملف \(الصفوف ٣، ٥\)/);
  assert.equal(seen[1]![2], "");
  assert.match(seen[2]![2], /^موقع لفرد واحد مكرر في الملف \(الصفوف ٣، ٥\)/);
  assert.match(seen[3]![2], /^موقع غير معروف «عضو الهيئة»/);
});

test("the sample's rows: vacant slots skipped; every error of the file alone, on every copy", () => {
  const s = readFormationSheet(sample(), centers);
  assert.ok(s.ok);
  const { vacant, checked } = checkFormationRows(s.rows, formationPlan(s.level, committees, roles), TODAY);
  assert.deepEqual(vacant, [11, 14]);
  const issues = Object.fromEntries(checked.map((c) => [c.sheet.row, c.issues.map((i) => `${i.column}: ${i.message}`)]));
  for (const row of [6, 7, 8, 9, 10, 12, 13]) assert.deepEqual(issues[row], [], `row ${row}`);
  assert.match(issues[15]!.join(), /الرقم القومي: /);
  assert.match(issues[16]!.join(), /الموقع التنظيمي: موقع غير معروف «أمانة وهمية»/);
  assert.match(issues[17]!.join(), /موقع لفرد واحد مكرر في الملف \(الصفوف ١٧، ١٨\)/);
  assert.match(issues[18]!.join(), /موقع لفرد واحد مكرر في الملف \(الصفوف ١٧، ١٨\)/);
  assert.match(issues[19]!.join(), /نفس الشخص في أكثر من صف \(الصفوف ١٩، ٢٠\)/);
  assert.match(issues[20]!.join(), /نفس الشخص في أكثر من صف/);
  assert.match(issues[21]!.join(), /موقع غير معروف «أمين المحافظة»/);
  assert.match(issues[22]!.join(), /الموقع التنظيمي فارغ/);
  assert.equal(checked.find((c) => c.sheet.row === 7)!.slot!.key, "1:2");
  assert.equal(checked.find((c) => c.sheet.row === 13)!.slot!.label, "أمين أمانة المرأة");
});

test("أمين مساعد and عضو هيئة مكتب may repeat; a name without a national ID is an error, not a vacant slot", () => {
  const rows: FormationSheetRow[] = [
    { row: 3, slot: "أمين مساعد", fullName: "أ", jobTitle: "", nationalId: "29001152599131", phone: "", address: "" },
    { row: 4, slot: "أمين مساعد", fullName: "ب", jobTitle: "", nationalId: "29503102599121", phone: "", address: "" },
    { row: 5, slot: "عضو هيئة مكتب", fullName: "ج", jobTitle: "", nationalId: "28505202599151", phone: "", address: "" },
    { row: 6, slot: "عضو هيئة مكتب", fullName: "د", jobTitle: "", nationalId: "27805012599111", phone: "", address: "" },
    { row: 7, slot: "أمانة الشباب", fullName: "هـ", jobTitle: "", nationalId: "", phone: "", address: "" },
    { row: 8, slot: "أمانة المرأة", fullName: "—", jobTitle: "", nationalId: "", phone: "", address: "" },
  ];
  const { vacant, checked } = checkFormationRows(rows, formationPlan(dairut, committees, roles), TODAY);
  assert.deepEqual(vacant, [8]);
  assert.deepEqual(
    checked.map((c) => [c.sheet.row, c.issues.map((i) => i.message)]),
    [[3, []], [4, []], [5, []], [6, []], [7, ["الرقم القومي مطلوب"]]],
  );
});

test("D: the members import file with only what the sheet gives; the members import reads it back", () => {
  const csv = formationTemplateCsv([
    {
      sheet: { row: 8, slot: "أمين مساعد", fullName: "منسق تجريبي", jobTitle: "=محاسب", nationalId: "٢٧٨٠٥٠١٢٥٩٩١١١", phone: "01000000011", address: "شارع ٢" },
      nationalId: "27805012599111",
      committee: "أمانة المحافظة",
      level: "ديروط",
      role: "أمين مساعد",
    },
  ]);
  const rows = parseCsvRows(csv);
  const header = readImportHeader(rows);
  assert.ok(header.ok);
  assert.equal(header.rows.length, 1, "both header rows are recognized");
  const cells = Object.fromEntries(IMPORT_COLUMNS.map((c, i) => [c.key, header.rows[0]!.cells[i]]));
  assert.deepEqual(
    Object.fromEntries(Object.entries(cells).filter(([, v]) => v)),
    {
      full_name: "منسق تجريبي",
      phone: "01000000011",
      address: "شارع ٢",
      national_id: "27805012599111",
      committee: "أمانة المحافظة",
      committee_level: "ديروط",
      committee_role: "أمين مساعد",
      job_title: "'=محاسب",
    },
    "nothing invented; a cell that starts like a formula is neutralized",
  );
});

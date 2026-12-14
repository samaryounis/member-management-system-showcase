import { test } from "node:test";
import assert from "node:assert/strict";
import { CSV_BOM, parseCsvRows, toCsv } from "../../src/lib/csv";
import { buildImportIndexes, IMPORT_COLUMNS, importColumnLabel, importRowToInput, importTemplateCsv, readImportHeader } from "../../src/lib/validation/member-import";

const SPEC_COLUMNS =
  "form_type full_name phone phone2 email origin_governorate origin_district origin_district_other origin_village address national_id id_issue_date id_expiry_date center party_unit party_code position committee committee_level committee_role join_date notes occupation_status education_level university faculty academic_year graduation_year qualification higher_degrees marital_status military_status job_title employer employer_address previous_party previous_party_name previous_party_join_date previous_party_position previous_party_end_date parliament parliament_district parliament_term syndicates awards award_body award_date fee_amount fee_paid_date fee_receipt_number att_receipt_copy att_id_copy att_council_card_copy consent_date consent_method";

const idx = buildImportIndexes({
  centers: [{ id: 1, name: "ديروط" }, { id: 2, name: "أسيوط" }],
  units: [{ id: 10, name: "النخيلة", centerId: 1 }, { id: 11, name: "بني عدي", centerId: 2 }],
  positions: [{ id: 5, name: "عضو" }],
  committees: [{ id: 6, name: "أمانة الشباب", centerLevelName: null }, { id: 7, name: "أمانة المحافظة", centerLevelName: "أمانة المركز" }],
  committeeRoles: [{ id: 3, name: "أمين أمانة" }, { id: 4, name: "عضو" }, { id: 5, name: "عضو هيئة مكتب" }],
  governorates: [{ id: 18, name: "أسيوط" }, { id: 1, name: "القاهرة" }],
  districts: [
    { id: 200, name: "أسيوط", governorateId: 18, type: "MARKAZ" },
    { id: 201, name: "أسيوط", governorateId: 18, type: "CITY" },
    { id: 202, name: "ديروط", governorateId: 18, type: "MARKAZ" },
  ],
});
const read = (row: Record<string, string>) => importRowToInput(Object.values(row), Object.keys(row).map((k) => IMPORT_COLUMNS.find((c) => c.key === k) ?? null), idx);

test("CSV rows keep their real numbers: blank rows count, a cell with line breaks is one row", () => {
  const rows = parseCsvRows(`${CSV_BOM}a,b\r\n\r\n"x\ny",1\r\n,\r\nz,2`);
  assert.deepEqual(rows.map((r) => r.row), [1, 3, 5]);
});

test("template: the columns of SPEC §12 in order, an Arabic label for each, and no importable row", () => {
  const rows = parseCsvRows(importTemplateCsv());
  assert.deepEqual(rows[0]!.cells, SPEC_COLUMNS.split(" "));
  assert.ok(IMPORT_COLUMNS.every((c) => /[؀-ۿ]/.test(importColumnLabel(c.field))), "every label is Arabic");
  assert.equal(new Set(rows[1]!.cells).size, rows[1]!.cells.length, "no two columns share an Arabic label");
  const h = readImportHeader(rows);
  assert.ok(h.ok);
  assert.equal(h.rows.length, 0);
});

test("header: Arabic names and any order are accepted; unknown, repeated or missing columns refuse the file", () => {
  const arabic = readImportHeader(parseCsvRows(toCsv([[...IMPORT_COLUMNS].reverse().map((c) => importColumnLabel(c.field)), ["x"]])));
  assert.ok(arabic.ok && arabic.columns[0]!.key === "consent_method" && arabic.rows.length === 1);
  const error = (cells: string[]) => {
    const h = readImportHeader([{ row: 1, cells }]);
    return h.ok ? "" : h.error;
  };
  const all = SPEC_COLUMNS.split(" ");
  assert.match(error([...all, "salary"]), /غير معروفة.*salary/);
  assert.match(error([...all, "phone"]), /مكررة.*phone/);
  assert.match(error(all.filter((c) => c !== "national_id" && c !== "center")), /ناقصة.*national_id.*center/);
  assert.match(error(["محمد", "010"]), /أول صف/);
});

test("row: names become ids, with or without the type word; an ambiguous name asks for it", () => {
  const ok = read({ origin_governorate: "اسيوط", origin_district: "مركز أسيوط", center: "مركز ديروط", party_unit: "النخيله", position: "عضو" });
  assert.deepEqual(ok.errors, {});
  assert.deepEqual([ok.input.originDistrictId, ok.input.centerId, ok.input.partyUnitId, ok.input.positionId], ["200", "1", "10", "5"]);
  assert.equal(read({ origin_governorate: "أسيوط", origin_district: "ديروط" }).input.originDistrictId, "202");
  assert.match(read({ origin_governorate: "أسيوط", origin_district: "أسيوط" }).errors.originDistrictId!, /أكثر من وحدة/);
  assert.match(read({ origin_governorate: "القاهرة", origin_district: "ديروط" }).errors.originDistrictId!, /غير موجود في هذه المحافظة/);
  assert.equal(read({ origin_governorate: "القاهرة", origin_district_other: "حي جديد" }).input.originDistrictId, "other");
  assert.match(read({ center: "ديروط", party_unit: "بني عدي" }).errors.partyUnitId!, /قرى هذا المركز/);
  assert.equal(read({ center: "أمانة المحافظة" }).input.centerId, "");
});

test("row: the secretariat by either name, its level (governorate or any center) and its role", () => {
  const gov = read({ center: "ديروط", committee: "امانة الشباب", committee_level: "المحافظة", committee_role: "عضو" });
  assert.deepEqual(gov.errors, {});
  assert.deepEqual([gov.input.committeeId, gov.input.committeeLevel, gov.input.committeeRoleId], ["6", "gov", "4"]);
  // another center than the member's own party center: allowed (information only)
  assert.equal(read({ center: "ديروط", committee: "أمانة الشباب", committee_level: "مركز أسيوط" }).input.committeeLevel, "2");
  assert.equal(read({ committee: "أمانة المركز" }).input.committeeId, "7");
  assert.equal(read({ committee: "أمانة المحافظة", committee_level: "أمانة المحافظة" }).input.committeeLevel, "gov");
  assert.match(read({ committee: "أمانة الشباب", committee_level: "منفلوط" }).errors.committeeLevel!, /ولا مركزًا/);
  assert.match(read({ committee: "أمانة الشباب", committee_role: "رئيس" }).errors.committeeRoleId!, /غير موجود/);
});

test("row: wrong values are errors, never a silent «no» or an empty field", () => {
  assert.equal(read({ previous_party: "نعم" }).input.hasPreviousParty, "yes");
  assert.ok(read({ previous_party: "maybe" }).errors.hasPreviousParty);
  assert.ok(read({ awards: "no", award_body: "جهة" }).errors.hasAwards);
  assert.ok(read({ occupation_status: "طيار" }).errors.occupationStatus);
  assert.equal(read({ form_type: "First_Time" }).input.formType, "FIRST_TIME");
  assert.ok(read({ join_date: "31/05/2024" }).errors.joinDate);
  assert.equal(read({ join_date: "٢٠٢٤-٠٥-٣١" }).input.joinDate, "2024-05-31");
});

test("row: numbers damaged by Excel are named; the only certain repair is the phone's zero", () => {
  assert.match(read({ national_id: "2.90012E+13" }).errors.nationalId!, /Excel/);
  assert.match(read({ party_code: "48213" }).errors.partyCode!, /Excel/);
  assert.equal(read({ phone: "1012345678" }).input.phone, "01012345678");
  assert.equal(read({ phone: "'+201012345678" }).input.phone, "+201012345678");
});

test("row: syndicates in one cell; a field of another occupation is a warning; a cell without a header is an error", () => {
  assert.deepEqual(read({ syndicates: "نقابة المهندسين:123;نادي أسيوط" }).input.syndicates, [
    { institutionName: "نقابة المهندسين", membershipNumber: "123" },
    { institutionName: "نادي أسيوط" },
  ]);
  const w = read({ occupation_status: "student", job_title: "مهندس" });
  assert.deepEqual(w.warnings.map((x) => x.field), ["jobTitle"]);
  assert.ok(importRowToInput(["x"], [], idx).errors.form);
});

test("the sample file in docs/samples has the template's columns, in English and Arabic", async () => {
  const { readFileSync } = await import("node:fs");
  const rows = parseCsvRows(readFileSync("docs/samples/import-test.csv", "utf8"));
  const template = parseCsvRows(importTemplateCsv());
  assert.deepEqual(rows[0]!.cells, template[0]!.cells);
  assert.deepEqual(rows[1]!.cells, template[1]!.cells);
  assert.ok(readImportHeader(rows).ok);
});

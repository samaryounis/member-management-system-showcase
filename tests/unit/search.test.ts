import { test } from "node:test";
import assert from "node:assert/strict";
import { CSV_BOM, CsvParseError, escapeCsvCell, parseCsv, toCsv } from "../../src/lib/csv";
import { nameWords, tokenSpellings } from "../../src/lib/arabic";
import { detectQuery } from "../../src/lib/search";
import {
  filtersToParams,
  groupQueryString,
  inGroupFilters,
  listParams,
  parseMemberFilters,
  parseMemberListQuery,
} from "../../src/lib/validation/member-filters";

// ---------------------------------------------------------------------------------------------- quick search type

test("detectQuery: national ID, phone, party code, code prefix, name — in that order", () => {
  assert.deepEqual(detectQuery("29001152599133"), { kind: "nationalId", value: "29001152599133" });
  assert.deepEqual(detectQuery("٢٩٠٠١١٥٢٥٩٩١٣٣"), { kind: "nationalId", value: "29001152599133" }, "Arabic-Indic digits");
  assert.deepEqual(detectQuery("2900115 2599133"), { kind: "nationalId", value: "29001152599133" }, "spaces inside");
  assert.deepEqual(detectQuery("01012345678"), { kind: "phone", value: "01012345678" });
  assert.deepEqual(detectQuery("+20 101 234 5678"), { kind: "phone", value: "01012345678" });
  assert.deepEqual(detectQuery("0101-234-5678"), { kind: "phone", value: "01012345678" });
  assert.deepEqual(detectQuery("0020 101 234 5678"), { kind: "phone", value: "01012345678" }, "14 digits, but a phone");
  assert.deepEqual(detectQuery("(0101) 234.5678"), { kind: "phone", value: "01012345678" });
  assert.deepEqual(detectQuery("\u202A+20 101 234 5678\u202C"), { kind: "phone", value: "01012345678" }, "copied with direction marks");
  assert.deepEqual(detectQuery("048213"), { kind: "partyCode", value: "048213" });
  assert.deepEqual(detectQuery("٠٤٨"), { kind: "partyCodePrefix", value: "048" });
  assert.deepEqual(detectQuery("04821"), { kind: "partyCodePrefix", value: "04821" });
  assert.deepEqual(detectQuery("12"), { kind: "unknownDigits" }, "too short to mean anything");
  assert.deepEqual(detectQuery("1234567"), { kind: "unknownDigits" });
  assert.deepEqual(detectQuery("  أحمد   محمد "), { kind: "name", tokens: ["احمد", "محمد"] });
  assert.deepEqual(detectQuery("أحمد أحمد"), { kind: "name", tokens: ["احمد"] }, "duplicate words once");
  assert.deepEqual(detectQuery("50%_\\"), { kind: "name", tokens: ["50"] }, "LIKE specials are stripped from name searches");
  assert.deepEqual(detectQuery("%_\\"), { kind: "empty" }, "only LIKE specials → nothing to search");
  assert.deepEqual(detectQuery("   "), { kind: "empty" });
  assert.equal(detectQuery("ا".repeat(500)).kind, "name", "long input is cut, not rejected");
});

// ---------------------------------------------------------------------------------------------- URL filters

test("parseMemberFilters: valid values kept, broken ones ignored (never throws)", () => {
  const f = parseMemberFilters({
    q: " احمد ",
    code: "٠٤٨٢١٣",
    center: "3",
    unit: "none",
    ogov: "18",
    odist: "other",
    pos: "abc",
    com: "-1",
    occ: "STUDENT",
    status: "DELETED",
    from: "2020-01-01",
    to: "2020-02-31",
    act: "ckabc1234567",
    minact: "3",
    consent: "missing",
    extra: "x",
  });
  assert.deepEqual(f, {
    q: "احمد",
    partyCode: "048213",
    centerId: 3,
    partyUnitId: "none",
    originGovernorateId: 18,
    originDistrictId: "other",
    occupationStatus: "STUDENT",
    joinFrom: new Date(Date.UTC(2020, 0, 1)),
    activityId: "ckabc1234567",
    minActivities: 3,
    consentMissing: true,
  });
  assert.deepEqual(parseMemberFilters({ odist: "5" }), {}, "a district without its governorate is dropped");
  assert.deepEqual(parseMemberFilters({ center: ["4", "5"] }), { centerId: 4 }, "repeated param: first wins");
  assert.deepEqual(parseMemberFilters({ center: "99999999999" }), {}, "out of int range");
  assert.deepEqual(parseMemberFilters({ act: "x'; drop" }), {});
});

test("parseMemberListQuery: sort, page size and page with safe defaults", () => {
  assert.deepEqual(parseMemberListQuery({}), { filters: {}, sort: "newest", pageSize: 25, page: 1 });
  const q = parseMemberListQuery({ sort: "activities", size: "100", page: "3" });
  assert.deepEqual([q.sort, q.pageSize, q.page], ["activities", 100, 3]);
  const bad = parseMemberListQuery({ sort: "DROP", size: "1000", page: "-2" }, { sort: "name" });
  assert.deepEqual([bad.sort, bad.pageSize, bad.page], ["name", 25, 1]);
});

test("filtersToParams round-trips through parseMemberFilters", () => {
  const f = parseMemberFilters({ name: "محمد علي", center: "none", ogov: "2", odist: "7", from: "2019-05-01", consent: "missing", minact: "2" });
  assert.deepEqual(parseMemberFilters(filtersToParams(f)), f);
  assert.deepEqual(filtersToParams({}), {});
});

test("browse in-group filters: only name / position / status / occupation; center and village come from the route", () => {
  const { filters, query } = inGroupFilters({ name: "على", pos: "2", status: "ACTIVE", occ: "RETIRED", center: "5", unit: "3", phone: "010" });
  assert.deepEqual(filters, { name: "على", positionId: 2, status: "ACTIVE", occupationStatus: "RETIRED" });
  assert.equal(query.sort, "relevance", "a name is typed: best match first");
  assert.equal(inGroupFilters({ status: "ACTIVE" }).query.sort, "name", "otherwise browse lists default to alphabetical");
  assert.equal(groupQueryString({}, "name"), "");
  assert.equal(groupQueryString({ name: "x" }, "relevance"), "?name=x", "default with a name");
  assert.equal(groupQueryString({ name: "x" }, "name"), "?name=x&sort=name", "alphabetical was picked: kept");
  assert.equal(groupQueryString({ status: "ACTIVE" }, "joinDate"), "?status=ACTIVE&sort=joinDate");
});

// ---------------------------------------------------------------------------------------------- CSV

test("CSV export: BOM, quoting, formula-injection protection", () => {
  assert.equal(escapeCsvCell("=1+1"), "'=1+1");
  assert.equal(escapeCsvCell("+201"), "'+201");
  assert.equal(escapeCsvCell("-5"), "'-5");
  assert.equal(escapeCsvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(escapeCsvCell('قال "مرحبا", ثم'), '"قال ""مرحبا"", ثم"');
  assert.equal(escapeCsvCell("048213"), "048213", "leading zeros stay (text)");
  assert.equal(escapeCsvCell(null), "");
  const out = toCsv([["كود", "الاسم"], ["048213", "أحمد، علي"]]);
  assert.ok(out.startsWith(CSV_BOM));
  assert.equal(out, `${CSV_BOM}كود,الاسم\r\n048213,أحمد، علي\r\n`);
});

test("CSV import parser: quotes, CRLF, BOM, semicolons, blank lines", () => {
  assert.deepEqual(parseCsv(`${CSV_BOM}center,village\r\nديروط,"قرية ""النخيل"", الكبرى"\r\n\r\nمنفلوط , بني عدي \n`), [
    ["center", "village"],
    ["ديروط", 'قرية "النخيل", الكبرى'],
    ["منفلوط", "بني عدي"],
  ]);
  assert.deepEqual(parseCsv("المركز;القرية\nأبنوب;قرية أ"), [["المركز", "القرية"], ["أبنوب", "قرية أ"]]);
  assert.deepEqual(parseCsv('a,"multi\nline"'), [["a", "multi\nline"]]);
  assert.throws(() => parseCsv('a,"open'), CsvParseError);
  assert.deepEqual(parseCsv(""), []);
});

test("default sort: relevance only while a name is searched; a picked sort always wins", () => {
  const sort = (sp: Record<string, string>, page: "newest" | "name" = "newest") => parseMemberListQuery(sp, { sort: page }).sort;
  assert.equal(sort({ q: "شعبان" }), "relevance");
  assert.equal(sort({ name: "شعبان", sort: "" }, "name"), "relevance", "the form sends the default sort as an empty value");
  assert.equal(sort({ q: "شعبان", sort: "newest" }), "newest");
  for (const q of ["048213", "048", "01012345678", "29001152599133", "%"]) assert.equal(sort({ q }), "newest", q);
  assert.equal(sort({ sort: "relevance" }), "newest", "no name: nothing to be close to");
  assert.equal(sort({ status: "ACTIVE" }, "name"), "name");
  const only = parseMemberListQuery({ q: "x", name: "y", size: "50" }, { only: ["name"] });
  assert.deepEqual([only.filters, listParams(only, "newest")], [{ name: "y" }, { size: "50" }]);
});

test("nameWords keeps order and repeats and joins compound names; tokenSpellings", () => {
  assert.deepEqual(nameWords("محمد محمد أحمد"), ["محمد", "محمد", "احمد"]);
  assert.deepEqual(nameWords("أحمد عبد الله أبو زيد"), ["احمد", "عبدالله", "ابوزيد"]);
  assert.deepEqual(nameWords("عبد"), ["عبد"]);
  assert.deepEqual(tokenSpellings("عبدالله"), ["عبدالله", "عبد الله"]);
  assert.deepEqual([tokenSpellings("عبده"), tokenSpellings("احمد")], [["عبده"], ["احمد"]]);
});

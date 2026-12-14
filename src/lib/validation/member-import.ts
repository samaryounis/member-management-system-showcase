/**
 * Members CSV import (SPEC §12): columns, header, and one row → the input of the member FORM. The rules themselves are in
 * parseMemberForm, so a row is accepted exactly when the form would accept it. Pure: unit-tested, also used by the page.
 */
import { normalizeArabic, toLatinDigits } from "../arabic";
import { toCsv, type CsvRow } from "../csv";
import {
  CONSENT_METHOD_LABELS, EDUCATION_LABELS, FORM_TYPE_LABELS, MARITAL_LABELS, MEMBER_FIELD_LABELS, MILITARY_LABELS, NO_CENTER_LABEL,
  OCCUPATION_FIELDS, OCCUPATION_LABELS, originDistrictLabel, POLITICAL_FLAGS, type OccupationStatus, type OriginDistrictType,
} from "../member-labels";
import { SECRETARIAT_GOVERNORATE, SECRETARIAT_GOVERNORATE_LABEL } from "../secretariat";
import { ORIGIN_DISTRICT_OTHER, type MemberFieldErrors, type MemberFormField, type MemberFormInput } from "./member";

export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 10_000;

type ImportField = MemberFormField | "syndicates";
interface ImportColumn {
  key: string;
  field: ImportField;
  kind?: "date" | "yesNo" | "check";
  /** accepted values: normalized text → code */
  values?: Readonly<Record<string, string>>;
  /** always filled */
  required?: boolean;
  /** may be empty, but the column must be in the file: a misspelled header would change the meaning of every row */
  inFile?: boolean;
  hint?: string;
}

/** Codes (any case) and Arabic labels, plus other usual spellings. */
function accepted(labels: Readonly<Record<string, string>>, extra: Readonly<Record<string, string>> = {}): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [code, label] of Object.entries(labels)) out[normalizeArabic(code)] = out[normalizeArabic(label)] = code;
  for (const [text, code] of Object.entries(extra)) out[normalizeArabic(text)] = code;
  return out;
}
const list = (labels: Readonly<Record<string, string>>) => Object.values(labels).join(" / ");
const DATE = "YYYY-MM-DD";

export const IMPORT_COLUMNS: readonly ImportColumn[] = [
  { key: "form_type", field: "formType", required: true, values: accepted(FORM_TYPE_LABELS), hint: list(FORM_TYPE_LABELS) },
  { key: "full_name", field: "fullName", required: true, hint: "ثلاثي على الأقل" },
  { key: "phone", field: "phone", required: true, hint: "موبايل مصري" },
  { key: "phone2", field: "phone2" },
  { key: "email", field: "email" },
  { key: "origin_governorate", field: "originGovernorateId", required: true, hint: "اسم المحافظة" },
  { key: "origin_district", field: "originDistrictId", inFile: true, hint: "اسم المركز / القسم من القائمة، مع كلمة «مركز» أو «قسم» أو بدونها" },
  { key: "origin_district_other", field: "originDistrictOther", hint: "فقط إذا لم يكن المركز / القسم في القائمة" },
  { key: "origin_village", field: "originVillage" },
  { key: "address", field: "address" },
  { key: "national_id", field: "nationalId", required: true, hint: "١٤ رقمًا" },
  { key: "id_issue_date", field: "idIssueDate", kind: "date" },
  { key: "id_expiry_date", field: "idExpiryDate", kind: "date" },
  { key: "center", field: "centerId", inFile: true, hint: `فارغ = ${NO_CENTER_LABEL}` },
  { key: "party_unit", field: "partyUnitId", hint: "قرية داخل المركز الحزبي في نفس الصف" },
  { key: "party_code", field: "partyCode", hint: "٦ أرقام" },
  { key: "position", field: "positionId", required: true, hint: "من قائمة المناصب" },
  { key: "committee", field: "committeeId", hint: "من قائمة الأمانات النوعية" },
  { key: "committee_level", field: "committeeLevel", hint: `مع الأمانة: «${SECRETARIAT_GOVERNORATE_LABEL}» أو اسم أي مركز` },
  { key: "committee_role", field: "committeeRoleId", hint: "مع الأمانة: من قائمة الأدوار في الأمانات" },
  { key: "join_date", field: "joinDate", required: true, kind: "date" },
  { key: "notes", field: "notes" },
  {
    key: "occupation_status", field: "occupationStatus", required: true, hint: list(OCCUPATION_LABELS),
    values: accepted(OCCUPATION_LABELS, { تعمل: "EMPLOYED", طالبة: "STUDENT", خريجة: "GRADUATE", "لا تعمل": "NOT_WORKING", "بالمعاش": "RETIRED" }),
  },
  { key: "education_level", field: "educationLevel", values: accepted(EDUCATION_LABELS), hint: list(EDUCATION_LABELS) },
  { key: "university", field: "university" },
  { key: "faculty", field: "faculty" },
  { key: "academic_year", field: "academicYear", hint: "١ إلى ٧ (مطلوب للطالب)" },
  { key: "graduation_year", field: "graduationYear" },
  { key: "qualification", field: "qualification" },
  { key: "higher_degrees", field: "higherDegrees" },
  {
    key: "marital_status", field: "maritalStatus", hint: list(MARITAL_LABELS),
    values: accepted(MARITAL_LABELS, { عزباء: "SINGLE", آنسة: "SINGLE", متزوجة: "MARRIED", مطلقة: "DIVORCED", أرملة: "WIDOWED" }),
  },
  { key: "military_status", field: "militaryStatus", values: accepted(MILITARY_LABELS), hint: `للذكور فقط: ${list(MILITARY_LABELS)}` },
  { key: "job_title", field: "jobTitle", hint: "مطلوب لمن يعمل أو على المعاش" },
  { key: "employer", field: "employer" },
  { key: "employer_address", field: "employerAddress" },
  { key: "previous_party", field: "hasPreviousParty", kind: "yesNo" },
  { key: "previous_party_name", field: "prevPartyName" },
  { key: "previous_party_join_date", field: "prevPartyJoinDate", kind: "date" },
  { key: "previous_party_position", field: "prevPartyPosition" },
  { key: "previous_party_end_date", field: "prevPartyEndDate", kind: "date" },
  { key: "parliament", field: "wasParliamentMember", kind: "yesNo" },
  { key: "parliament_district", field: "parliamentDistrict" },
  { key: "parliament_term", field: "parliamentTerm" },
  { key: "syndicates", field: "syndicates", hint: "الجهة:رقم العضوية;الجهة:رقم العضوية (الرقم اختياري)" },
  { key: "awards", field: "hasAwards", kind: "yesNo" },
  { key: "award_body", field: "awardBody" },
  { key: "award_date", field: "awardDate", kind: "date" },
  { key: "fee_amount", field: "feeAmount" },
  { key: "fee_paid_date", field: "feePaidDate", kind: "date" },
  { key: "fee_receipt_number", field: "feeReceiptNumber" },
  { key: "att_receipt_copy", field: "attReceiptCopy", kind: "check" },
  { key: "att_id_copy", field: "attIdCopy", kind: "check" },
  { key: "att_council_card_copy", field: "attCouncilCardCopy", kind: "check" },
  { key: "consent_date", field: "consentDate", kind: "date", hint: "التاريخ والطريقة معًا، أو كلاهما فارغ" },
  { key: "consent_method", field: "consentMethod", values: accepted(CONSENT_METHOD_LABELS, { "استمارة ورقية": "PAPER_FORM", ورقي: "PAPER_FORM" }), hint: "paper_form / other" },
];

export const importColumnLabel = (field: string): string => MEMBER_FIELD_LABELS[field] ?? field;
export function importColumnHint(c: ImportColumn): string {
  return c.kind === "date" ? [DATE, c.hint].filter(Boolean).join(" — ") : c.kind ? "yes / no (نعم / لا)" : (c.hint ?? "");
}

/** Two header rows (English, Arabic) and no example row: an example could be imported by mistake. */
export function importTemplateCsv(): string {
  return toCsv([IMPORT_COLUMNS.map((c) => c.key), IMPORT_COLUMNS.map((c) => importColumnLabel(c.field))]);
}

// ------------------------------------------------------------------------------------------------ header

const HEADER_INDEX: ReadonlyMap<string, ImportColumn> = new Map(
  IMPORT_COLUMNS.flatMap((c) => [
    [c.key, c] as const,
    [normalizeArabic(importColumnLabel(c.field)), c] as const,
  ]),
);
const headerColumn = (cell: string) => HEADER_INDEX.get(normalizeArabic(cell)) ?? HEADER_INDEX.get(normalizeArabic(cell).replace(/[ -]/g, "_"));

export type HeaderResult = { ok: true; columns: (ImportColumn | null)[]; rows: CsvRow[] } | { ok: false; error: string };

/**
 * Find the columns by name (English or Arabic, any order) and drop the header rows. Unknown, repeated and missing columns
 * refuse the whole file: guessing would silently lose a column of data.
 */
export function readImportHeader(rows: CsvRow[]): HeaderResult {
  const [first, ...rest] = rows;
  if (!first) return { ok: false, error: "الملف فارغ" };
  const columns = first.cells.map((c) => (c ? (headerColumn(c) ?? null) : null));
  if (!columns.some(Boolean)) return { ok: false, error: "أول صف يجب أن يكون أسماء الأعمدة كما في النموذج" };
  const quote = (names: string[]) => names.map((n) => `«${n.slice(0, 40)}»`).join("، ");
  const unknown = first.cells.filter((c, i) => c && !columns[i]);
  if (unknown.length) return { ok: false, error: `أعمدة غير معروفة: ${quote(unknown)}. استخدم أسماء الأعمدة من النموذج.` };
  const repeated = columns.filter((c, i) => c && columns.indexOf(c) !== i);
  if (repeated.length) return { ok: false, error: `أعمدة مكررة: ${quote(repeated.map((c) => c!.key))}` };
  const missing = IMPORT_COLUMNS.filter((c) => (c.required || c.inFile) && !columns.includes(c));
  if (missing.length) return { ok: false, error: `أعمدة ناقصة في الملف: ${quote(missing.map((c) => c.key))}` };
  const second = rest[0]?.cells.filter(Boolean);
  const isSecondHeader = !!second && second.length > 1 && second.every((c) => headerColumn(c));
  return { ok: true, columns, rows: isSecondHeader ? rest.slice(1) : rest };
}

// ------------------------------------------------------------------------------------------------ names → ids

interface Named {
  id: number;
  name: string;
}
/** Find a list entry by name: exactly as written first, then with the Arabic matching rules. */
export class NameIndex {
  private readonly byText = new Map<string, Set<number>>();
  constructor(entries: readonly Named[]) {
    for (const e of entries) {
      this.add(`=${e.name}`, e.id);
      this.add(normalizeArabic(e.name), e.id);
    }
  }
  private add(key: string, id: number) {
    const ids = this.byText.get(key);
    if (ids) ids.add(id);
    else this.byText.set(key, new Set([id]));
  }
  find(text: string): number | "ambiguous" | null {
    const ids = this.byText.get(`=${text}`) ?? this.byText.get(normalizeArabic(text));
    return !ids ? null : ids.size > 1 ? "ambiguous" : [...ids][0]!;
  }
}

export interface ImportLists {
  centers: readonly Named[];
  units: readonly (Named & { centerId: number })[];
  positions: readonly Named[];
  committees: readonly (Named & { centerLevelName: string | null })[];
  committeeRoles: readonly Named[];
  governorates: readonly Named[];
  districts: readonly (Named & { governorateId: number; type: OriginDistrictType })[];
}

function grouped<T extends Named>(rows: readonly T[], key: (r: T) => number, names: (r: T) => string[]): Map<number, NameIndex> {
  const groups = new Map<number, Named[]>();
  for (const r of rows) groups.set(key(r), [...(groups.get(key(r)) ?? []), ...names(r).map((name) => ({ id: r.id, name }))]);
  return new Map([...groups].map(([k, v]) => [k, new NameIndex(v)]));
}

export function buildImportIndexes(l: ImportLists) {
  return {
    centers: new NameIndex(l.centers),
    units: grouped(l.units, (u) => u.centerId, (u) => [u.name]),
    positions: new NameIndex(l.positions),
    // A secretariat is found by either of its names («أمانة المحافظة» or «أمانة المركز»).
    committees: new NameIndex(l.committees.flatMap((c) => [c, ...(c.centerLevelName ? [{ id: c.id, name: c.centerLevelName }] : [])])),
    committeeRoles: new NameIndex(l.committeeRoles),
    governorates: new NameIndex(l.governorates),
    // «مركز أسيوط» is exact; «أسيوط» alone works when only one unit of the governorate has that name.
    districtsFull: grouped(l.districts, (d) => d.governorateId, (d) => [originDistrictLabel(d)]),
    districts: grouped(l.districts, (d) => d.governorateId, (d) => [d.name]),
  };
}
export type ImportIndexes = ReturnType<typeof buildImportIndexes>;

// ------------------------------------------------------------------------------------------------ one row

const YES = new Set(["yes", "y", "true", "1", "نعم"]);
const NO = new Set(["no", "n", "false", "0", "لا"]);
const NO_CENTER = normalizeArabic(NO_CENTER_LABEL);
const GOVERNORATE_LEVEL = new Set([SECRETARIAT_GOVERNORATE_LABEL, NO_CENTER_LABEL, "محافظة", "gov", "governorate"].map(normalizeArabic));
const OTHER = normalizeArabic("أخرى");

/** Excel writes long numbers like 2.9001E+13: the real digits are lost, so the cell can't be repaired. */
const SCIENTIFIC = /^\d([.,]\d+)?e\+?\d+$/i;
const EXCEL_NUMBER = "Excel غيّر الرقم (مثل 2.9E+13). اجعل العمود «نص» قبل الكتابة ثم أعد كتابة الرقم";

export interface ImportRowInput {
  input: MemberFormInput;
  /** problems found here (they replace the form's message for the same field) */
  errors: MemberFieldErrors;
  /** fields whose form error would only repeat another problem */
  silent: Set<string>;
  warnings: { field: ImportField; message: string }[];
}

/** The cells of one row as the text the member form would send. */
export function importRowToInput(cells: readonly string[], columns: readonly (ImportColumn | null)[], idx: ImportIndexes): ImportRowInput {
  const input: MemberFormInput = {};
  const errors: MemberFieldErrors = {};
  const silent = new Set<string>();
  const warnings: ImportRowInput["warnings"] = [];
  const raw = new Map<ImportField, string>();

  cells.forEach((cell, i) => {
    // toCsv puts ' before a cell that could be a formula: take it off again
    const text = cell.replace(/^'(?=[=+\-@])/, "").trim();
    const c = columns[i];
    if (c) raw.set(c.field, text);
    else if (text) errors.form ??= "بيانات في عمود بدون عنوان. راجع الفواصل: النص الذي به فاصلة يوضع بين علامتي تنصيص";
  });

  for (const c of IMPORT_COLUMNS) {
    const text = raw.get(c.field) ?? "";
    if (!text) continue;
    if (c.field === "syndicates") {
      input.syndicates = text.split(/[;؛]/).map((part) => {
        const at = part.lastIndexOf(":");
        return at < 0 ? { institutionName: part } : { institutionName: part.slice(0, at), membershipNumber: part.slice(at + 1) };
      });
    } else if (c.values) {
      const code = c.values[normalizeArabic(text)];
      if (code) input[c.field] = code;
      else errors[c.field] = `قيمة غير معروفة «${text.slice(0, 40)}». المسموح: ${c.hint}`;
    } else if (c.kind === "date") {
      const date = toLatinDigits(text).replace(/\//g, "-");
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) input[c.field] = date;
      else errors[c.field] = `تاريخ غير صحيح. اكتبه هكذا: ${DATE} (مثال: 2024-05-31)`;
    } else if (c.kind) {
      const n = normalizeArabic(text);
      if (YES.has(n)) input[c.field] = c.kind === "check" ? "on" : "yes";
      else if (!NO.has(n)) errors[c.field] = "اكتب yes أو no (نعم / لا)";
    } else input[c.field] = text;
  }

  // Numbers changed by Excel
  for (const f of ["nationalId", "phone", "phone2", "partyCode"] as const) if (SCIENTIFIC.test(toLatinDigits(input[f] ?? ""))) errors[f] = EXCEL_NUMBER;
  for (const f of ["phone", "phone2"] as const) {
    // 1012345678 → 01012345678: the only number it can be
    const digits = toLatinDigits(input[f] ?? "").replace(/[\s-]/g, "");
    if (/^1[0125]\d{8}$/.test(digits)) input[f] = `0${digits}`;
  }
  if (/^\d{1,5}$/.test(toLatinDigits(input.partyCode ?? ""))) errors.partyCode = "كود الحزب ٦ أرقام. إذا كان يبدأ بصفر فإن Excel حذفه: اجعل العمود «نص»";

  // Names → ids
  const find = (field: "originGovernorateId" | "positionId" | "committeeId" | "committeeRoleId", index: NameIndex, list: string): number | null => {
    const text = raw.get(field);
    if (!text) return null;
    const id = index.find(text);
    input[field] = typeof id === "number" ? String(id) : "";
    if (typeof id !== "number") errors[field] = `«${text.slice(0, 60)}» ${id ? "يطابق أكثر من اسم" : "غير موجود"} في قائمة ${list}`;
    return typeof id === "number" ? id : null;
  };
  find("positionId", idx.positions, "المناصب");
  find("committeeId", idx.committees, "الأمانات النوعية");
  find("committeeRoleId", idx.committeeRoles, "الأدوار في الأمانات");
  // Secretariat level: «المحافظة» (or «أمانة المحافظة»), or any center by name. Without a secretariat the form refuses it.
  const level = raw.get("committeeLevel") ?? "";
  if (level) {
    const n = normalizeArabic(level);
    if (GOVERNORATE_LEVEL.has(n)) input.committeeLevel = SECRETARIAT_GOVERNORATE;
    else {
      const id = idx.centers.find(level) ?? idx.centers.find(level.replace(/^\s*مركز\s+/, ""));
      if (typeof id === "number") input.committeeLevel = String(id);
      else errors.committeeLevel = `«${level.slice(0, 60)}» ليس «${SECRETARIAT_GOVERNORATE_LABEL}» ولا مركزًا من قائمة المراكز`;
    }
  }
  const governorate = find("originGovernorateId", idx.governorates, "المحافظات");

  const district = raw.get("originDistrictId") ?? "";
  const districtOther = raw.get("originDistrictOther") ?? "";
  input.originDistrictId = "";
  if (!district || normalizeArabic(district) === OTHER) {
    if (districtOther || district) input.originDistrictId = ORIGIN_DISTRICT_OTHER;
  } else if (districtOther) {
    errors.originDistrictOther = "اكتب origin_district أو origin_district_other، وليس الاثنين";
    silent.add("originDistrictId");
  } else if (governorate === null) silent.add("originDistrictId");
  else {
    const full = idx.districtsFull.get(governorate)?.find(district) ?? null;
    const id = full ?? idx.districts.get(governorate)?.find(district) ?? null;
    if (typeof id === "number") input.originDistrictId = String(id);
    else if (id === "ambiguous") errors.originDistrictId = `«${district.slice(0, 60)}» اسم لأكثر من وحدة. اكتب النوع قبله، مثل «مركز ${district.slice(0, 40)}»`;
    else errors.originDistrictId = `«${district.slice(0, 60)}» غير موجود في هذه المحافظة. إذا لم يكن في القائمة اكتبه في origin_district_other`;
  }

  const center = raw.get("centerId") ?? "";
  const unit = raw.get("partyUnitId") ?? "";
  input.centerId = "";
  input.partyUnitId = "";
  if (center && normalizeArabic(center) !== NO_CENTER) {
    const id = idx.centers.find(center) ?? idx.centers.find(center.replace(/^\s*مركز\s+/, ""));
    if (typeof id === "number") input.centerId = String(id);
    else errors.centerId = `المركز «${center.slice(0, 60)}» غير موجود في قائمة المراكز`;
  }
  if (unit && !errors.centerId) {
    const id = input.centerId ? idx.units.get(Number(input.centerId))?.find(unit) : null;
    if (typeof id === "number") input.partyUnitId = String(id);
    else errors.partyUnitId = input.centerId ? `«${unit.slice(0, 60)}» غير موجودة في قرى هذا المركز` : "الوحدة الحزبية تحتاج إلى مركز حزبي";
  }

  // The form hides these fields; a file can fill them anyway, so nothing may disappear silently.
  for (const [flag, fields] of Object.entries(POLITICAL_FLAGS) as [keyof typeof POLITICAL_FLAGS, readonly MemberFormField[]][]) {
    if (input[flag] !== "yes" && !errors[flag] && fields.some((f) => raw.get(f))) errors[flag] = "توجد تفاصيل لهذا السؤال والإجابة ليست yes";
  }
  const status = input.occupationStatus as OccupationStatus | undefined;
  if (status) {
    for (const f of new Set(Object.values(OCCUPATION_FIELDS).flat()) as Set<MemberFormField>) {
      if (!raw.get(f) || OCCUPATION_FIELDS[status].includes(f)) continue;
      warnings.push({ field: f, message: `لن يُحفظ: لا ينطبق على الحالة المهنية «${OCCUPATION_LABELS[status]}»` });
      delete errors[f];
    }
  }
  return { input, errors, silent, warnings };
}

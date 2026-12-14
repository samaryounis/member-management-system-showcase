/**
 * Formation sheet import (SPEC §12A): reading the party's sheet. Pure: unit-tested. Matching the rows with members, the
 * preview and the save are in src/server/import/formation-import.ts.
 *
 * The sheet: title rows (one of them names the level), then the header row with the six column names, then one row per slot.
 * The slots are exactly the formation's (formationPlan): what the formation page writes («أمين المركز»، «أمين مساعد»، «عضو
 * هيئة مكتب»، «أمين التنظيم»، «أمين أمانة الشباب») or, for the أمين of a secretariat, the secretariat's name («أمانة الشباب»),
 * with the owner's variants (formationSlotKey). Anything else is an error, never guessed.
 */
import { normalizeArabic } from "./arabic";
import { GOVERNORATE_NAME } from "./constants";
import { toCsv, type CsvRow } from "./csv";
import { formatNumber } from "./format";
import type { FormationLevel, FormationPlan, FormationSlot } from "./formation";
import { NATIONAL_ID_ERROR_MESSAGES, parseNationalId } from "./national-id";
import { IMPORT_COLUMNS, importColumnLabel } from "./validation/member-import";

/** A formation is a few dozen rows; this keeps one save small. */
export const FORMATION_IMPORT_MAX_ROWS = 500;

export const FORMATION_SHEET_COLUMNS = [
  { key: "slot", label: "الموقع التنظيمي" },
  { key: "fullName", label: "الاسم" },
  { key: "jobTitle", label: "الوظيفة" },
  { key: "nationalId", label: "الرقم القومي" },
  { key: "phone", label: "التلفون" },
  { key: "address", label: "العنوان" },
] as const;
type ColumnKey = (typeof FORMATION_SHEET_COLUMNS)[number]["key"];
const LABEL: Readonly<Record<ColumnKey, string>> = Object.fromEntries(FORMATION_SHEET_COLUMNS.map((c) => [c.key, c.label])) as Record<ColumnKey, string>;

/** One sheet row after the header, cells trimmed. */
export type FormationSheetRow = { row: number } & Record<ColumnKey, string>;

const quote = (s: string) => `«${s.trim().slice(0, 60)}»`;
const quoteAll = (list: readonly string[]) => list.map(quote).join("، ");
const rowList = (rows: number[]) => `${rows.slice(0, 5).map(formatNumber).join("، ")}${rows.length > 5 ? "…" : ""}`;

// ------------------------------------------------------------------------------------------------ level (title)

const TITLE = normalizeArabic("تشكيل أمانة");
const CENTER_WORD = normalizeArabic("مركز");
const GOVERNORATE_TITLES = [normalizeArabic("المحافظة"), normalizeArabic(`محافظة ${GOVERNORATE_NAME}`)];

/** `text` starts with `prefix` as whole words. */
function startsWithWords(text: string, prefix: string): boolean {
  return text.startsWith(prefix) && (text.length === prefix.length || !/[\p{L}\p{N}]/u.test(text[prefix.length]!));
}

export type TitleLevel = FormationLevel | { kind: "unknown"; text: string } | { kind: "ambiguous"; text: string };

/**
 * The level a title cell names: «تشكيل أمانة مركز ديروط» (or «تشكيل أمانة ديروط») → that center; «تشكيل أمانة المحافظة» or
 * «تشكيل أمانة محافظة أسيوط» → the governorate. «تشكيل أمانة أسيوط» could be either (a center has the governorate's name):
 * ambiguous. null when the cell is not a formation title.
 */
export function formationTitleLevel(cell: string, centers: readonly { id: number; name: string }[]): TitleLevel | null {
  const text = normalizeArabic(cell);
  const at = text.indexOf(TITLE);
  if (at === -1 || (at > 0 && /[\p{L}\p{N}]/u.test(text[at - 1]!))) return null;
  const rest = text.slice(at + TITLE.length).trim();
  if (GOVERNORATE_TITLES.some((g) => startsWithWords(rest, g))) return { kind: "governorate" };
  const explicit = startsWithWords(rest, CENTER_WORD);
  const name = explicit ? rest.slice(CENTER_WORD.length).trim() : rest;
  const match = centers
    .map((c) => ({ c, n: normalizeArabic(c.name) }))
    .filter((x) => x.n && startsWithWords(name, x.n))
    .sort((a, b) => b.n.length - a.n.length)[0];
  if (!match) return { kind: "unknown", text: cell };
  if (!explicit && match.n === normalizeArabic(GOVERNORATE_NAME)) return { kind: "ambiguous", text: cell };
  return { kind: "center", centerId: match.c.id, centerName: match.c.name };
}

// ------------------------------------------------------------------------------------------------ the sheet

export type FormationSheet = { ok: true; level: FormationLevel; rows: FormationSheetRow[] } | { ok: false; error: string };

const COLUMN_BY_NAME: ReadonlyMap<string, ColumnKey> = new Map(FORMATION_SHEET_COLUMNS.map((c) => [normalizeArabic(c.label), c.key]));
const ALL_COLUMNS = quoteAll(FORMATION_SHEET_COLUMNS.map((c) => c.label));

/**
 * Find the header row (the first row with at least three of the six names), check it (unknown, repeated or missing columns
 * refuse the file, as §12), read the level from the title rows above it, and return the rows below it. A row that repeats the
 * header is skipped; a value in a column without a name refuses the file (it would be lost silently).
 */
export function readFormationSheet(rows: readonly CsvRow[], centers: readonly { id: number; name: string }[]): FormationSheet {
  const headerAt = rows.findIndex((r) => r.cells.filter((c) => COLUMN_BY_NAME.has(normalizeArabic(c))).length >= 3);
  if (headerAt === -1) return { ok: false, error: `لم يُعثر على صف أسماء الأعمدة: ${ALL_COLUMNS}.` };
  const header = rows[headerAt]!;
  const keys = header.cells.map((c) => (c ? (COLUMN_BY_NAME.get(normalizeArabic(c)) ?? null) : null));
  const unknown = header.cells.filter((c, i) => c && !keys[i]);
  if (unknown.length) return { ok: false, error: `أعمدة غير معروفة في صف الأعمدة: ${quoteAll(unknown)}. الأعمدة المقبولة: ${ALL_COLUMNS}.` };
  const repeated = [...new Set(keys.filter((k, i) => k && keys.indexOf(k) !== i))];
  if (repeated.length) return { ok: false, error: `أعمدة مكررة: ${quoteAll(repeated.map((k) => LABEL[k!]))}` };
  const missing = FORMATION_SHEET_COLUMNS.filter((c) => !keys.includes(c.key));
  if (missing.length) return { ok: false, error: `أعمدة ناقصة: ${quoteAll(missing.map((c) => c.label))}` };

  const found = rows
    .slice(0, headerAt)
    .flatMap((r) => r.cells.map((c) => formationTitleLevel(c, centers)))
    .filter((l): l is TitleLevel => l !== null);
  const bad = found.find((l) => l.kind === "unknown" || l.kind === "ambiguous");
  if (bad?.kind === "unknown") return { ok: false, error: `العنوان ${quote(bad.text)} لا يذكر مركزًا موجودًا في القوائم ولا «المحافظة».` };
  if (bad?.kind === "ambiguous") {
    return { ok: false, error: `العنوان ${quote(bad.text)} يحتمل المركز والمحافظة: اكتب «تشكيل أمانة مركز ${GOVERNORATE_NAME}» أو «تشكيل أمانة المحافظة».` };
  }
  const levels = found as FormationLevel[];
  const levelKey = (l: FormationLevel) => (l.kind === "center" ? `c${l.centerId}` : "gov");
  if (!levels.length) {
    return { ok: false, error: "لم يُعثر فوق صف الأعمدة على عنوان يحدد المستوى، مثل «تشكيل أمانة مركز ديروط» أو «تشكيل أمانة المحافظة»." };
  }
  if (new Set(levels.map(levelKey)).size > 1) return { ok: false, error: "عناوين الملف تذكر أكثر من مستوى. ملف واحد لكل مركز أو للمحافظة." };

  const headerText = keys.map((k) => k ?? "").join("|");
  const out: FormationSheetRow[] = [];
  for (const r of rows.slice(headerAt + 1)) {
    if (r.cells.map((c) => (c ? (COLUMN_BY_NAME.get(normalizeArabic(c)) ?? "?") : "")).join("|") === headerText) continue;
    const stray = r.cells.findIndex((c, i) => c && !keys[i]);
    if (stray !== -1) return { ok: false, error: `الصف ${formatNumber(r.row)}: قيمة في عمود بلا اسم (${quote(r.cells[stray]!)}). احذفها أو احذف العمود.` };
    const get = (k: ColumnKey) => r.cells[keys.indexOf(k)] ?? "";
    out.push({ row: r.row, slot: get("slot"), fullName: get("fullName"), jobTitle: get("jobTitle"), nationalId: get("nationalId"), phone: get("phone"), address: get("address") });
  }
  return { ok: true, level: levels[0]!, rows: out };
}

// ------------------------------------------------------------------------------------------------ rows

/** The owner's accepted variants (2026-12-12), as whole words after Arabic normalization: feminine forms and «هيئة المكتب». */
const WORD_VARIANTS: ReadonlyMap<string, string> = new Map(
  [
    ["أمينة", "أمين"],
    ["مساعدة", "مساعد"],
    ["عضوة", "عضو"],
  ].map(([from, to]) => [normalizeArabic(from!), normalizeArabic(to!)]),
);
const OFFICE_WITH_AL = normalizeArabic("هيئة المكتب");
const OFFICE = normalizeArabic("هيئة مكتب");

/**
 * A slot text as compared: Arabic-normalized, «أمينة» → «أمين», «مساعدة» → «مساعد», «عضوة» → «عضو» (whole words) and «هيئة
 * المكتب» → «هيئة مكتب». So «أمينة المركز»، «أمينة مساعدة»، «عضوة هيئة المكتب» are the same slots as the masculine forms. Nothing else.
 */
export function formationSlotKey(text: string): string {
  const words = normalizeArabic(text)
    .split(" ")
    .map((w) => WORD_VARIANTS.get(w) ?? w)
    .join(" ");
  return ` ${words} `.replace(` ${OFFICE_WITH_AL} `, ` ${OFFICE} `).trim();
}

/**
 * Every way the sheet may write a slot → the slot: the label the formation page shows and, for the أمين of a secretariat,
 * the secretariat's name at this level. Keyed by formationSlotKey. A text that could mean two slots is left out.
 */
export function formationSlotIndex(plan: FormationPlan): Map<string, FormationSlot> {
  const out = new Map<string, FormationSlot | null>();
  const add = (text: string, slot: FormationSlot) => {
    const k = formationSlotKey(text);
    const had = out.get(k);
    out.set(k, had === undefined || had?.key === slot.key ? slot : null);
  };
  for (const s of plan.secretariats) {
    for (const slot of s.slots) add(slot.label, slot);
    const head = s.slots.find((x) => x.single);
    if (head) add(s.name, head);
  }
  return new Map([...out].filter((e): e is [string, FormationSlot] => e[1] !== null));
}

/** A name cell that means nobody holds the slot. */
const NOBODY: ReadonlySet<string> = new Set(["لم يحدد", "لا يوجد", "شاغر", "-", "—"].map(normalizeArabic));

export interface FormationIssue {
  row: number;
  /** Arabic column name; "" = the whole row */
  column: string;
  message: string;
}
export interface FormationRowCheck {
  sheet: FormationSheetRow;
  slot: FormationSlot | null;
  /** the 14 digits, when valid */
  nationalId: string | null;
  issues: FormationIssue[];
}

/**
 * What the file alone says about each row. A row without a national ID and without a name (or «لم يُحدد») is a vacant slot:
 * nothing to save, not checked. Errors: unknown slot, national ID missing or invalid, the same person in several rows, a
 * one-person slot in several rows (SPEC §12A; every copy, a person decides which one is right).
 */
export function checkFormationRows(
  rows: readonly FormationSheetRow[],
  plan: FormationPlan,
  today?: Date,
): { vacant: number[]; checked: FormationRowCheck[] } {
  const index = formationSlotIndex(plan);
  const general = plan.secretariats.find((s) => s.slots.length > 1)?.slots.map((s) => s.label) ?? [];
  const accepted = `المقبول: ${quoteAll(general)}، أو أمين أي أمانة أخرى باسمها، مثل «أمانة الشباب» أو «أمين أمانة الشباب»`;
  const vacant: number[] = [];
  const checked: FormationRowCheck[] = [];
  for (const sheet of rows) {
    const nobody = !sheet.fullName || NOBODY.has(normalizeArabic(sheet.fullName));
    if (!sheet.nationalId && nobody) {
      vacant.push(sheet.row);
      continue;
    }
    const issues: FormationIssue[] = [];
    const add = (column: ColumnKey, message: string) => issues.push({ row: sheet.row, column: LABEL[column], message });
    const slot = sheet.slot ? (index.get(formationSlotKey(sheet.slot)) ?? null) : null;
    if (!sheet.slot) add("slot", "الموقع التنظيمي فارغ");
    else if (!slot) add("slot", `موقع غير معروف ${quote(sheet.slot)}. ${accepted}.`);
    let nationalId: string | null = null;
    if (!sheet.nationalId) add("nationalId", "الرقم القومي مطلوب");
    else {
      const parsed = parseNationalId(sheet.nationalId, today);
      if (parsed.ok) nationalId = parsed.id.value;
      else add("nationalId", NATIONAL_ID_ERROR_MESSAGES[parsed.error]);
    }
    checked.push({ sheet, slot, nationalId, issues });
  }

  const group = (key: (c: FormationRowCheck) => string | null) => {
    const by = new Map<string, number[]>();
    for (const c of checked) {
      const k = key(c);
      if (k) by.set(k, [...(by.get(k) ?? []), c.sheet.row]);
    }
    return by;
  };
  const people = group((c) => c.nationalId);
  const singles = group((c) => (c.slot?.single ? c.slot.key : null));
  for (const c of checked) {
    const samePerson = c.nationalId ? people.get(c.nationalId)! : [];
    if (samePerson.length > 1) c.issues.push({ row: c.sheet.row, column: LABEL.nationalId, message: `نفس الشخص في أكثر من صف (الصفوف ${rowList(samePerson)}): لكل عضو أمانة واحدة` });
    const sameSlot = c.slot?.single ? singles.get(c.slot.key)! : [];
    if (sameSlot.length > 1) {
      c.issues.push({ row: c.sheet.row, column: LABEL.slot, message: `موقع لفرد واحد مكرر في الملف (الصفوف ${rowList(sameSlot)}): اترك صفًا واحدًا له` });
    }
  }
  return { vacant, checked };
}

// ------------------------------------------------------------------------------------------------ D: the rest

export interface FormationTemplateRow {
  sheet: FormationSheetRow;
  nationalId: string;
  /** the secretariat's list name, the level («المحافظة» or a center name) and the role, as the members import reads them */
  committee: string;
  level: string;
  role: string;
}

/**
 * The «غير مسجل» rows as the standard members import file (SPEC §12, §12A D): both header rows, and only what the sheet
 * gives filled in; the required columns stay empty for the office. No value is invented.
 */
export function formationTemplateCsv(items: readonly FormationTemplateRow[]): string {
  const value = (it: FormationTemplateRow, key: string): string => {
    switch (key) {
      case "full_name":
        return it.sheet.fullName;
      case "national_id":
        return it.nationalId;
      case "phone":
        return it.sheet.phone;
      case "address":
        return it.sheet.address;
      case "job_title":
        return it.sheet.jobTitle;
      case "committee":
        return it.committee;
      case "committee_level":
        return it.level;
      case "committee_role":
        return it.role;
      default:
        return "";
    }
  };
  return toCsv([
    IMPORT_COLUMNS.map((c) => c.key),
    IMPORT_COLUMNS.map((c) => importColumnLabel(c.field)),
    ...items.map((it) => IMPORT_COLUMNS.map((c) => value(it, c.key))),
  ]);
}

/**
 * Member change log (SPEC §6A). Pure: unit-tested without a database.
 *
 * SAFE BY DEFAULT: only fields in CHANGE_LOG_VALUE_FIELDS may store old/new values. Every other field —
 * including any field added to Member in future — is logged as "changed" with empty values.
 */

export const CHANGE_LOG_VALUE_FIELDS: ReadonlySet<string> = new Set([
  "partyCode",
  "positionId",
  "committeeId",
  "committeeLevel", // the center name or «المحافظة»
  "committeeRoleId",
  "status",
  "centerId",
  // Personal origin: governorate and listed district are values; the «أخرى» district text and the village text
  // are free text (like the address) → "changed" only.
  "originGovernorateId",
  "originDistrictId",
  "occupationStatus",
  "jobTitle",
  "employer",
  "university",
  "faculty",
  "academicYear",
  "graduationYear",
  "qualification",
  "educationLevel",
  "joinDate",
  "consentDate",
  "consentMethod",
  // Official form fields (SPEC §6A). Email, ID card dates, employer address, higher degrees, syndicate membership
  // numbers, previous-party / parliament / award details and the receipt number are NOT here: logged as "changed" only.
  "formType",
  "partyUnitId",
  "maritalStatus",
  "militaryStatus",
  "hasPreviousParty",
  "wasParliamentMember",
  "hasAwards",
  "syndicates", // institution names only; the numbers are the separate "syndicateNumbers" field
  "feeAmount",
  "feePaidDate",
]);

/**
 * One field of a member at a moment: `key` is what is compared (an id, a hash, a code),
 * `text` is the readable value at that time (e.g. the position NAME, so a later rename doesn't rewrite history).
 */
export interface SnapshotValue {
  key: string | null;
  text: string | null;
}
export type MemberSnapshot = Readonly<Record<string, SnapshotValue>>;

export interface ChangeEntry {
  field: string;
  oldValue: string | null;
  newValue: string | null;
}

const MAX_VALUE = 300;
const clip = (v: string | null) => (v === null ? null : v.slice(0, MAX_VALUE));

/** One entry per field whose key differs. Values only for allow-listed fields. Order follows `after`. */
export function diffMember(before: MemberSnapshot, after: MemberSnapshot): ChangeEntry[] {
  const fields = [...new Set([...Object.keys(after), ...Object.keys(before)])];
  const out: ChangeEntry[] = [];
  for (const field of fields) {
    const a = before[field] ?? { key: null, text: null };
    const b = after[field] ?? { key: null, text: null };
    if (a.key === b.key) continue;
    const withValues = CHANGE_LOG_VALUE_FIELDS.has(field);
    out.push({ field, oldValue: withValues ? clip(a.text) : null, newValue: withValues ? clip(b.text) : null });
  }
  return out;
}

/** Helper for building snapshots: same text as key (strings, codes, enums, ISO dates). */
export function plain(v: string | number | null | undefined): SnapshotValue {
  const s = v === null || v === undefined || v === "" ? null : String(v);
  return { key: s, text: s };
}

/** Compared by `key` (an id) but shown as `text` (a name). */
export function named(id: string | number | null | undefined, name: string | null | undefined): SnapshotValue {
  return id === null || id === undefined ? { key: null, text: null } : { key: String(id), text: name ?? String(id) };
}

/**
 * Values typed into the address bar. Pure. A strange value must end in "not found" or be ignored, never in a server error.
 */

/** Ids are cuids, or UUIDs for imported members. Anything else is "not found" without asking the database. */
export function isRecordId(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9-]{1,40}$/.test(v);
}

/** ?x=1&x=2 arrives as a list: use the first one. */
export function firstValue(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** A page number past the end means the last page (the list got shorter, or an old link). */
export function clampPage(page: number, total: number, pageSize: number): number {
  return Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
}

/**
 * Member list filters as they travel in the URL (SPEC §7: URL-based state, shareable, back-button friendly).
 * Pure: parsing never throws — an invalid value is simply ignored, so a hand-edited URL can't break a page.
 * The server applies them with buildMemberWhere (src/server/members/query.ts), which always ANDs the user's scope.
 */
import { nameWords, toLatinDigits } from "../arabic";
import { parseIsoDate, toIsoDate } from "../dates";
import { MEMBERSHIP_STATUSES, OCCUPATION_STATUSES, type MembershipStatus, type OccupationStatus } from "../member-labels";
import { MISSING_FILTERS, type MissingFilter } from "../missing-data";
import { detectQuery } from "../search";
import { SECRETARIAT_GOVERNORATE } from "../secretariat";

export const MEMBER_SORTS = ["relevance", "newest", "name", "joinDate", "joinDateAsc", "activities"] as const;
export type MemberSort = (typeof MEMBER_SORTS)[number];
export const MEMBER_SORT_LABELS: Readonly<Record<MemberSort, string>> = {
  relevance: "الأقرب للبحث",
  newest: "الأحدث تسجيلًا",
  name: "الاسم (أ–ي)",
  joinDate: "تاريخ الانضمام (الأحدث)",
  joinDateAsc: "تاريخ الانضمام (الأقدم)",
  activities: "عدد الفعاليات (الأكثر)",
};

export const PAGE_SIZES = [25, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

/** "none" = أمانة المحافظة (no party center) / no party unit. */
export type IdOrNone = number | "none";

export interface MemberFilters {
  /** Free text: auto-detected like the quick search (name, code, phone, national ID). */
  q?: string;
  name?: string;
  partyCode?: string;
  nationalId?: string;
  phone?: string;
  centerId?: IdOrNone;
  partyUnitId?: IdOrNone;
  originGovernorateId?: number;
  /** "other" = members whose center / qism is the «أخرى» free text. */
  originDistrictId?: number | "other";
  positionId?: number;
  committeeId?: number;
  /** The secretariat's level: "gov" = the governorate, or a center id (any center; scope still applies to the members). */
  committeeLevel?: number | typeof SECRETARIAT_GOVERNORATE;
  committeeRoleId?: number;
  occupationStatus?: OccupationStatus;
  status?: MembershipStatus;
  joinFrom?: Date;
  joinTo?: Date;
  activityId?: string;
  minActivities?: number;
  consentMissing?: boolean;
  /** members with this item missing ("any" = at least one) — SPEC §9 */
  missing?: MissingFilter;
}

export interface MemberListQuery {
  filters: MemberFilters;
  sort: MemberSort;
  pageSize: PageSize;
  page: number;
}

/** URL parameter name for each filter (short, readable, stable — they end up in bookmarks). */
export const FILTER_PARAMS = {
  q: "q",
  name: "name",
  partyCode: "code",
  nationalId: "nid",
  phone: "phone",
  centerId: "center",
  partyUnitId: "unit",
  originGovernorateId: "ogov",
  originDistrictId: "odist",
  positionId: "pos",
  committeeId: "com",
  committeeLevel: "comlvl",
  committeeRoleId: "comrole",
  occupationStatus: "occ",
  status: "status",
  joinFrom: "from",
  joinTo: "to",
  activityId: "act",
  minActivities: "minact",
  consentMissing: "consent",
  missing: "missing",
} as const satisfies Record<keyof MemberFilters, string>;

export type SearchParamsInput = Record<string, string | string[] | undefined>;

const MAX_TEXT = 100;
const MAX_INT = 2_147_483_647;

function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}
function text(v: string): string | undefined {
  const t = v.slice(0, MAX_TEXT).trim();
  return t || undefined;
}
function int(v: string, max = MAX_INT): number | undefined {
  const s = toLatinDigits(v);
  if (!/^\d{1,10}$/.test(s)) return undefined;
  const n = Number(s);
  return n >= 1 && n <= max ? n : undefined;
}
function idOrNone(v: string): IdOrNone | undefined {
  return v === "none" ? "none" : int(v);
}
function oneOf<T extends string>(list: readonly T[], v: string): T | undefined {
  return (list as readonly string[]).includes(v) ? (v as T) : undefined;
}

export function parseMemberFilters(sp: SearchParamsInput): MemberFilters {
  const g = (k: keyof MemberFilters) => first(sp[FILTER_PARAMS[k]]);
  const f: MemberFilters = {
    q: text(g("q")),
    name: text(g("name")),
    partyCode: text(toLatinDigits(g("partyCode"))),
    nationalId: text(g("nationalId")),
    phone: text(g("phone")),
    centerId: idOrNone(g("centerId")),
    partyUnitId: idOrNone(g("partyUnitId")),
    originGovernorateId: int(g("originGovernorateId")),
    originDistrictId: g("originDistrictId") === "other" ? "other" : int(g("originDistrictId")),
    positionId: int(g("positionId")),
    committeeId: int(g("committeeId")),
    committeeLevel: g("committeeLevel") === SECRETARIAT_GOVERNORATE ? SECRETARIAT_GOVERNORATE : int(g("committeeLevel")),
    committeeRoleId: int(g("committeeRoleId")),
    occupationStatus: oneOf(OCCUPATION_STATUSES, g("occupationStatus")),
    status: oneOf(MEMBERSHIP_STATUSES, g("status")),
    joinFrom: parseIsoDate(g("joinFrom")) ?? undefined,
    joinTo: parseIsoDate(g("joinTo")) ?? undefined,
    activityId: /^[a-z0-9]{10,40}$/i.test(g("activityId")) ? g("activityId") : undefined,
    minActivities: int(g("minActivities"), 1000),
    consentMissing: g("consentMissing") === "missing" ? true : undefined,
    missing: oneOf(MISSING_FILTERS, g("missing")),
  };
  // A district only makes sense inside its governorate.
  if (f.originGovernorateId === undefined) delete f.originDistrictId;
  for (const k of Object.keys(f) as (keyof MemberFilters)[]) if (f[k] === undefined) delete f[k];
  return f;
}

/** The words of the name being searched (from the name box, or the free-text box when it holds a name); [] = no name. */
export function nameQueryWords(f: MemberFilters): string[] {
  if (f.name) return nameWords(f.name);
  return f.q && detectQuery(f.q).kind === "name" ? nameWords(f.q) : [];
}

/** «الأقرب للبحث» whenever a name is searched, else the page's own default. */
export function defaultSort(f: MemberFilters, pageDefault: MemberSort): MemberSort {
  return nameQueryWords(f).length ? "relevance" : pageDefault;
}

/** Sort and page size for links: only when they differ from the default (short URLs). */
export function listParams(q: MemberListQuery, pageDefault: MemberSort): Record<string, string> {
  return {
    ...(q.sort !== defaultSort(q.filters, pageDefault) ? { sort: q.sort } : {}),
    ...(q.pageSize !== PAGE_SIZES[0] ? { size: String(q.pageSize) } : {}),
  };
}

/** `only` = the filters this page has; others in the URL are ignored (an invisible filter would confuse). */
export function parseMemberListQuery(
  sp: SearchParamsInput,
  defaults: { sort?: MemberSort; pageSize?: PageSize; only?: readonly (keyof MemberFilters)[] } = {},
): MemberListQuery {
  const { only } = defaults;
  const parsed = parseMemberFilters(sp);
  const filters: MemberFilters = only ? Object.fromEntries(Object.entries(parsed).filter(([k]) => (only as readonly string[]).includes(k))) : parsed;
  const byDefault = defaultSort(filters, defaults.sort ?? "newest");
  const picked = oneOf(MEMBER_SORTS, first(sp.sort));
  const size = Number(first(sp.size));
  const page = Number(first(sp.page));
  return {
    filters,
    sort: picked && picked !== "relevance" ? picked : byDefault, // "relevance" without a name means nothing
    pageSize: (PAGE_SIZES as readonly number[]).includes(size) ? (size as PageSize) : (defaults.pageSize ?? 25),
    page: Number.isInteger(page) && page >= 1 ? Math.min(page, 10_000) : 1,
  };
}

/** Filters back to URL params (for links: pagination, export, print). Only set values appear. */
export function filtersToParams(f: MemberFilters): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, param] of Object.entries(FILTER_PARAMS) as [keyof MemberFilters, string][]) {
    const v = f[key];
    if (v === undefined || v === false) continue;
    out[param] = v instanceof Date ? toIsoDate(v) : v === true ? "missing" : String(v);
  }
  return out;
}

export function hasAnyFilter(f: MemberFilters): boolean {
  return Object.keys(f).length > 0;
}

/**
 * Browse group pages (SPEC §7A): only the in-group filters (name, position, status, occupation) + sort are read from
 * the URL; the center / village come from the route. Default sort: by name (or relevance when a name is typed).
 */
export function inGroupFilters(sp: SearchParamsInput): { filters: MemberFilters; query: MemberListQuery } {
  const query = parseMemberListQuery(sp, { sort: "name", only: ["name", "positionId", "status", "occupationStatus"] });
  return { filters: query.filters, query };
}

/** "?name=…&sort=…" for links between a group's list, print and back (empty when nothing is set). */
export function groupQueryString(filters: MemberFilters, sort: MemberSort): string {
  const q = new URLSearchParams({ ...filtersToParams(filters), ...(sort !== defaultSort(filters, "name") ? { sort } : {}) });
  const s = q.toString();
  return s ? `?${s}` : "";
}

import "server-only";
import type { Prisma } from "@prisma/client";
import { searchTokens, tokenSpellings } from "@/lib/arabic";
import { PARTY_CODE_PATTERN } from "@/lib/constants";
import { hashNationalId } from "@/lib/crypto";
import { normalizeNationalId } from "@/lib/national-id";
import { activityScopeWhere, hasPermission, memberScopeWhere, seesAllCenters, type SessionUser } from "@/lib/permissions";
import { normalizePhone } from "@/lib/phone";
import { SECRETARIAT_GOVERNORATE } from "@/lib/secretariat";
import { detectQuery, type DetectedQuery } from "@/lib/search";
import { nameQueryWords, type MemberFilters, type MemberListQuery, type MemberSort } from "@/lib/validation/member-filters";
import { db } from "../db";
import { missingWhere } from "./completeness";
import { nationalIdSearchProblem } from "./national-id-search";
import { relevanceIds } from "./relevance";

/**
 * The ONE member filter builder (ARCHITECTURE §4 "Scope"): the members list, advanced search, browse, quick search,
 * print lists and exports all call it, so the user's scope is always ANDed in and can't be forgotten in one place.
 *
 * Field rules: phone search needs member.viewPhone (a Read Only user can't find who owns a number); a filter the user
 * may not use matches NOTHING (never "everything"). The national ID is matched through its HMAC, never decrypted; who may search by it,
 * how often, and the audit row: national-id-search.ts.
 */

const NOTHING: Prisma.MemberWhereInput = { id: { in: [] } };

/** Every word must be somewhere in the name. */
function byName(tokens: string[]): Prisma.MemberWhereInput {
  return { AND: tokens.map((t) => ({ OR: tokenSpellings(t).map((s) => ({ nameNormalized: { contains: s } })) })) };
}

function byDetected(user: SessionUser, d: DetectedQuery): Prisma.MemberWhereInput | null {
  switch (d.kind) {
    case "empty":
      return null;
    case "nationalId":
      return { nationalIdHash: hashNationalId(d.value) };
    case "phone":
      return hasPermission(user, "member.viewPhone") ? { OR: [{ phone: d.value }, { phone2: d.value }] } : NOTHING;
    case "partyCode":
      return { partyCode: d.value };
    case "partyCodePrefix":
      return { partyCode: { startsWith: d.value } };
    case "name":
      return byName(d.tokens);
    case "unknownDigits":
      return NOTHING;
  }
}

export async function buildMemberWhere(user: SessionUser, f: MemberFilters): Promise<Prisma.MemberWhereInput> {
  const and: Prisma.MemberWhereInput[] = [memberScopeWhere(user)];
  const add = (w: Prisma.MemberWhereInput | null) => void (w && and.push(w));

  if (await nationalIdSearchProblem(user, f)) add(NOTHING);
  if (f.q) add(byDetected(user, detectQuery(f.q)));
  if (f.name) {
    const tokens = searchTokens(f.name);
    if (tokens.length) add(byName(tokens));
  }
  if (f.partyCode) {
    const code = normalizeNationalId(f.partyCode);
    add(PARTY_CODE_PATTERN.test(code) ? { partyCode: code } : /^\d{1,5}$/.test(code) ? { partyCode: { startsWith: code } } : NOTHING);
  }
  if (f.nationalId) {
    const nid = normalizeNationalId(f.nationalId);
    add(/^\d{14}$/.test(nid) ? { nationalIdHash: hashNationalId(nid) } : NOTHING);
  }
  if (f.phone) {
    const phone = normalizePhone(f.phone);
    add(hasPermission(user, "member.viewPhone") && /^01\d{9}$/.test(phone) ? { OR: [{ phone }, { phone2: phone }] } : NOTHING);
  }

  // Party structure. "none" = أمانة المحافظة: only users who see all centers (scope already hides them from others).
  if (f.centerId === "none") add(seesAllCenters(user) ? { centerId: null } : NOTHING);
  else if (f.centerId !== undefined) add({ centerId: f.centerId });
  if (f.partyUnitId === "none") add({ partyUnitId: null });
  else if (f.partyUnitId !== undefined) add({ partyUnitId: f.partyUnitId });

  // Personal place.
  if (f.originGovernorateId !== undefined) add({ originGovernorateId: f.originGovernorateId });
  if (f.originDistrictId === "other") add({ originDistrictId: null });
  else if (f.originDistrictId !== undefined) add({ originDistrictId: f.originDistrictId });

  if (f.positionId !== undefined) add({ positionId: f.positionId });
  if (f.committeeId !== undefined) add({ committeeId: f.committeeId });
  // Secretariat level: governorate = a secretariat with no center. Any center may be asked for; scope still limits the members.
  if (f.committeeLevel === SECRETARIAT_GOVERNORATE) add({ committeeId: { not: null }, committeeCenterId: null });
  else if (f.committeeLevel !== undefined) add({ committeeCenterId: f.committeeLevel });
  if (f.committeeRoleId !== undefined) add({ committeeRoleId: f.committeeRoleId });
  if (f.occupationStatus) add({ occupationStatus: f.occupationStatus });
  if (f.status) add({ status: f.status });
  if (f.joinFrom || f.joinTo) add({ joinDate: { ...(f.joinFrom ? { gte: f.joinFrom } : {}), ...(f.joinTo ? { lte: f.joinTo } : {}) } });
  if (f.consentMissing) add({ consentDate: null });
  if (f.missing) add(missingWhere(f.missing));

  // Activities: only activities the user may see (their centers or governorate-wide).
  if (f.activityId) add({ activities: { some: { activityId: f.activityId, activity: activityScopeWhere(user) } } });
  if (f.minActivities) {
    const rows = await db.memberActivity.groupBy({
      by: ["memberId"],
      where: { member: memberScopeWhere(user) },
      having: { memberId: { _count: { gte: f.minActivities } } },
    });
    add({ id: { in: rows.map((r) => r.memberId) } });
  }
  return { AND: and };
}

export function memberOrderBy(sort: MemberSort): Prisma.MemberOrderByWithRelationInput[] {
  const tie: Prisma.MemberOrderByWithRelationInput = { id: "asc" };
  switch (sort) {
    case "relevance": // ranked by findOrdered; without a name query it is simply alphabetical
    case "name":
      return [{ nameNormalized: "asc" }, tie];
    case "joinDate":
      return [{ joinDate: "desc" }, tie];
    case "joinDateAsc":
      return [{ joinDate: "asc" }, tie];
    case "activities":
      return [{ activities: { _count: "desc" } }, { nameNormalized: "asc" }, tie];
    case "newest":
      return [{ createdAt: "desc" }, { id: "desc" }];
  }
}

const LOAD_CHUNK = 5000;

/**
 * findMany in the requested order. «الأقرب للبحث»: the page's ids are ranked in the database, then those rows are loaded
 * (with the same where, so the scope is applied again) and put back in that order.
 */
export async function findOrdered<T extends { id: string }>(
  where: Prisma.MemberWhereInput,
  filters: MemberFilters,
  sort: MemberSort,
  page: { skip: number; take: number },
  find: (args: Pick<Prisma.MemberFindManyArgs, "where" | "orderBy" | "skip" | "take">) => Promise<T[]>,
): Promise<T[]> {
  const words = sort === "relevance" ? nameQueryWords(filters) : [];
  if (!words.length) return find({ where, orderBy: memberOrderBy(sort), ...page });
  const ids = await relevanceIds(where, words, page);
  const byId = new Map<string, T>();
  for (let i = 0; i < ids.length; i += LOAD_CHUNK) {
    for (const r of await find({ where: { AND: [where, { id: { in: ids.slice(i, i + LOAD_CHUNK) } }] } })) byId.set(r.id, r);
  }
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** Columns of every member table (list, search, browse). No phone, no national ID, no photo path. */
const ROW_SELECT = {
  id: true,
  partyCode: true,
  fullName: true,
  status: true,
  consentDate: true,
  photoPath: true,
  joinDate: true,
  center: { select: { name: true } },
  partyUnit: { select: { name: true } },
  position: { select: { name: true } },
  _count: { select: { activities: true } },
} satisfies Prisma.MemberSelect;

export interface MemberRow {
  id: string;
  partyCode: string | null;
  fullName: string;
  status: "ACTIVE" | "INACTIVE";
  consentMissing: boolean;
  hasPhoto: boolean;
  joinDate: Date;
  /** null = أمانة المحافظة */
  center: string | null;
  partyUnit: string | null;
  position: string;
  activityCount: number;
}

type RawRow = Prisma.MemberGetPayload<{ select: typeof ROW_SELECT }>;
function toRow(m: RawRow): MemberRow {
  return {
    id: m.id,
    partyCode: m.partyCode,
    fullName: m.fullName,
    status: m.status,
    consentMissing: m.consentDate === null,
    hasPhoto: m.photoPath !== null,
    joinDate: m.joinDate,
    center: m.center?.name ?? null,
    partyUnit: m.partyUnit?.name ?? null,
    position: m.position.name,
    activityCount: m._count.activities,
  };
}

/** One page of members (all filtering, sorting and paging in the database — SPEC §7). */
export async function searchMembers(user: SessionUser, q: MemberListQuery): Promise<{ total: number; rows: MemberRow[]; page: number }> {
  const where = await buildMemberWhere(user, q.filters);
  const total = await db.member.count({ where });
  const lastPage = Math.max(1, Math.ceil(total / q.pageSize));
  const page = Math.min(q.page, lastPage);
  const rows = await findOrdered(where, q.filters, q.sort, { skip: (page - 1) * q.pageSize, take: q.pageSize }, (args) =>
    db.member.findMany({ ...args, select: ROW_SELECT }),
  );
  return { total, rows: rows.map(toRow), page };
}

/** Every matching member (print lists, exports), capped. `truncated` tells the page to say so. */
export const LIST_ALL_CAP = 5000;
export async function listAllMembers(user: SessionUser, filters: MemberFilters, sort: MemberSort): Promise<{ rows: MemberRow[]; total: number; truncated: boolean }> {
  const where = await buildMemberWhere(user, filters);
  const [total, rows] = await Promise.all([
    db.member.count({ where }),
    findOrdered(where, filters, sort, { skip: 0, take: LIST_ALL_CAP }, (args) => db.member.findMany({ ...args, select: ROW_SELECT })),
  ]);
  return { total, rows: rows.map(toRow), truncated: total > rows.length };
}

// ------------------------------------------------------------------------------------------- quick search

export const QUICK_SEARCH_LIMIT = 8;

export interface QuickResult {
  id: string;
  fullName: string;
  partyCode: string | null;
  center: string | null;
  hasPhoto: boolean;
  status: "ACTIVE" | "INACTIVE";
  /** Only when searching for an activity's attendees: already registered in it? */
  attending?: boolean;
}

/** Top-bar search (SPEC §7) and the "إضافة حضور" search: auto-detected type, max 8, scoped, best name match first. */
export async function quickSearch(user: SessionUser, query: string, activityId?: string): Promise<QuickResult[]> {
  if (detectQuery(query).kind === "empty") return [];
  const filters: MemberFilters = { q: query };
  const where = await buildMemberWhere(user, filters);
  const rows = await findOrdered(where, filters, "relevance", { skip: 0, take: QUICK_SEARCH_LIMIT }, (args) =>
    db.member.findMany({
      ...args,
      select: { id: true, fullName: true, partyCode: true, photoPath: true, status: true, center: { select: { name: true } } },
    }),
  );
  const attending = activityId
    ? new Set(
        (
          await db.memberActivity.findMany({
            where: { activityId, activity: activityScopeWhere(user), memberId: { in: rows.map((m) => m.id) } },
            select: { memberId: true },
          })
        ).map((a) => a.memberId),
      )
    : null;
  return rows.map((m) => ({
    ...(attending ? { attending: attending.has(m.id) } : {}),
    id: m.id,
    fullName: m.fullName,
    partyCode: m.partyCode,
    center: m.center?.name ?? null,
    hasPhoto: m.photoPath !== null,
    status: m.status,
  }));
}

// ------------------------------------------------------------------------------------------- filter options

/** Activities for the "حضر الفعالية" filter: the ones the user may see, newest first (capped). */
export async function activityFilterOptions(user: SessionUser): Promise<{ id: string; label: string }[]> {
  const rows = await db.activity.findMany({
    where: activityScopeWhere(user),
    orderBy: [{ date: "desc" }, { id: "asc" }],
    take: 300,
    select: { id: true, title: true, date: true, cancelledAt: true },
  });
  const fmt = new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeZone: "UTC" });
  return rows.map((a) => ({ id: a.id, label: `${fmt.format(a.date)} — ${a.title}${a.cancelledAt ? " (ملغاة)" : ""}` }));
}

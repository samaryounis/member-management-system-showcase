import "server-only";
import { Prisma } from "@prisma/client";
import { makeDate } from "@/lib/dates";
import { NO_CENTER_LABEL, OCCUPATION_LABELS, OCCUPATION_STATUSES, STATUS_LABELS } from "@/lib/member-labels";
import { scopedCenterIds, seesAllCenters, type SessionUser } from "@/lib/permissions";
import { secretariatBothNames } from "@/lib/secretariat";
import { db } from "../db";
import { whereToSql } from "../members/where-sql";

/**
 * Counting blocks shared by the dashboard and the reports. Every function takes a member `where` made by buildMemberWhere
 * (the scope is inside it) and counts in the database. Results are plain {key, label, value} rows.
 */
export interface Stat {
  key: string;
  label: string;
  value: number;
}

const byValue = (a: Stat, b: Stat) => b.value - a.value;
export const sumOf = (rows: Stat[]) => rows.reduce((n, r) => n + r.value, 0);

/** Every center in the user's scope (also the empty ones), largest first; «أمانة المحافظة» for users who see all centers. */
export async function membersPerCenter(user: SessionUser, where: Prisma.MemberWhereInput, only?: number | "none"): Promise<Stat[]> {
  const ids = scopedCenterIds(user);
  const [centers, counts] = await Promise.all([
    only === "none"
      ? []
      : db.center.findMany({
          where: { AND: [ids === null ? {} : { id: { in: ids } }, only ? { id: only } : {}] },
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
          select: { id: true, name: true },
        }),
    db.member.groupBy({ by: ["centerId"], where, _count: { _all: true } }),
  ]);
  const count = (id: number | null) => counts.find((c) => c.centerId === id)?._count._all ?? 0;
  const rows: Stat[] = centers.map((c) => ({ key: String(c.id), label: c.name, value: count(c.id) }));
  if (seesAllCenters(user) && typeof only !== "number") rows.push({ key: "none", label: NO_CENTER_LABEL, value: count(null) });
  return rows.sort(byValue);
}

export async function membersPerPosition(where: Prisma.MemberWhereInput): Promise<Stat[]> {
  const [names, counts] = await Promise.all([
    db.partyPosition.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, name: true } }),
    db.member.groupBy({ by: ["positionId"], where, _count: { _all: true } }),
  ]);
  return names
    .map((p) => ({ key: String(p.id), label: p.name, value: counts.find((c) => c.positionId === p.id)?._count._all ?? 0 }))
    .sort(byValue);
}

export interface SecretariatRow {
  key: string;
  label: string;
  /** at the governorate level */
  governorate: number;
  /** at center level (any center) */
  centers: number;
  /** of those at center level: a center other than the member's own party center */
  otherCenter: number;
  total: number;
}

/**
 * Members per secretariat (SPEC §10). Counts members in `where`, which carries the user's scope: by their OWN party center.
 * A secretariat's level is information only, so a scoped user also counts their members who sit in the governorate's
 * or another center's secretariat, and never sees the members of other centers who sit in their centers' secretariats.
 * Secretariats without members in the result are left out; members without a secretariat are the last row.
 */
export async function membersPerSecretariat(where: Prisma.MemberWhereInput): Promise<{ rows: SecretariatRow[]; none: number }> {
  const [list, counts] = await Promise.all([
    db.committee.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, name: true, centerLevelName: true } }),
    db.$queryRaw<{ id: number | null; gov: number; centers: number; other: number; total: number }[]>`
      SELECT m."committeeId" AS id,
        count(*) FILTER (WHERE m."committeeCenterId" IS NULL)::int AS gov,
        count(*) FILTER (WHERE m."committeeCenterId" IS NOT NULL)::int AS centers,
        count(*) FILTER (WHERE m."committeeCenterId" IS DISTINCT FROM m."centerId" AND m."committeeCenterId" IS NOT NULL)::int AS other,
        count(*)::int AS total
      FROM "Member" m WHERE ${whereToSql(where)} GROUP BY 1`,
  ]);
  const byId = new Map(counts.map((c) => [c.id, c]));
  const rows = list
    .map((c) => {
      const n = byId.get(c.id);
      return { key: String(c.id), label: secretariatBothNames(c), governorate: n?.gov ?? 0, centers: n?.centers ?? 0, otherCenter: n?.other ?? 0, total: n?.total ?? 0 };
    })
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total); // stable: equal totals keep the list order
  return { rows, none: byId.get(null)?.total ?? 0 };
}

/** Members per role inside their secretariat (members without a secretariat are not counted). */
export async function membersPerSecretariatRole(where: Prisma.MemberWhereInput): Promise<Stat[]> {
  const [roles, counts] = await Promise.all([
    db.committeeRole.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, name: true } }),
    db.member.groupBy({ by: ["committeeRoleId"], where: { AND: [where, { committeeId: { not: null } }] }, _count: { _all: true } }),
  ]);
  return roles.map((r) => ({ key: String(r.id), label: r.name, value: counts.find((c) => c.committeeRoleId === r.id)?._count._all ?? 0 }));
}

/** Fixed order: a color always means the same status. */
export async function membersPerOccupation(where: Prisma.MemberWhereInput): Promise<Stat[]> {
  const counts = await db.member.groupBy({ by: ["occupationStatus"], where, _count: { _all: true } });
  return OCCUPATION_STATUSES.map((s) => ({ key: s, label: OCCUPATION_LABELS[s], value: counts.find((c) => c.occupationStatus === s)?._count._all ?? 0 }));
}

export async function membersPerStatus(where: Prisma.MemberWhereInput): Promise<Stat[]> {
  const counts = await db.member.groupBy({ by: ["status"], where, _count: { _all: true } });
  return (["ACTIVE", "INACTIVE"] as const).map((s) => ({ key: s, label: STATUS_LABELS[s], value: counts.find((c) => c.status === s)?._count._all ?? 0 }));
}

const monthFmt = new Intl.DateTimeFormat("ar-EG", { timeZone: "UTC", month: "short", year: "numeric" });
export const monthKey = (d: Date) => d.toISOString().slice(0, 7);

/** Members who JOINED per calendar month (joinDate), from the month of `from` to the month of `to`; empty months are 0. */
export async function joinsPerMonth(where: Prisma.MemberWhereInput, from: Date, to: Date): Promise<Stat[]> {
  const start = makeDate(from.getUTCFullYear(), from.getUTCMonth() + 1, 1)!;
  const rows = await db.$queryRaw<{ month: string; n: number }[]>`
    SELECT to_char(m."joinDate", 'YYYY-MM') AS month, count(*)::int AS n FROM "Member" m
    WHERE ${whereToSql({ AND: [where, { joinDate: { gte: start, lte: to } }] })} GROUP BY 1`;
  const counts = new Map(rows.map((r) => [r.month, r.n]));
  const out: Stat[] = [];
  for (let d = start; d <= to; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
    out.push({ key: monthKey(d), label: monthFmt.format(d), value: counts.get(monthKey(d)) ?? 0 });
  }
  return out;
}

/** First day of the month 11 months before: a window of 12 months that ends with the current one. */
export function twelveMonthsFrom(today: Date): Date {
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11, 1));
}

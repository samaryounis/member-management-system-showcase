import "server-only";
import { Prisma } from "@prisma/client";
import { makeDate, todayInCairo } from "@/lib/dates";
import { GENDER_LABELS, ACTIVITY_TYPE_LABELS } from "@/lib/member-labels";
import { activityScopeWhere, scopedCenterIds, seesAllCenters, type SessionUser } from "@/lib/permissions";
import { ACTIVITY_TYPES } from "@/lib/validation/activity";
import type { ReportFilters } from "@/lib/validation/report";
import { db } from "../db";
import { buildMemberWhere } from "../members/query";
import { activityWhereToSql, whereToSql } from "../members/where-sql";
import {
  joinsPerMonth, membersPerCenter, membersPerOccupation, membersPerPosition, membersPerSecretariat, membersPerSecretariatRole, membersPerStatus, sumOf,
  twelveMonthsFrom, type Stat,
} from "./shared";

/** /reports (SPEC §10): aggregates only, never a person. Period = join date for members, activity date for activities. */

export const AGE_GROUPS = [
  { label: "أقل من ١٨", min: 0, max: 17 },
  { label: "١٨–٢٥", min: 18, max: 25 },
  { label: "٢٦–٣٥", min: 26, max: 35 },
  { label: "٣٦–٥٠", min: 36, max: 50 },
  { label: "أكبر من ٥٠", min: 51, max: null },
] as const;

/** Latest birth date of somebody who is at least `age` today (agrees with yearsBetween, also on 29 February). */
export function bornOnOrBefore(today: Date, age: number): Date {
  const [y, m, d] = [today.getUTCFullYear() - age, today.getUTCMonth() + 1, today.getUTCDate()];
  return makeDate(y, m, d) ?? makeDate(y, m, d - 1)!;
}

export interface AgeRow {
  label: string;
  male: number;
  female: number;
}

async function ageAndGender(where: Prisma.MemberWhereInput, today: Date): Promise<AgeRow[]> {
  const rows = await Promise.all(
    AGE_GROUPS.map(async (g) => {
      const birthDate = { ...(g.min > 0 ? { lte: bornOnOrBefore(today, g.min) } : {}), ...(g.max !== null ? { gt: bornOnOrBefore(today, g.max + 1) } : {}) };
      const counts = await db.member.groupBy({ by: ["gender"], where: { AND: [where, { birthDate }] }, _count: { _all: true } });
      const n = (x: "MALE" | "FEMALE") => counts.find((c) => c.gender === x)?._count._all ?? 0;
      return { label: g.label, male: n("MALE"), female: n("FEMALE") };
    }),
  );
  // Nobody under 18 should exist (checked on entry): the row appears only if the data says otherwise.
  return rows.filter((r, i) => i > 0 || r.male + r.female > 0);
}

const MAX_MONTHS = 36;

async function joins(where: Prisma.MemberWhereInput, f: ReportFilters, today: Date): Promise<{ unit: "month" | "year"; rows: Stat[] }> {
  let from = f.from ?? null;
  const to = f.to && f.to < today ? f.to : today;
  if (!from) {
    if (!f.to) from = twelveMonthsFrom(today);
    else from = (await db.member.aggregate({ where, _min: { joinDate: true } }))._min.joinDate ?? to;
  }
  if (from > to) return { unit: "month", rows: [] };
  const months = await joinsPerMonth(where, from, to);
  if (months.length <= MAX_MONTHS) return { unit: "month", rows: months };
  const years = new Map<string, number>();
  for (const m of months) years.set(m.key.slice(0, 4), (years.get(m.key.slice(0, 4)) ?? 0) + m.value);
  return { unit: "year", rows: [...years].map(([y, value]) => ({ key: y, label: Number(y).toLocaleString("ar-EG", { useGrouping: false }), value })) };
}

export interface ActivityTypeRow {
  label: string;
  activities: number;
  attendance: number;
}
export interface ParticipationRow {
  label: string;
  /** members of the center today */
  members: number;
  /** different members who attended at least once in the period */
  participants: number;
  attendance: number;
}

/**
 * Held activities only (not cancelled, not in the future). For a chosen center the report shows what a user of that center
 * sees: its own activities and the governorate-wide ones, with the attendance of its members.
 */
async function activityReport(user: SessionUser, f: ReportFilters, today: Date) {
  const inCenter: Prisma.ActivityWhereInput =
    f.centerId === undefined ? {} : f.centerId === "none" ? { centerId: null } : { OR: [{ centerId: null }, { centerId: f.centerId }] };
  const to = f.to && f.to < today ? f.to : today;
  const where: Prisma.ActivityWhereInput = {
    AND: [activityScopeWhere(user), inCenter, { cancelledAt: null, date: { ...(f.from ? { gte: f.from } : {}), lte: to } }],
  };
  const members = await buildMemberWhere(user, f.centerId === undefined ? {} : { centerId: f.centerId });
  const [held, perCenter, attended] = await Promise.all([
    db.activity.groupBy({ by: ["type"], where, _count: { _all: true } }),
    membersPerCenter(user, members, f.centerId),
    // One pass for both tables: a row per type (type set) and a row per center (type null). The scoped members are read once
    // (MATERIALIZED) instead of one lookup per attendance row.
    db.$queryRaw<{ type: string | null; centerId: number | null; attendance: number; participants: number }[]>`
      WITH mm AS MATERIALIZED (SELECT m."id", m."centerId" FROM "Member" m WHERE ${whereToSql(members)}),
      x AS MATERIALIZED (
        SELECT mm."id", mm."centerId", a."type"::text AS type, count(*) AS n
        FROM "MemberActivity" ma JOIN "Activity" a ON a."id" = ma."activityId" JOIN mm ON mm."id" = ma."memberId"
        WHERE ${activityWhereToSql(where)} GROUP BY 1, 2, 3)
      SELECT type, NULL::int AS "centerId", sum(n)::int AS attendance, 0 AS participants FROM x GROUP BY type
      UNION ALL
      SELECT NULL, "centerId", sum(n)::int, count(DISTINCT "id")::int FROM x GROUP BY "centerId"`,
  ]);
  const types: ActivityTypeRow[] = ACTIVITY_TYPES.map((t) => ({
    label: ACTIVITY_TYPE_LABELS[t]!,
    activities: held.find((h) => h.type === t)?._count._all ?? 0,
    attendance: attended.find((x) => x.type === t)?.attendance ?? 0,
  }));
  const rate = (r: ParticipationRow) => (r.members ? r.participants / r.members : 0);
  const participation: ParticipationRow[] = perCenter
    .map((c) => {
      const hit = attended.find((x) => x.type === null && String(x.centerId ?? "none") === c.key);
      return { label: c.label, members: c.value, participants: hit?.participants ?? 0, attendance: hit?.attendance ?? 0 };
    })
    .sort((a, b) => rate(b) - rate(a) || b.attendance - a.attendance);
  return { types, participation };
}

/**
 * Members per village of one center: the center of the report filter, or the one picked in the section (?vc=). An unknown or
 * out-of-scope picked center falls back to the first one in scope. null = nothing to show (no center in scope, أمانة المحافظة).
 */
export async function villageReport(user: SessionUser, f: ReportFilters, requested: string | undefined) {
  const ids = scopedCenterIds(user);
  const centers = await db.center.findMany({
    where: ids === null ? {} : { id: { in: ids } },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    select: { id: true, name: true },
  });
  const center = f.centerId !== undefined ? centers.find((c) => c.id === f.centerId) : (centers.find((c) => String(c.id) === requested) ?? centers[0]);
  if (!center) return null;
  const where = await reportMemberWhere(user, { ...f, centerId: center.id });
  const [villages, counts] = await Promise.all([
    db.village.findMany({ where: { centerId: center.id }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true } }),
    db.member.groupBy({ by: ["partyUnitId"], where, _count: { _all: true } }),
  ]);
  const count = (id: number | null) => counts.find((c) => c.partyUnitId === id)?._count._all ?? 0;
  const rows: Stat[] = villages.map((v) => ({ key: String(v.id), label: v.name, value: count(v.id) })).sort((a, b) => b.value - a.value);
  rows.push({ key: "none", label: "بدون قرية محددة", value: count(null) });
  return { centers, center, rows };
}

/** The period means the join date. */
function reportMemberWhere(user: SessionUser, f: ReportFilters) {
  return buildMemberWhere(user, {
    ...(f.centerId !== undefined ? { centerId: f.centerId } : {}),
    ...(f.from ? { joinFrom: f.from } : {}),
    ...(f.to ? { joinTo: f.to } : {}),
  });
}

export async function buildReport(user: SessionUser, f: ReportFilters, today: Date = todayInCairo()) {
  const where = await reportMemberWhere(user, f);
  const [status, centers, positions, secretariats, secretariatRoles, occupations, ages, monthly, activities] = await Promise.all([
    membersPerStatus(where),
    membersPerCenter(user, where, f.centerId),
    membersPerPosition(where),
    membersPerSecretariat(where),
    membersPerSecretariatRole(where),
    membersPerOccupation(where),
    ageAndGender(where, today),
    joins(where, f, today),
    activityReport(user, f, today),
  ]);
  const genders: Stat[] = [
    { key: "MALE", label: GENDER_LABELS.MALE, value: ages.reduce((n, a) => n + a.male, 0) },
    { key: "FEMALE", label: GENDER_LABELS.FEMALE, value: ages.reduce((n, a) => n + a.female, 0) },
  ];
  return { total: sumOf(status), status, centers, positions, secretariats, secretariatRoles, occupations, genders, ages, joins: monthly, ...activities };
}

/** Centers for the filter. */
export async function reportCenterOptions(user: SessionUser) {
  const ids = scopedCenterIds(user);
  const centers = await db.center.findMany({
    where: ids === null ? {} : { id: { in: ids } },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    select: { id: true, name: true },
  });
  return { centers, allowNoCenter: seesAllCenters(user) };
}

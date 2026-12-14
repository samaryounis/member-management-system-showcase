import "server-only";
import { Prisma } from "@prisma/client";
import { todayInCairo } from "@/lib/dates";
import { MISSING_ITEMS, type MissingItem } from "@/lib/missing-data";
import { seesAllCenters, type SessionUser } from "@/lib/permissions";
import { listActivities } from "../activities/queries";
import { db } from "../db";
import { missingWhere } from "../members/completeness";
import { buildMemberWhere } from "../members/query";
import { joinsPerMonth, membersPerCenter, membersPerOccupation, membersPerStatus, sumOf, twelveMonthsFrom, type Stat } from "./shared";
import { joinsPer30Days, memberHistory } from "./trends";

/** Dashboard numbers (SPEC §9), all from the database and limited to the user's scope. */

export async function dashboardNumbers(user: SessionUser, today: Date = todayInCairo()) {
  const where = await buildMemberWhere(user, {});
  const [status, perCenter, perOccupation, monthly, history, joins] = await Promise.all([
    membersPerStatus(where),
    membersPerCenter(user, where),
    membersPerOccupation(where),
    joinsPerMonth(where, twelveMonthsFrom(today), today),
    memberHistory(where, today),
    joinsPer30Days(where, today),
  ]);
  const total = sumOf(status);
  const active = status.find((s) => s.key === "ACTIVE")!.value;
  return {
    total,
    active,
    newMembers: joins.at(-1)!, // 30 calendar days including today, by join date (a paper form may be typed in much later)
    status,
    perCenter,
    perOccupation,
    monthly,
    /** 6 monthly points per card, oldest first, the last one is now */
    points: { total: [...history.total, total], active: [...history.active, active], newMembers: joins },
  };
}

/** Largest rows, the rest summed as «أخرى» (a single remaining row keeps its name). Rows must be sorted, largest first. */
export function topRows(rows: Stat[], n: number): Stat[] {
  const used = rows.filter((r) => r.value > 0);
  return used.length <= n + 1 ? used : [...used.slice(0, n), { key: "other", label: "أخرى", value: sumOf(used.slice(n)) }];
}

export async function latestActivities(user: SessionUser) {
  return (await listActivities(user, {}, 1)).rows.slice(0, 5);
}

export interface Completeness {
  total: number;
  /** members with nothing missing */
  complete: number;
  items: { item: MissingItem; missing: number }[];
}

export async function dataCompleteness(user: SessionUser): Promise<Completeness> {
  const where = await buildMemberWhere(user, {});
  const count = (w: Prisma.MemberWhereInput) => db.member.count({ where: { AND: [where, w] } });
  const [total, any, ...missing] = await Promise.all([count({}), count(missingWhere("any")), ...MISSING_ITEMS.map((i) => count(missingWhere(i)))]);
  return { total, complete: total - any, items: MISSING_ITEMS.map((item, i) => ({ item, missing: missing[i]! })) };
}

/**
 * Last audit entries: action, actor, time and party code only.
 * - Super Admin: everything.
 * - Org Admin: their own, and what others did to members and activities (not logins or user management, which belong to
 *   the audit page). With limited centers: only records in scope, including the member an attendance entry is about.
 * - Others: their own.
 */
export async function recentAudit(user: SessionUser, limit = 5) {
  const own = Prisma.sql`l."actorId" = ${user.id}`;
  let visible: Prisma.Sql = own;
  if (user.role === "SUPER_ADMIN") visible = Prisma.sql`TRUE`;
  else if (user.role === "ORG_ADMIN" && seesAllCenters(user)) visible = Prisma.sql`(${own} OR l."entityType" IN ('Member', 'Activity'))`;
  else if (user.role === "ORG_ADMIN") {
    visible = Prisma.sql`(${own}
      OR (l."entityType" = 'Member' AND EXISTS (SELECT 1 FROM "Member" m WHERE m."id" = l."entityId" AND m."centerId" = ANY(${user.centerIds})))
      OR (l."entityType" = 'Activity'
        AND EXISTS (SELECT 1 FROM "Activity" a WHERE a."id" = l."entityId" AND (a."centerId" IS NULL OR a."centerId" = ANY(${user.centerIds})))
        AND (l."details"->>'memberId' IS NULL
          OR EXISTS (SELECT 1 FROM "Member" m WHERE m."id" = l."details"->>'memberId' AND m."centerId" = ANY(${user.centerIds})))))`;
  }
  const rows = await db.$queryRaw<{ id: bigint; action: string; createdAt: Date; actor: string | null; partyCode: string | null }[]>`
    SELECT l."id", l."action", l."createdAt", u."fullName" AS actor, l."details"->>'partyCode' AS "partyCode"
    FROM "AuditLog" l LEFT JOIN "User" u ON u."id" = l."actorId"
    WHERE ${visible} ORDER BY l."createdAt" DESC, l."id" DESC LIMIT ${limit}`;
  return rows.map((r) => ({ ...r, id: String(r.id) }));
}

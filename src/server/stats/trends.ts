import "server-only";
import { Prisma } from "@prisma/client";
import { addDaysUtc, monthsBefore, startOfCairoDay, toIsoDate } from "@/lib/dates";
import { scopedCenterIds, type SessionUser } from "@/lib/permissions";
import { db } from "../db";
import { missingWhere } from "../members/completeness";
import { whereToSql } from "../members/where-sql";

/**
 * The last 6 monthly points of the dashboard cards, oldest first: the same day in the 5 months before, and today.
 * Members count in the center they belong to today.
 */
const PAST = [5, 4, 3, 2, 1];

/** Members who had joined by each date, and how many of them were active then (from the logged status changes). */
export async function memberHistory(where: Prisma.MemberWhereInput, today: Date): Promise<{ total: number[]; active: number[] }> {
  const points = PAST.map((k) => {
    const day = monthsBefore(today, k);
    // timestamps are stored in UTC without a zone
    return Prisma.sql`(${k}::int, ${toIsoDate(day)}::date, ${startOfCairoDay(addDaysUtc(day, 1)).toISOString()}::timestamp)`;
  });
  const rows = await db.$queryRaw<{ k: number; total: number; active: number }[]>`
    WITH p(k, day, until) AS (VALUES ${Prisma.join(points)}),
    -- the first change AFTER the date tells the status on that date
    s AS (
      SELECT DISTINCT ON (p.k, c."memberId") p.k, c."memberId", c."oldValue"
      FROM p JOIN "MemberChangeLog" c ON c."field" = 'status' AND c."changedAt" >= p.until
      ORDER BY p.k, c."memberId", c."changedAt")
    SELECT p.k, count(*)::int AS total, (count(*) FILTER (WHERE coalesce(s."oldValue", m."status"::text) = 'ACTIVE'))::int AS active
    FROM p JOIN "Member" m ON m."joinDate" <= p.day LEFT JOIN s ON s.k = p.k AND s."memberId" = m."id"
    WHERE ${whereToSql(where)} GROUP BY p.k`;
  const at = (k: number) => rows.find((r) => r.k === k);
  return { total: PAST.map((k) => at(k)?.total ?? 0), active: PAST.map((k) => at(k)?.active ?? 0) };
}

/** New members in six 30-day periods, oldest first; the last one ends today. */
export async function joinsPer30Days(where: Prisma.MemberWhereInput, today: Date): Promise<number[]> {
  const day = toIsoDate(today);
  const rows = await db.$queryRaw<{ k: number; n: number }[]>`
    SELECT (${day}::date - m."joinDate") / 30 AS k, count(*)::int AS n FROM "Member" m
    WHERE ${whereToSql({ AND: [where, { joinDate: { gte: addDaysUtc(today, -179), lte: today } }] })} GROUP BY 1`;
  return [5, 4, 3, 2, 1, 0].map((k) => rows.find((r) => r.k === k)?.n ?? 0);
}

/**
 * Completeness can't be worked out backwards (the change log keeps no phone or photo values, SPEC §6A), so its counts are
 * kept once a day. Called by the dashboard; later calls on the same day do nothing.
 */
export async function recordCompleteness(today: Date): Promise<void> {
  const day = toIsoDate(today);
  const [done] = await db.$queryRaw<unknown[]>`SELECT 1 FROM "CompletenessDaily" WHERE "day" = ${day}::date LIMIT 1`;
  if (done) return;
  await db.$executeRaw`
    INSERT INTO "CompletenessDaily" ("day", "centerId", "total", "complete")
    SELECT ${day}::date, coalesce(m."centerId", 0), count(*), count(*) FILTER (WHERE (${whereToSql(missingWhere("any"))}) IS NOT TRUE)
    FROM "Member" m GROUP BY 2 ON CONFLICT DO NOTHING`;
}

/** Share of complete members at the 5 past points; null where nothing was recorded in that month. */
export async function completenessHistory(user: SessionUser, today: Date): Promise<(number | null)[]> {
  const ids = scopedCenterIds(user);
  const scope = ids === null ? Prisma.sql`TRUE` : Prisma.sql`d."centerId" = ANY(${ids}::int[])`;
  return Promise.all(
    PAST.map(async (k) => {
      const [r] = await db.$queryRaw<{ total: number | null; complete: number | null }[]>`
        SELECT sum(d."total")::int AS total, sum(d."complete")::int AS complete FROM "CompletenessDaily" d
        WHERE ${scope} AND d."day" = (
          SELECT max("day") FROM "CompletenessDaily"
          WHERE "day" <= ${toIsoDate(monthsBefore(today, k))}::date AND "day" > ${toIsoDate(monthsBefore(today, k + 1))}::date)`;
      return r?.total ? (r.complete ?? 0) / r.total : null;
    }),
  );
}

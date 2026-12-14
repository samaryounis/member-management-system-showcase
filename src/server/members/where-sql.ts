import "server-only";
import { Prisma } from "@prisma/client";
import { toIsoDate } from "@/lib/dates";

/**
 * A Prisma where object → SQL, for the few queries Prisma can't write (ranking, months, DISTINCT counts). The filters and
 * the user's scope are therefore NOT written a second time: they come from buildMemberWhere / activityScopeWhere.
 * Only the shapes those builders use are known; anything else throws — a condition is never skipped, so a filter added
 * later can't silently widen a result. Queries must name the tables "Member" m and "Activity" a.
 */

const MEMBER_COLUMNS = new Set([
  "id", "nameNormalized", "nationalIdHash", "phone", "phone2", "partyCode", "centerId", "partyUnitId", "originGovernorateId",
  "originDistrictId", "positionId", "committeeId", "committeeCenterId", "committeeRoleId", "occupationStatus", "status", "joinDate", "consentDate",
  // missing data (completeness.ts)
  "photoPath", "jobTitle", "university", "faculty", "academicYear", "graduationYear", "qualification",
]);
const ACTIVITY_COLUMNS = new Set(["id", "centerId", "date", "cancelledAt"]);
const ENUM_COLUMNS = new Set(["occupationStatus", "status"]);

type Obj = Record<string, unknown>;
const TRUE = Prisma.sql`TRUE`;
const FALSE = Prisma.sql`FALSE`;
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date);

function all(parts: Prisma.Sql[]): Prisma.Sql {
  return parts.length ? Prisma.sql`(${Prisma.join(parts, " AND ")})` : TRUE;
}

function scalar(v: unknown): Prisma.Sql {
  if (v instanceof Date) return Prisma.sql`${toIsoDate(v)}::date`;
  if (typeof v === "string" || typeof v === "number") return Prisma.sql`${v}`;
  throw new Error("where-sql: unsupported filter value");
}

function condition(column: Prisma.Sql, v: unknown): Prisma.Sql {
  if (v === null) return Prisma.sql`${column} IS NULL`;
  if (!isObject(v)) return Prisma.sql`${column} = ${scalar(v)}`;
  const ops = Object.entries(v);
  if (!ops.length) throw new Error("where-sql: empty filter");
  return all(
    ops.map(([op, x]) => {
      if (op === "in" && Array.isArray(x)) return x.length ? Prisma.sql`${column} = ANY(${x})` : FALSE;
      if (op === "contains" && typeof x === "string") return Prisma.sql`${column} LIKE ${`%${likeEscape(x)}%`}`;
      if (op === "startsWith" && typeof x === "string") return Prisma.sql`${column} LIKE ${`${likeEscape(x)}%`}`;
      if (op === "not" && x === null) return Prisma.sql`${column} IS NOT NULL`;
      if (op === "gte") return Prisma.sql`${column} >= ${scalar(x)}`;
      if (op === "lte") return Prisma.sql`${column} <= ${scalar(x)}`;
      throw new Error(`where-sql: unsupported filter operator ${op}`);
    }),
  );
}

function attended(v: unknown): Prisma.Sql {
  if (!isObject(v) || Object.keys(v).join() !== "some" || !isObject(v.some)) throw new Error("where-sql: unsupported activities filter");
  const { activityId, activity, participationRole, ...rest } = v.some;
  if (typeof activityId !== "string" || !isObject(activity) || Object.keys(rest).length) throw new Error("where-sql: unsupported activities filter");
  if ("participationRole" in v.some && typeof participationRole !== "string") throw new Error("where-sql: unsupported activities filter");
  const role = typeof participationRole === "string" ? Prisma.sql`ma."participationRole"::text = ${participationRole}` : TRUE;
  return Prisma.sql`EXISTS (SELECT 1 FROM "MemberActivity" ma JOIN "Activity" a ON a."id" = ma."activityId"
    WHERE ma."memberId" = m."id" AND ma."activityId" = ${activityId} AND ${role} AND ${translate(activity, "a", ACTIVITY_COLUMNS)})`;
}

function translate(where: Obj, alias: "m" | "a", columns: ReadonlySet<string>): Prisma.Sql {
  return all(
    Object.entries(where).map(([key, v]) => {
      if (key === "AND" || key === "OR") {
        const parts = (Array.isArray(v) ? v : [v]).map((w) => {
          if (!isObject(w)) throw new Error("where-sql: unsupported filter");
          return translate(w, alias, columns);
        });
        if (key === "AND") return all(parts);
        return parts.length ? Prisma.sql`(${Prisma.join(parts, " OR ")})` : FALSE;
      }
      if (key === "activities" && alias === "m") return attended(v);
      if (!columns.has(key)) throw new Error(`where-sql: unsupported filter ${key}`);
      // Column names come from the fixed lists above, never from user input.
      return condition(Prisma.raw(`${alias}."${key}"${ENUM_COLUMNS.has(key) ? "::text" : ""}`), v);
    }),
  );
}

export function whereToSql(where: Prisma.MemberWhereInput): Prisma.Sql {
  return translate(where as Obj, "m", MEMBER_COLUMNS);
}

/** Same for an activity filter; the query must name the table "Activity" a. */
export function activityWhereToSql(where: Prisma.ActivityWhereInput): Prisma.Sql {
  return translate(where as Obj, "a", ACTIVITY_COLUMNS);
}

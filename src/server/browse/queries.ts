import "server-only";
import { cache } from "react";
import { NO_CENTER_LABEL } from "@/lib/member-labels";
import { isInScope, memberScopeWhere, scopedCenterIds, seesAllCenters, type SessionUser } from "@/lib/permissions";
import { db } from "../db";

/**
 * Browse by center and village (SPEC §7A). Every count is a database groupBy over the user's scoped members, so the
 * cards, the tree and the member tables always agree. Villages are the party units (Member.partyUnitId).
 */

export interface BrowseVillage {
  id: number;
  name: string;
  total: number;
}
export interface BrowseCenter {
  id: number;
  name: string;
  total: number;
  active: number;
  villages: BrowseVillage[];
  /** members of the center without a party unit ("بدون قرية محددة") */
  noVillage: number;
}
export interface BrowseTreeData {
  centers: BrowseCenter[];
  /** أمانة المحافظة (no party center): only for users who see all centers, else null */
  noCenter: { total: number; active: number } | null;
}

/** Cached per request: the layout (tree) and the page (cards) share one set of queries. */
export const browseTree = cache(async (user: SessionUser): Promise<BrowseTreeData> => {
  const ids = scopedCenterIds(user);
  const scope = memberScopeWhere(user);
  const [centers, villages, byStatus, byVillage] = await Promise.all([
    db.center.findMany({
      where: ids === null ? {} : { id: { in: ids } },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      select: { id: true, name: true },
    }),
    db.village.findMany({
      where: ids === null ? {} : { centerId: { in: ids } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true, centerId: true },
    }),
    db.member.groupBy({ by: ["centerId", "status"], where: scope, _count: { _all: true } }),
    db.member.groupBy({ by: ["centerId", "partyUnitId"], where: scope, _count: { _all: true } }),
  ]);

  const statusCount = (centerId: number | null, status?: "ACTIVE") =>
    byStatus.filter((r) => r.centerId === centerId && (!status || r.status === status)).reduce((n, r) => n + r._count._all, 0);
  const unitCount = new Map(byVillage.map((r) => [`${r.centerId}:${r.partyUnitId}`, r._count._all]));

  return {
    centers: centers.map((c) => ({
      id: c.id,
      name: c.name,
      total: statusCount(c.id),
      active: statusCount(c.id, "ACTIVE"),
      villages: villages.filter((v) => v.centerId === c.id).map((v) => ({ id: v.id, name: v.name, total: unitCount.get(`${c.id}:${v.id}`) ?? 0 })),
      noVillage: unitCount.get(`${c.id}:null`) ?? 0,
    })),
    noCenter: seesAllCenters(user) ? { total: statusCount(null), active: statusCount(null, "ACTIVE") } : null,
  };
});

export interface BrowseGroup {
  /** route segment: a center id or "none" (أمانة المحافظة) */
  centerParam: string;
  centerId: number | "none";
  centerName: string;
  /** set on village pages: an id or "none" (no village) */
  village?: { param: string; id: number | "none"; name: string };
}

const NO_VILLAGE_LABEL = "بدون قرية محددة";

/**
 * Resolve /browse/[centerId](/[villageId]) for this user. Unknown center / village (or a village of another center)
 * → "notFound"; a center outside the scope → "forbidden" (same rule as a member file). «أمانة المحافظة» ("none")
 * exists only for users who see all centers, and has no villages.
 */
export async function resolveBrowseGroup(
  user: SessionUser,
  centerParam: string,
  villageParam?: string,
): Promise<BrowseGroup | "notFound" | "forbidden"> {
  let group: BrowseGroup;
  if (centerParam === "none") {
    if (!seesAllCenters(user)) return "forbidden";
    if (villageParam !== undefined) return "notFound";
    group = { centerParam, centerId: "none", centerName: NO_CENTER_LABEL };
  } else {
    const id = /^\d{1,9}$/.test(centerParam) ? Number(centerParam) : NaN;
    const center = Number.isNaN(id) ? null : await db.center.findUnique({ where: { id }, select: { id: true, name: true } });
    if (!center) return "notFound";
    if (!isInScope(user, center.id)) return "forbidden";
    group = { centerParam, centerId: center.id, centerName: center.name };
  }
  if (villageParam !== undefined && group.centerId !== "none") {
    if (villageParam === "none") group.village = { param: "none", id: "none", name: NO_VILLAGE_LABEL };
    else {
      const vid = /^\d{1,9}$/.test(villageParam) ? Number(villageParam) : NaN;
      const v = Number.isNaN(vid) ? null : await db.village.findUnique({ where: { id: vid }, select: { id: true, name: true, centerId: true } });
      if (!v || v.centerId !== group.centerId) return "notFound";
      group.village = { param: String(v.id), id: v.id, name: v.name };
    }
  }
  return group;
}

/** Fixed filters of a group page (added to the in-group filters). */
export function groupFilters(g: BrowseGroup): { centerId: number | "none"; partyUnitId?: number | "none" } {
  return g.village ? { centerId: g.centerId, partyUnitId: g.village.id } : { centerId: g.centerId };
}

export function groupBasePath(g: BrowseGroup): string {
  return g.village ? `/browse/${g.centerParam}/${g.village.param}` : `/browse/${g.centerParam}/members`;
}

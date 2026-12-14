import "server-only";
import type { Prisma } from "@prisma/client";
import { activityScopeWhere, hasPermission, isInScope, memberScopeWhere, scopedCenterIds, seesAllCenters, type SessionUser } from "@/lib/permissions";
import { attendanceBlock, type ActivityListFilters, type AttendeeFilters } from "@/lib/validation/activity";
import { clampPage } from "@/lib/url-values";
import { db } from "../db";
import { buildMemberWhere, findOrdered } from "../members/query";
import { loadActivityInScope } from "./service";

/** Read side of activities. Attendee lists and counts only include members in the user's scope (ARCHITECTURE Q5). */

export const ACTIVITY_PAGE_SIZE = 25;
export const ATTENDEE_PAGE_SIZE = 25;

export async function listActivities(user: SessionUser, f: ActivityListFilters, requestedPage: number) {
  const where: Prisma.ActivityWhereInput = {
    AND: [
      activityScopeWhere(user),
      f.type ? { type: f.type } : {},
      f.centerId === undefined ? {} : { centerId: f.centerId === "none" ? null : f.centerId },
      f.from || f.to ? { date: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } } : {},
    ],
  };
  const total = await db.activity.count({ where });
  const page = clampPage(requestedPage, total, ACTIVITY_PAGE_SIZE);
  const rows = await db.activity.findMany({
    where,
    orderBy: [{ date: "desc" }, { id: "desc" }],
    skip: (page - 1) * ACTIVITY_PAGE_SIZE,
    take: ACTIVITY_PAGE_SIZE,
    select: {
      id: true,
      title: true,
      type: true,
      date: true,
      place: true,
      cancelledAt: true,
      center: { select: { name: true } },
      _count: { select: { attendees: { where: { member: memberScopeWhere(user) } } } },
    },
  });
  return {
    total,
    page,
    rows: rows.map(({ _count, center, ...a }) => ({ ...a, center: center?.name ?? null, attendees: _count.attendees })),
  };
}

/** Centers for the filter and the form; governorate-wide can only be chosen in the form by users who see all centers. */
export async function activityCenterOptions(user: SessionUser) {
  const ids = scopedCenterIds(user);
  const centers = await db.center.findMany({
    where: ids === null ? {} : { id: { in: ids } },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    select: { id: true, name: true },
  });
  return { centers, allowGovernorate: seesAllCenters(user) };
}

export async function getActivity(user: SessionUser, id: string) {
  const a = await loadActivityInScope(user, id);
  const [names, roles] = await Promise.all([
    db.activity.findUniqueOrThrow({
      where: { id },
      // _count = everybody, also outside the user's scope: decides if the activity can be deleted.
      select: { center: { select: { name: true } }, createdBy: { select: { fullName: true } }, _count: { select: { attendees: true } } },
    }),
    db.memberActivity.groupBy({ by: ["participationRole"], where: { activityId: id, member: memberScopeWhere(user) }, _count: true }),
  ]);
  const canEdit = hasPermission(user, "activity.manage") && isInScope(user, a.centerId);
  const count = (r: string) => roles.find((x) => x.participationRole === r)?._count ?? 0;
  const byRole = { ATTENDEE: count("ATTENDEE"), SPEAKER: count("SPEAKER"), ORGANIZER: count("ORGANIZER") };
  return {
    id: a.id,
    title: a.title,
    type: a.type,
    date: a.date,
    place: a.place,
    description: a.description,
    createdAt: a.createdAt,
    center: names.center?.name ?? null,
    createdBy: names.createdBy.fullName,
    byRole,
    attendeeTotal: byRole.ATTENDEE + byRole.SPEAKER + byRole.ORGANIZER,
    cancelled: a.cancelledAt !== null,
    attendanceBlock: attendanceBlock(a),
    canEdit,
    canDelete: canEdit && names._count.attendees === 0,
    canRecord: hasPermission(user, "attendance.manage"),
  };
}

export async function listAttendees(user: SessionUser, activityId: string, f: AttendeeFilters, requestedPage: number) {
  await loadActivityInScope(user, activityId);
  const search = f.q ? { q: f.q } : {};
  const where: Prisma.MemberWhereInput = {
    AND: [await buildMemberWhere(user, search), { activities: { some: { activityId, activity: {}, ...(f.role ? { participationRole: f.role } : {}) } } }],
  };
  const total = await db.member.count({ where });
  const page = clampPage(requestedPage, total, ATTENDEE_PAGE_SIZE);
  // Best name match first when a name is searched, else alphabetical.
  const rows = await findOrdered(where, search, "relevance", { skip: (page - 1) * ATTENDEE_PAGE_SIZE, take: ATTENDEE_PAGE_SIZE }, (args) =>
    db.member.findMany({
      ...args,
      select: {
        id: true,
        fullName: true,
        partyCode: true,
        photoPath: true,
        status: true,
        center: { select: { name: true } },
        position: { select: { name: true } },
        activities: { where: { activityId }, select: { participationRole: true } }, // one row: the pair is unique
      },
    }),
  );
  return {
    total,
    page,
    rows: rows.map((m) => ({
      memberId: m.id,
      fullName: m.fullName,
      partyCode: m.partyCode,
      hasPhoto: m.photoPath !== null,
      inactive: m.status === "INACTIVE",
      center: m.center?.name ?? null,
      position: m.position.name,
      role: m.activities[0]!.participationRole,
    })),
  };
}

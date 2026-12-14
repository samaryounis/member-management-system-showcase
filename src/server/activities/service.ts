import "server-only";
import { Prisma } from "@prisma/client";
import { todayInCairo } from "@/lib/dates";
import { canSeeActivity, isInScope, memberScopeWhere, type SessionUser } from "@/lib/permissions";
import { isRecordId } from "@/lib/url-values";
import { attendanceBlock, MAX_BULK_CODES, parsePartyCodes, type ActivityData, type ParticipationRoleCode } from "@/lib/validation/activity";
import { logAudit } from "../audit";
import { db } from "../db";
import { loadMemberInScope } from "../members/service";
import { ForbiddenError, NotFoundError, UserFacingError } from "../result";

/**
 * Activities and attendance (SPEC §8), write side. Scope rules:
 * - see / record attendance: activities of the user's centers and governorate-wide ones;
 * - create / edit: only activities of the user's centers; governorate-wide needs a user who sees all centers;
 * - attendance: only members in the user's own scope can be added or removed.
 * - delete: only without any attendance (the database refuses too); cancelled or future: no new attendance.
 * Audit rows hold ids, party codes, counts and field names — never titles, names or other values.
 */

export async function loadActivityInScope(user: SessionUser, id: string) {
  const a = isRecordId(id) ? await db.activity.findUnique({ where: { id } }) : null;
  if (!a) throw new NotFoundError("الفعالية غير موجودة");
  if (!canSeeActivity(user, a.centerId)) throw new ForbiddenError("ليس لديك صلاحية على هذه الفعالية");
  return a;
}

export async function loadEditableActivity(user: SessionUser, id: string) {
  const a = await loadActivityInScope(user, id);
  if (!isInScope(user, a.centerId)) throw new ForbiddenError("فعاليات المحافظة يعدلها مسؤولو كل المراكز فقط");
  return a;
}

/**
 * Lock the activity row, so "no attendance yet", "not cancelled" and "not in the future" stay true until the transaction
 * ends: SHARE while adding attendance (several users may add at once), UPDATE while changing the activity.
 */
async function lockActivity(tx: Prisma.TransactionClient, id: string, mode: "SHARE" | "UPDATE") {
  const [a] = await tx.$queryRaw<{ date: Date; cancelledAt: Date | null }[]>`
    SELECT "date", "cancelledAt" FROM "Activity" WHERE "id" = ${id} ${mode === "SHARE" ? Prisma.sql`FOR SHARE` : Prisma.sql`FOR UPDATE`}`;
  if (!a) throw new NotFoundError("الفعالية غير موجودة");
  return a;
}

async function lockForAttendance(tx: Prisma.TransactionClient, id: string) {
  const blocked = attendanceBlock(await lockActivity(tx, id, "SHARE"));
  if (blocked) throw new UserFacingError(blocked);
}

async function checkCenter(user: SessionUser, centerId: number | null) {
  if (!isInScope(user, centerId)) {
    throw new UserFacingError(centerId === null ? "فعاليات المحافظة يسجلها مسؤولو كل المراكز فقط — اختر المركز" : "هذا المركز خارج نطاقك");
  }
  if (centerId !== null && !(await db.center.findUnique({ where: { id: centerId }, select: { id: true } }))) {
    throw new UserFacingError("المركز غير موجود");
  }
}

export async function createActivity(actor: SessionUser, data: ActivityData): Promise<string> {
  await checkCenter(actor, data.centerId);
  return db.$transaction(async (tx) => {
    const a = await tx.activity.create({ data: { ...data, createdById: actor.id }, select: { id: true } });
    await logAudit(
      { actorId: actor.id, action: "activity.create", entityType: "Activity", entityId: a.id, summary: "إضافة فعالية", details: { type: data.type, centerId: data.centerId } },
      tx,
    );
    return a.id;
  });
}

export async function updateActivity(actor: SessionUser, id: string, data: ActivityData): Promise<void> {
  const current = await loadEditableActivity(actor, id);
  await checkCenter(actor, data.centerId);
  const value = (v: unknown) => (v instanceof Date ? v.getTime() : v);
  const fields = (Object.keys(data) as (keyof ActivityData)[]).filter((k) => value(data[k]) !== value(current[k]));
  if (fields.length === 0) return;
  await db.$transaction(async (tx) => {
    await lockActivity(tx, id, "UPDATE");
    if (data.date > todayInCairo() && (await tx.memberActivity.count({ where: { activityId: id } })) > 0) {
      throw new UserFacingError("لا يمكن نقل الفعالية إلى تاريخ قادم: يوجد حضور مسجل بالفعل");
    }
    await tx.activity.update({ where: { id }, data });
    await logAudit({ actorId: actor.id, action: "activity.update", entityType: "Activity", entityId: id, summary: "تعديل فعالية", details: { fields } }, tx);
  });
}

/** Mark as «ملغاة» or take the mark away. Registered attendance stays as it is. */
export async function setActivityCancelled(actor: SessionUser, id: string, cancelled: boolean): Promise<void> {
  await loadEditableActivity(actor, id);
  await db.$transaction(async (tx) => {
    const a = await lockActivity(tx, id, "UPDATE");
    if (!!a.cancelledAt === cancelled) throw new UserFacingError(cancelled ? "الفعالية ملغاة بالفعل" : "الفعالية غير ملغاة");
    await tx.activity.update({ where: { id }, data: { cancelledAt: cancelled ? new Date() : null } });
    await logAudit(
      {
        actorId: actor.id,
        action: cancelled ? "activity.cancel" : "activity.restore",
        entityType: "Activity",
        entityId: id,
        summary: cancelled ? "إلغاء فعالية" : "إعادة تفعيل فعالية",
      },
      tx,
    );
  });
}

/** Only while NOBODY is registered — members outside the user's scope count too. */
export async function deleteActivity(actor: SessionUser, id: string): Promise<void> {
  const current = await loadEditableActivity(actor, id);
  await db.$transaction(async (tx) => {
    await lockActivity(tx, id, "UPDATE");
    if ((await tx.memberActivity.count({ where: { activityId: id } })) > 0) {
      throw new UserFacingError("لا يمكن حذف فعالية لها حضور مسجل. يمكنك إلغاؤها بدلًا من ذلك.");
    }
    await tx.activity.delete({ where: { id } });
    await logAudit(
      { actorId: actor.id, action: "activity.delete", entityType: "Activity", entityId: id, summary: "حذف فعالية", details: { type: current.type, centerId: current.centerId } },
      tx,
    );
  });
}

const codeText = (code: string | null) => (code ? `كود ${code}` : "بدون كود");

export async function addAttendee(actor: SessionUser, activityId: string, memberId: string, role: ParticipationRoleCode): Promise<void> {
  await loadActivityInScope(actor, activityId);
  const member = await loadMemberInScope(actor, memberId);
  try {
    await db.$transaction(async (tx) => {
      await lockForAttendance(tx, activityId);
      await tx.memberActivity.create({ data: { activityId, memberId, participationRole: role, addedById: actor.id } });
      await logAudit(
        {
          actorId: actor.id,
          action: "attendance.add",
          entityType: "Activity",
          entityId: activityId,
          summary: `تسجيل حضور عضو (${codeText(member.partyCode)})`,
          details: { memberId, partyCode: member.partyCode, participationRole: role },
        },
        tx,
      );
    });
  } catch (e) {
    // The unique pair (memberId, activityId) decides, so two users adding at once can't create a double row.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new UserFacingError("العضو مسجل بالفعل في هذه الفعالية");
    throw e;
  }
}

/** Correct the role of a registered member (also on a cancelled activity: it adds no attendance). */
export async function setAttendeeRole(actor: SessionUser, activityId: string, memberId: string, role: ParticipationRoleCode): Promise<void> {
  await loadActivityInScope(actor, activityId);
  const member = await loadMemberInScope(actor, memberId);
  await db.$transaction(async (tx) => {
    const row = await tx.memberActivity.findUnique({ where: { memberId_activityId: { memberId, activityId } }, select: { participationRole: true } });
    if (!row) throw new UserFacingError("العضو غير مسجل في هذه الفعالية");
    if (row.participationRole === role) return;
    await tx.memberActivity.update({ where: { memberId_activityId: { memberId, activityId } }, data: { participationRole: role } });
    await logAudit(
      {
        actorId: actor.id,
        action: "attendance.role",
        entityType: "Activity",
        entityId: activityId,
        summary: `تغيير دور عضو في فعالية (${codeText(member.partyCode)})`,
        details: { memberId, partyCode: member.partyCode, oldRole: row.participationRole, newRole: role },
      },
      tx,
    );
  });
}

export async function removeAttendee(actor: SessionUser, activityId: string, memberId: string): Promise<void> {
  await loadActivityInScope(actor, activityId);
  const member = await loadMemberInScope(actor, memberId);
  await db.$transaction(async (tx) => {
    const { count } = await tx.memberActivity.deleteMany({ where: { activityId, memberId } });
    if (count === 0) throw new UserFacingError("العضو غير مسجل في هذه الفعالية");
    await logAudit(
      {
        actorId: actor.id,
        action: "attendance.remove",
        entityType: "Activity",
        entityId: activityId,
        summary: `حذف حضور عضو (${codeText(member.partyCode)})`,
        details: { memberId, partyCode: member.partyCode },
      },
      tx,
    );
  });
}

// ------------------------------------------------------------------------------------------- bulk add by party codes

export interface BulkPreview {
  /** will be added */
  found: { partyCode: string; fullName: string; center: string | null; inactive: boolean }[];
  /** already linked to this activity */
  already: string[];
  /** unknown code OR a member outside the user's scope: deliberately the same answer */
  notFound: string[];
  invalid: string[];
  repeated: number;
}

async function analyzeCodes(actor: SessionUser, activityId: string, text: string) {
  const blocked = attendanceBlock(await loadActivityInScope(actor, activityId));
  if (blocked) throw new UserFacingError(blocked);
  const { codes, invalid, repeated } = parsePartyCodes(text);
  if (codes.length + invalid.length === 0) throw new UserFacingError("الصق أكواد الحزب أولًا، كل كود في سطر");
  if (codes.length + invalid.length > MAX_BULK_CODES) throw new UserFacingError(`الحد الأقصى ${MAX_BULK_CODES.toLocaleString("ar-EG")} كود في المرة الواحدة`);
  const members = await db.member.findMany({
    where: { AND: [memberScopeWhere(actor), { partyCode: { in: codes } }] },
    select: {
      id: true,
      partyCode: true,
      fullName: true,
      status: true,
      center: { select: { name: true } },
      activities: { where: { activityId }, select: { id: true } },
    },
  });
  const byCode = new Map(members.map((m) => [m.partyCode, m]));
  const ids: string[] = [];
  const preview: BulkPreview = { found: [], already: [], notFound: [], invalid, repeated };
  for (const code of codes) {
    const m = byCode.get(code);
    if (!m) preview.notFound.push(code);
    else if (m.activities.length) preview.already.push(code);
    else {
      ids.push(m.id);
      preview.found.push({ partyCode: code, fullName: m.fullName, center: m.center?.name ?? null, inactive: m.status === "INACTIVE" });
    }
  }
  return { ids, preview };
}

export async function previewBulkAttendees(actor: SessionUser, activityId: string, text: string): Promise<BulkPreview> {
  return (await analyzeCodes(actor, activityId, text)).preview;
}

/** Re-checks the same text (nothing is trusted from the preview) and adds the found members in one transaction. */
export async function confirmBulkAttendees(
  actor: SessionUser,
  activityId: string,
  text: string,
  role: ParticipationRoleCode,
): Promise<{ created: number; skipped: number }> {
  const { ids, preview } = await analyzeCodes(actor, activityId, text);
  if (ids.length === 0) throw new UserFacingError("لا يوجد أعضاء جدد لإضافتهم");
  const entries = ids.length + preview.already.length + preview.notFound.length + preview.invalid.length;
  return db.$transaction(async (tx) => {
    await lockForAttendance(tx, activityId);
    const { count: created } = await tx.memberActivity.createMany({
      data: ids.map((memberId) => ({ activityId, memberId, participationRole: role, addedById: actor.id })),
      skipDuplicates: true, // someone else may have added a member since the check
    });
    const skipped = entries - created;
    await logAudit(
      {
        actorId: actor.id,
        action: "attendance.bulkAdd",
        entityType: "Activity",
        entityId: activityId,
        summary: `تسجيل حضور ${created} عضو بالأكواد`,
        details: { created, skipped, participationRole: role },
      },
      tx,
    );
    return { created, skipped };
  });
}

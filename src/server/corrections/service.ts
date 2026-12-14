import "server-only";
import type { Prisma } from "@prisma/client";
import { isInScope, memberScopeWhere, type SessionUser } from "@/lib/permissions";
import type { CorrectionStatus } from "@/lib/member-labels";
import { clampPage } from "@/lib/url-values";
import { logAudit } from "../audit";
import { db } from "../db";
import { codeLabel, loadMemberInScope } from "../members/service";
import { UserFacingError } from "../result";

/**
 * Data correction requests (SPEC §6B). The description is member-related free text:
 * it is stored on the request only, NEVER copied into the audit log.
 */

export async function createCorrectionRequest(actor: SessionUser, memberId: string, description: string): Promise<string> {
  const m = await loadMemberInScope(actor, memberId);
  return db.$transaction(async (tx) => {
    const r = await tx.dataCorrectionRequest.create({
      data: { memberId, requestedById: actor.id, description },
      select: { id: true },
    });
    await logAudit(
      {
        actorId: actor.id,
        action: "correction.create",
        entityType: "DataCorrectionRequest",
        entityId: r.id,
        summary: `تسجيل طلب تصحيح بيانات (${codeLabel(m.partyCode)})`,
        details: { partyCode: m.partyCode },
      },
      tx,
    );
    return r.id;
  });
}

/**
 * Mark an OPEN request DONE or REJECTED. One conditional update (`status: OPEN` + scope in the WHERE),
 * so two admins can't handle the same request twice and nobody handles a request outside their scope.
 */
export async function handleCorrectionRequest(
  actor: SessionUser,
  id: string,
  status: Exclude<CorrectionStatus, "OPEN">,
  note: string | null,
): Promise<void> {
  const req = await db.dataCorrectionRequest.findUnique({
    where: { id },
    select: { status: true, member: { select: { centerId: true, partyCode: true } } },
  });
  if (!req || !isInScope(actor, req.member.centerId)) throw new UserFacingError("الطلب غير موجود");
  await db.$transaction(async (tx) => {
    const { count } = await tx.dataCorrectionRequest.updateMany({
      where: { id, status: "OPEN", member: memberScopeWhere(actor) },
      data: { status, handledById: actor.id, handledAt: new Date(), handlingNote: note },
    });
    if (count === 0) throw new UserFacingError("تم التعامل مع هذا الطلب بالفعل");
    await logAudit(
      {
        actorId: actor.id,
        action: "correction.handle",
        entityType: "DataCorrectionRequest",
        entityId: id,
        summary: `${status === "DONE" ? "تنفيذ" : "رفض"} طلب تصحيح بيانات (${codeLabel(req.member.partyCode)})`,
        details: { status, partyCode: req.member.partyCode, withNote: !!note },
      },
      tx,
    );
  });
}

export interface CorrectionFilters {
  status?: CorrectionStatus | "ALL";
  centerId?: number;
}
export const CORRECTION_PAGE_SIZE = 25;

export async function listCorrections(user: SessionUser, f: CorrectionFilters, requestedPage: number) {
  const member: Prisma.MemberWhereInput = {
    AND: [memberScopeWhere(user), ...(f.centerId && isInScope(user, f.centerId) ? [{ centerId: f.centerId }] : [])],
  };
  const where: Prisma.DataCorrectionRequestWhereInput = {
    member,
    ...(f.status && f.status !== "ALL" ? { status: f.status } : {}),
  };
  const total = await db.dataCorrectionRequest.count({ where });
  const page = clampPage(requestedPage, total, CORRECTION_PAGE_SIZE); // handling the only request of the last page shortens the list
  const rows = await db.dataCorrectionRequest.findMany({
    where,
    orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * CORRECTION_PAGE_SIZE,
    take: CORRECTION_PAGE_SIZE,
    select: {
      id: true,
      requestedAt: true,
      description: true,
      status: true,
      handledAt: true,
      handlingNote: true,
      member: { select: { id: true, partyCode: true, fullName: true, center: { select: { name: true } } } },
      requestedBy: { select: { fullName: true } },
      handledBy: { select: { fullName: true } },
    },
  });
  return { total, rows, page };
}

import "server-only";
import type { Prisma } from "@prisma/client";
import { isInScope, type SessionUser } from "@/lib/permissions";
import { isRecordId } from "@/lib/url-values";
import { db } from "../db";
import { ForbiddenError, NotFoundError } from "../result";

/** Audit summaries name the member by party code only (never personal data); the code is optional. */
export const codeLabel = (partyCode: string | null) => (partyCode ? `كود ${partyCode}` : "بدون كود حزب");
export type MemberRow = Prisma.MemberGetPayload<object>;

/** Load a member and check scope: missing → NotFoundError, other center → ForbiddenError. */
export async function loadMemberInScope(user: SessionUser, id: string): Promise<MemberRow> {
  if (!isRecordId(id)) throw new NotFoundError("العضو غير موجود");
  const m = await db.member.findUnique({ where: { id } });
  if (!m) throw new NotFoundError("العضو غير موجود");
  if (!isInScope(user, m.centerId)) throw new ForbiddenError();
  return m;
}

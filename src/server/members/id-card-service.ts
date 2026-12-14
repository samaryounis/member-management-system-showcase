import "server-only";
import type { Prisma } from "@prisma/client";
import { ID_CARD_FIELDS, ID_CARD_SIDE_LABELS, type IdCardSide } from "@/lib/member-labels";
import type { SessionUser } from "@/lib/permissions";
import { logAudit } from "../audit";
import { db } from "../db";
import { readIdCardImage, saveIdCardImage, shredIdCardImage } from "../id-cards";
import { FieldError, NotFoundError, UserFacingError } from "../result";
import { codeLabel, loadMemberInScope } from "./access";

/**
 * National ID card images of a member (SPEC §5). Saving happens inside createMember / updateMember ("member.write");
 * viewing and deleting need "member.viewIdCardImages" (checked by the callers) and the member in scope (checked here).
 */

export type IdCardUploads = Partial<Record<IdCardSide, File | null>>;
export type IdCardPaths = { idCardFrontPath: string | null; idCardBackPath: string | null };
const COLUMN = { front: "idCardFrontPath", back: "idCardBackPath" } as const;

/** Store the uploaded sides; on any error nothing is left behind. Returns only the sides that were uploaded. */
export async function storeIdCardUploads(uploads: IdCardUploads): Promise<Partial<IdCardPaths>> {
  const saved: Partial<IdCardPaths> = {};
  for (const side of ["front", "back"] as const) {
    const file = uploads[side];
    if (!file || file.size === 0) continue;
    try {
      saved[COLUMN[side]] = await saveIdCardImage(file);
    } catch (e) {
      await discardIdCardFiles(saved);
      if (e instanceof UserFacingError) throw new FieldError(ID_CARD_FIELDS[side], `${ID_CARD_SIDE_LABELS[side]}: ${e.message}`);
      throw e;
    }
  }
  return saved;
}

export async function discardIdCardFiles(paths: Partial<IdCardPaths>): Promise<boolean> {
  const done = await Promise.all([shredIdCardImage(paths.idCardFrontPath), shredIdCardImage(paths.idCardBackPath)]);
  return done.every(Boolean);
}

/** Current file names with the row locked, so two saves at once can't leave a forgotten file behind. */
export async function lockIdCardPaths(tx: Prisma.TransactionClient, memberId: string): Promise<IdCardPaths> {
  const [row] = await tx.$queryRaw<IdCardPaths[]>`SELECT "idCardFrontPath", "idCardBackPath" FROM "Member" WHERE id = ${memberId} FOR UPDATE`;
  if (!row) throw new NotFoundError("العضو غير موجود");
  return row;
}

/** Decrypt one side for an allowed user. Audited before the bytes are returned; no audit row → no image. */
export async function viewIdCardImage(actor: SessionUser, memberId: string, side: IdCardSide): Promise<Buffer> {
  const m = await loadMemberInScope(actor, memberId);
  const name = m[COLUMN[side]];
  const bytes = name ? await readIdCardImage(name) : null;
  if (!bytes) throw new NotFoundError("لا توجد صورة");
  await logAudit({
    actorId: actor.id,
    action: "idCard.view",
    entityType: "Member",
    entityId: memberId,
    summary: `عرض صورة البطاقة — ${ID_CARD_SIDE_LABELS[side]} (${codeLabel(m.partyCode)})`,
    details: { side, partyCode: m.partyCode },
  });
  return bytes;
}

/** Delete one side: database first, then the file is overwritten and removed. */
export async function deleteIdCardImage(actor: SessionUser, memberId: string, side: IdCardSide): Promise<void> {
  const m = await loadMemberInScope(actor, memberId);
  const old = await db.$transaction(async (tx) => {
    const name = (await lockIdCardPaths(tx, memberId))[COLUMN[side]];
    if (!name) throw new UserFacingError("لا توجد صورة لحذفها");
    await tx.member.update({ where: { id: memberId }, data: { [COLUMN[side]]: null, updatedById: actor.id } });
    await tx.memberChangeLog.create({ data: { memberId, changedById: actor.id, field: ID_CARD_FIELDS[side] } });
    await logAudit(
      {
        actorId: actor.id,
        action: "idCard.delete",
        entityType: "Member",
        entityId: memberId,
        summary: `حذف صورة البطاقة — ${ID_CARD_SIDE_LABELS[side]} (${codeLabel(m.partyCode)})`,
        details: { side, partyCode: m.partyCode },
      },
      tx,
    );
    return name;
  });
  if (!(await shredIdCardImage(old))) throw new UserFacingError("أُزيلت الصورة من ملف العضو لكن تعذر حذف الملف المشفر من الخادم. أبلغ مدير النظام.");
}

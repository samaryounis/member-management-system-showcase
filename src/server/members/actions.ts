"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ID_CARD_FIELDS, ID_CARD_SIDES } from "@/lib/member-labels";
import { hasPermission, seesAllCenters } from "@/lib/permissions";
import { parseMemberForm, memberFormToInput, type MemberFieldErrors } from "@/lib/validation/member";
import { runAction, toFailure } from "../action-helpers";
import { getCurrentUser, requirePermission } from "../auth";
import { FieldError, SESSION_ENDED, type ActionResult } from "../result";
import { deleteIdCardImage, type IdCardUploads } from "./id-card-service";
import { EditConflictError } from "./version";
import { createMember, setMemberPhoto, setMemberStatus, updateMember, revealNationalId, type NameMatch } from "./service";

export type MemberFormState =
  | { status: "idle" }
  | { status: "error"; error: string; fieldErrors?: MemberFieldErrors; link?: { href: string; label: string } }
  | { status: "duplicateName"; matches: NameMatch[] };

const idSchema = z.string().min(1).max(40);

function revalidateMember(id: string) {
  revalidatePath("/members");
  revalidatePath(`/members/${id}`);
  revalidatePath("/browse", "layout");
}

async function save(mode: "create" | "edit", memberId: string | null, fd: FormData): Promise<MemberFormState> {
  // A long form: going to /login would lose everything typed, so say it and keep the page.
  if (!(await getCurrentUser())) {
    return { status: "error", ...SESSION_ENDED };
  }
  const actor = await requirePermission("member.write");
  // The fee is read only for users allowed to see it; for others it is left untouched (SPEC §4).
  // Military service vs. gender is checked again in the service with the stored gender.
  const parsed = parseMemberForm(memberFormToInput(fd), mode, undefined, {
    canFee: hasPermission(actor, "member.viewFee"),
    requireCenter: !seesAllCenters(actor), // only all-centers users may leave it empty (أمانة المحافظة)
  });
  if (!parsed.ok) return { status: "error", error: "راجع الحقول المحددة باللون الأحمر", fieldErrors: parsed.errors };

  let savedId: string;
  try {
    const file = (name: string) => {
      const v = fd.get(name);
      return v instanceof File && v.size > 0 ? v : null;
    };
    const idCard: IdCardUploads = { front: file(ID_CARD_FIELDS.front), back: file(ID_CARD_FIELDS.back) };
    const r =
      mode === "create"
        ? await createMember(actor, parsed.data, file("photo"), idCard)
        : await updateMember(actor, idSchema.parse(memberId), parsed.data, idCard, String(fd.get("version") ?? ""));
    if (r.kind === "duplicateName") return { status: "duplicateName", matches: r.matches };
    savedId = r.id;
  } catch (e) {
    if (e instanceof FieldError) {
      return { status: "error", error: e.message, fieldErrors: { [e.field]: e.message }, link: e.link };
    }
    if (e instanceof EditConflictError) {
      return { status: "error", error: e.message, link: { href: `/members/${memberId}/edit`, label: "فتح الصفحة في تبويب جديد" } };
    }
    const f = toFailure(e);
    return { status: "error", error: f.ok ? "" : f.error };
  }
  revalidateMember(savedId);
  redirect(`/members/${savedId}?saved=${mode === "create" ? "created" : "updated"}`); // outside try: NEXT_REDIRECT must propagate
}

export async function createMemberAction(_prev: MemberFormState, fd: FormData): Promise<MemberFormState> {
  return save("create", null, fd);
}

export async function updateMemberAction(memberId: string, _prev: MemberFormState, fd: FormData): Promise<MemberFormState> {
  return save("edit", memberId, fd);
}

export async function setMemberStatusAction(memberId: string, status: "ACTIVE" | "INACTIVE"): Promise<ActionResult> {
  return runAction(
    "member.setStatus",
    async (actor) => {
      const id = idSchema.parse(memberId);
      await setMemberStatus(actor, id, z.enum(["ACTIVE", "INACTIVE"]).parse(status));
      revalidateMember(id);
    },
    status === "ACTIVE" ? "تم تفعيل العضوية" : "تم إيقاف العضوية",
  );
}

export async function uploadMemberPhotoAction(memberId: string, fd: FormData): Promise<ActionResult> {
  return runAction(
    "member.write",
    async (actor) => {
      const id = idSchema.parse(memberId);
      const file = fd.get("photo");
      if (!(file instanceof File) || file.size === 0) throw new FieldError("photo", "اختر صورة");
      await setMemberPhoto(actor, id, file);
      revalidateMember(id);
    },
    "تم حفظ الصورة",
  );
}

export async function removeMemberPhotoAction(memberId: string): Promise<ActionResult> {
  return runAction(
    "member.write",
    async (actor) => {
      const id = idSchema.parse(memberId);
      await setMemberPhoto(actor, id, null);
      revalidateMember(id);
    },
    "تم حذف الصورة",
  );
}

/** Delete one side of the ID card image (the roles that may view it); audited, the file is overwritten and removed. */
export async function deleteIdCardImageAction(memberId: string, side: string): Promise<ActionResult> {
  return runAction(
    "member.viewIdCardImages",
    async (actor) => {
      const id = idSchema.parse(memberId);
      await deleteIdCardImage(actor, id, z.enum(ID_CARD_SIDES).parse(side));
      revalidateMember(id);
    },
    "تم حذف الصورة",
  );
}

/** Returns the full national ID once; audited. */
export async function revealNationalIdAction(memberId: string): Promise<ActionResult<string>> {
  return runAction("nationalId.reveal", (actor) => revealNationalId(actor, idSchema.parse(memberId)));
}

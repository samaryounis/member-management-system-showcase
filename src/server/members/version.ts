import "server-only";
import { createHash } from "node:crypto";
import type { SyndicateData } from "@/lib/validation/member";
import { UserFacingError } from "../result";
import type { MemberRow } from "./access";

/**
 * Two people edit the same member (SPEC §5): the edit page carries a fingerprint of the stored data it was opened with, and a
 * save is refused when the data is no longer the same. Things saved outside the form (photo, ID card images, status) are left
 * out: changing the photo on the edit page must not block the form below it.
 */
const NOT_IN_FORM: ReadonlySet<string> = new Set<keyof MemberRow>([
  "photoPath", "idCardFrontPath", "idCardBackPath", "status", "createdAt", "createdById", "updatedAt", "updatedById", "nationalIdEncrypted",
]);

export function memberVersion(m: MemberRow, syndicates: SyndicateData[]): string {
  const fields = Object.entries(m).filter(([k]) => !NOT_IN_FORM.has(k)).sort(([a], [b]) => (a < b ? -1 : 1));
  return createHash("sha256")
    .update(JSON.stringify([fields, syndicates.map((s) => [s.institutionName, s.membershipNumber])]))
    .digest("base64url");
}

export class EditConflictError extends UserFacingError {
  constructor() {
    super("تم تعديل هذا العضو بواسطة مستخدم آخر بعد فتحك للصفحة. افتح الصفحة من جديد.");
  }
}

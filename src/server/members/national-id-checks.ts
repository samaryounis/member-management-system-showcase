import "server-only";
import { hasPermission, type SessionUser } from "@/lib/permissions";
import { logAudit } from "../audit";
import { FieldError } from "../result";
import { MAX_PER_HOUR } from "./national-id-search";

/**
 * The member form also tells whether a national ID is registered («مسجل بالفعل»), so it could be used to guess a number like the
 * search (SPEC §5.2). For users who may not reveal the full number (Data Entry), every different number the form checked WITHOUT
 * adding a new member counts, right or wrong, at most MAX_PER_HOUR in any 60 minutes. A number that
 * ends in a new member doesn't count. Over the limit, no new number is checked until the hour has passed.
 *
 * Kept in memory, as HMACs: wrong guesses leave no trace elsewhere, and only restarting the app empties it.
 */
const HOUR_MS = 3_600_000;
const store = globalThis as unknown as { nationalIdChecks?: Map<string, { checked: Map<string, number>; loggedAt: number }> };
const users = (store.nationalIdChecks ??= new Map());

const LIMITED = `راجعت أرقامًا قومية كثيرة بدون إضافة عضو جديد (الحد ${MAX_PER_HOUR.toLocaleString("ar-EG")} في الساعة). حاول لاحقًا أو اطلب المساعدة من مسؤول التنظيم.`;

/** Call BEFORE looking for a duplicate. Refuses over the limit, without saying whether the number is registered. */
export async function countNationalIdCheck(user: SessionUser, hash: string): Promise<void> {
  if (hasPermission(user, "nationalId.reveal")) return;
  const now = Date.now();
  const mine = users.get(user.id) ?? { checked: new Map<string, number>(), loggedAt: 0 };
  users.set(user.id, mine);
  for (const [h, at] of mine.checked) if (now - at >= HOUR_MS) mine.checked.delete(h);
  // Counted before any await: parallel requests can't slip past. The same number again (correcting another field) is free.
  if (mine.checked.has(hash)) return;
  if (mine.checked.size < MAX_PER_HOUR) return void mine.checked.set(hash, now);
  if (now - mine.loggedAt >= HOUR_MS) {
    mine.loggedAt = now;
    await logAudit({ actorId: user.id, action: "nationalId.check.limited", entityType: "Member", summary: "تجاوز الحد الأقصى لمراجعة الأرقام القومية في الاستمارة" });
  }
  throw new FieldError("nationalId", LIMITED);
}

/** A new member was added with this number: normal work, not a guess. */
export function releaseNationalIdCheck(user: SessionUser, hash: string): void {
  users.get(user.id)?.checked.delete(hash);
}

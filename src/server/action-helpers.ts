import "server-only";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import type { Permission, SessionUser } from "@/lib/permissions";
import { getCurrentUser, requirePermission } from "./auth";
import { fail, ok, SESSION_ENDED, UserFacingError, type ActionResult } from "./result";

const UNEXPECTED = "حدث خطأ غير متوقع. حاول مرة أخرى.";

/**
 * Standard server-action body:
 * 0. no session any more: say it, so an open form or dialog keeps what was typed;
 * 1. permission check FIRST and outside the try (its redirect must not be swallowed);
 * 2. run the work;
 * 3. expected problems → Arabic message; unexpected ones → generic message, logged without data (SPEC §13).
 */
export async function runAction<T>(
  permission: Permission,
  work: (user: SessionUser) => Promise<T>,
  successMessage?: string,
): Promise<ActionResult<T>> {
  if (!(await getCurrentUser())) return { ok: false, ...SESSION_ENDED };
  const user = await requirePermission(permission);
  try {
    return ok(await work(user), successMessage);
  } catch (e) {
    return toFailure(e);
  }
}

export function toFailure(e: unknown): ActionResult<never> {
  if (e instanceof UserFacingError) return fail(e.message);
  if (e instanceof ZodError) return fail(e.issues[0]?.message ?? "البيانات غير صحيحة");
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2002") return fail("القيمة مستخدمة بالفعل");
    if (e.code === "P2003") return fail("لا يمكن تنفيذ العملية لأن العنصر مرتبط ببيانات أخرى");
    if (e.code === "P2025") return fail("العنصر غير موجود");
    console.error(`[action] database error ${e.code}`);
    return fail(UNEXPECTED);
  }
  // Only the error class name: messages could contain data.
  console.error(`[action] unexpected ${e instanceof Error ? e.name : typeof e}`);
  return fail(UNEXPECTED);
}

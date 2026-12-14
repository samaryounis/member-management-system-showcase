"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createUserSchema, updateUserSchema, userFormToObject } from "@/lib/validation/users";
import { runAction, toFailure } from "../action-helpers";
import { getCurrentUser, requirePermission } from "../auth";
import { SESSION_ENDED, type ActionResult } from "../result";
import { createUser, endUserSessions, resetUserPassword, unlockUser, updateUser } from "./service";

export type UserFormState =
  | { status: "idle" }
  | { status: "error"; error: string; fieldErrors?: Record<string, string> }
  | { status: "created"; userId: string; tempPassword: string }
  | { status: "saved"; sessionsEnded: number };

function fieldErrorsOf(e: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of e.issues) out[String(issue.path[0] ?? "form")] ??= issue.message;
  return out;
}

export async function createUserAction(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  if (!(await getCurrentUser())) return { status: "error", error: SESSION_ENDED.error };
  const actor = await requirePermission("users.manage");
  const parsed = createUserSchema.safeParse(userFormToObject(formData));
  if (!parsed.success) return { status: "error", error: "راجع البيانات المدخلة", fieldErrors: fieldErrorsOf(parsed.error) };
  try {
    const { id, tempPassword } = await createUser(actor, parsed.data);
    revalidatePath("/users");
    return { status: "created", userId: id, tempPassword };
  } catch (e) {
    const f = toFailure(e);
    return { status: "error", error: f.ok ? "" : f.error };
  }
}

export async function updateUserAction(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  if (!(await getCurrentUser())) return { status: "error", error: SESSION_ENDED.error };
  const actor = await requirePermission("users.manage");
  const parsed = updateUserSchema.safeParse(userFormToObject(formData));
  if (!parsed.success) return { status: "error", error: "راجع البيانات المدخلة", fieldErrors: fieldErrorsOf(parsed.error) };
  try {
    const { sessionsEnded } = await updateUser(actor, parsed.data);
    revalidatePath("/users");
    revalidatePath(`/users/${parsed.data.id}`);
    return { status: "saved", sessionsEnded };
  } catch (e) {
    const f = toFailure(e);
    return { status: "error", error: f.ok ? "" : f.error };
  }
}

const idSchema = z.string().min(1).max(40);

export async function resetUserPasswordAction(id: string): Promise<ActionResult<{ tempPassword: string }>> {
  return runAction("users.manage", async (actor) => {
    const r = await resetUserPassword(actor, idSchema.parse(id));
    revalidatePath(`/users/${id}`);
    revalidatePath("/users");
    return r;
  });
}

export async function endUserSessionsAction(id: string): Promise<ActionResult<number>> {
  return runAction("users.manage", async (actor) => {
    const n = await endUserSessions(actor, idSchema.parse(id));
    revalidatePath(`/users/${id}`);
    revalidatePath("/users");
    return n;
  });
}

export async function unlockUserAction(id: string): Promise<ActionResult> {
  return runAction("users.manage", async (actor) => {
    await unlockUser(actor, idSchema.parse(id));
    revalidatePath(`/users/${id}`);
    revalidatePath("/users");
  }, "تم إلغاء الإيقاف");
}

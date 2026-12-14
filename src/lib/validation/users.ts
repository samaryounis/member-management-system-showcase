/**
 * User accounts (SPEC §11). Shared by the user form (client) and the actions (server).
 */
import { z } from "zod";
import { ROLES } from "../permissions";
import { usernameSchema } from "./auth";

const checkbox = z
  .union([z.literal("on"), z.literal("true"), z.literal(""), z.boolean(), z.null()])
  .optional()
  .transform((v) => v === "on" || v === "true" || v === true);

const userFields = {
  fullName: z
    .string()
    .transform((v) => v.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(3, "الاسم قصير جدًا").max(80, "الاسم طويل جدًا")),
  role: z.enum(ROLES, { message: "اختر الصلاحية" }),
  isActive: checkbox,
  canExport: checkbox,
  allCenters: checkbox,
  centerIds: z.array(z.coerce.number().int().positive()).max(50).default([]),
};

export const createUserSchema = z.object({ username: usernameSchema, ...userFields });
export const updateUserSchema = z.object({ id: z.string().min(1).max(40), ...userFields });

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

/** Read the user form's FormData into a plain object for the schemas above. */
export function userFormToObject(formData: FormData): Record<string, unknown> {
  return {
    id: formData.get("id") ?? undefined,
    username: formData.get("username") ?? undefined,
    fullName: formData.get("fullName") ?? "",
    role: formData.get("role") ?? "",
    isActive: formData.get("isActive"),
    canExport: formData.get("canExport"),
    allCenters: formData.get("allCenters"),
    centerIds: formData.getAll("centerIds"),
  };
}

/**
 * Flags that don't apply to a role are normalized so the stored data can't mislead:
 * Super Admin always sees all centers and can export; only Org Admin uses the canExport flag.
 */
export function normalizeRoleFlags<T extends { role: (typeof ROLES)[number]; canExport: boolean; allCenters: boolean; centerIds: number[] }>(
  input: T,
): T {
  if (input.role === "SUPER_ADMIN") return { ...input, canExport: true, allCenters: true, centerIds: [] };
  const canExport = input.role === "ORG_ADMIN" ? input.canExport : false;
  const centerIds = input.allCenters ? [] : [...new Set(input.centerIds)];
  return { ...input, canExport, centerIds };
}

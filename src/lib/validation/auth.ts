/**
 * Shared Zod schemas for login and passwords (SPEC §13). Used by the forms (client) and the actions (server).
 */
import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 10;
/** bcrypt only uses the first 72 bytes; longer passwords would be silently cut, so they are refused. */
export const PASSWORD_MAX_BYTES = 72;

export const PASSWORD_RULE_TEXT = `${PASSWORD_MIN_LENGTH} أحرف على الأقل، وتحتوي على حروف وأرقام. استخدم أرقامًا إنجليزية (123)`;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `كلمة المرور يجب أن تكون ${PASSWORD_MIN_LENGTH} أحرف على الأقل`)
  .refine((v) => new TextEncoder().encode(v).length <= PASSWORD_MAX_BYTES, "كلمة المرور طويلة جدًا")
  .refine((v) => /\p{L}/u.test(v), "كلمة المرور يجب أن تحتوي على حروف")
  .refine((v) => /\d/.test(v), "كلمة المرور يجب أن تحتوي على أرقام. استخدم أرقامًا إنجليزية (123)")
  .refine((v) => v.trim() === v, "كلمة المرور لا يجب أن تبدأ أو تنتهي بمسافة");

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "اسم المستخدم قصير جدًا")
  .max(40, "اسم المستخدم طويل جدًا")
  .regex(/^[a-z0-9._-]+$/, "اسم المستخدم: حروف إنجليزية وأرقام و . _ - فقط");

/** Login only checks shape/length: the real check is the password hash. Errors are never shown per field. */
export const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(40),
  password: z.string().min(1).max(200),
  next: z.string().max(300).optional(),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "أدخل كلمة المرور الحالية").max(200),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "كلمتا المرور غير متطابقتين",
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "كلمة المرور الجديدة يجب أن تختلف عن الحالية",
  });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

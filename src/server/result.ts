/** What a server action/service returns to the UI. Error texts are Arabic and never contain personal data. */
export type ActionResult<T = void> = { ok: true; data: T; message?: string } | { ok: false; error: string; link?: { href: string; label: string } };

export function ok<T = undefined>(data: T = undefined as T, message?: string): ActionResult<T> {
  return { ok: true, data, message };
}

export function fail(error: string): ActionResult<never> {
  return { ok: false, error };
}

/** The session is over: forms keep what was typed instead of going to /login. */
export const SESSION_ENDED = {
  error: "انتهت جلستك ولم يُحفظ شيء. سجّل الدخول في تبويب جديد، ثم ارجع إلى هنا وحاول مرة أخرى.",
  link: { href: "/login", label: "تسجيل الدخول" },
};

/** Thrown by services for expected, user-facing problems; turned into fail() by the actions. */
export class UserFacingError extends Error {}

/** A problem with one form field (shown under that field). `link`: e.g. the existing member for a duplicate. */
export class FieldError extends UserFacingError {
  constructor(
    readonly field: string,
    message: string,
    readonly link?: { href: string; label: string },
  ) {
    super(message);
  }
}

/** The record does not exist → pages show 404. */
export class NotFoundError extends UserFacingError {
  constructor(message = "العنصر غير موجود") {
    super(message);
  }
}

/** The record exists but is outside the user's scope → pages redirect to /forbidden. */
export class ForbiddenError extends UserFacingError {
  constructor(message = "ليس لديك صلاحية على هذا العضو") {
    super(message);
  }
}

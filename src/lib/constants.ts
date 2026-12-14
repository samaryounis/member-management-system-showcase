/**
 * App-wide constants. Pure values only: safe to import on the client and the server.
 */

/** The app is fixed to one governorate (SPEC §1). There is no governorate selection anywhere. */
export const GOVERNORATE_NAME = "أسيوط";

/** Shown in the header and on printed forms (SPEC §6, ARCHITECTURE Q10). */
export const PARTY_NAME = "المنظمة السياسية";

export const APP_TITLE = `نظام عضوية ${PARTY_NAME} — محافظة ${GOVERNORATE_NAME}`;

/**
 * Party brand files in public/brand/ (public, not sensitive). Sizes are the real pixel sizes of the files.
 * logo: full logo with the party name, transparent background, has black parts → only on white / light
 *       backgrounds, never on a dark one (SPEC §3). Used in the sidebar, login pages and (Phase 6) the printed member form.
 * icon: square, used as the browser tab icon.
 */
export const BRAND = {
  logo: { src: "/brand/logo.png", width: 510, height: 442 },
  emblem: { src: "/brand/logo-emblem.png", width: 264, height: 286 },
  icon: { src: "/brand/icon.png", width: 256, height: 256 },
  alt: `شعار ${PARTY_NAME}`,
} as const;

/**
 * The declaration (الإقرار) printed on the membership form — the party's official wording from the paper form.
 * {name} is replaced with the member's full name. Edit it here only.
 */
export const DECLARATION_TEXT =
  "أقر أنا {name} بإطلاعي التام على النظام الأساسي للحزب والتزامي بلائحته الداخلية والمتضمن شروط العضوية، " +
  "كما أقر بأن كافة البيانات المذكورة في هذه الاستمارة صحيحة وعلى مسؤوليتي الشخصية.";

// ---------------------------------------------------------------------------
// Party code (كود الحزب) — ARCHITECTURE Q11.
// Codes already exist and are typed by staff. The format is NOT final:
// change it HERE ONLY. Validation, quick search, CSV import and the seed all use these.
// Codes are stored as text, so leading zeros are kept ("048213").
// ---------------------------------------------------------------------------

/** A complete, valid party code (input is normalized to Latin digits first). */
export const PARTY_CODE_PATTERN = /^\d{6}$/;

/** A partial code typed into quick search → prefix match. Keep it shorter than a full code. */
export const PARTY_CODE_PREFIX_PATTERN = /^\d{3,5}$/;

/** Example shown in form placeholders and error messages. Must match PARTY_CODE_PATTERN. */
export const PARTY_CODE_EXAMPLE = "048213";

/** Arabic hint shown under the party code field and in validation errors. */
export const PARTY_CODE_HINT = `كود الحزب ٦ أرقام، مثال: ${PARTY_CODE_EXAMPLE}`;

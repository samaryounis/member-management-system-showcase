/**
 * Secretariats (الأمانات النوعية). Every secretariat exists at the governorate and at each center; the member's record
 * says which level (committeeCenterId NULL = the governorate) and their role. The level is information only: who may see
 * a member still depends on their own party center. Pure: used by pages, the print view, the change log and reports.
 */

/** Form / URL value for the governorate level (a center level is the center id). */
export const SECRETARIAT_GOVERNORATE = "gov";
/** How the governorate level is written. */
export const SECRETARIAT_GOVERNORATE_LABEL = "المحافظة";
/** Field label on the form, the member file and the print view. */
export const SECRETARIAT_LABEL = "الأمانة";

export interface SecretariatNames {
  name: string;
  /** Name at center level when it differs (أمانة المحافظة → أمانة المركز). */
  centerLevelName: string | null;
}

/** The secretariat's name at that level. */
export function secretariatName(s: SecretariatNames, centerName: string | null): string {
  return centerName !== null && s.centerLevelName ? s.centerLevelName : s.name;
}

/** The level as text: the center name, or «المحافظة». */
export function secretariatLevelText(centerName: string | null): string {
  return centerName ?? SECRETARIAT_GOVERNORATE_LABEL;
}

/**
 * «أمانة الشباب — ديروط», «أمانة الشباب — المحافظة». A secretariat whose name already says its level
 * (it has a center-level name) needs no «— المحافظة»: «أمانة المحافظة», «أمانة المركز — ديروط».
 */
export function secretariatLabel(s: SecretariatNames, centerName: string | null): string {
  if (centerName === null && s.centerLevelName) return s.name;
  return `${secretariatName(s, centerName)} — ${secretariatLevelText(centerName)}`;
}

/** The label with the role: «أمانة الشباب — ديروط (أمين مساعد)». */
export function secretariatWithRole(s: SecretariatNames, centerName: string | null, role: string | null): string {
  const label = secretariatLabel(s, centerName);
  return role ? `${label} (${role})` : label;
}

/** Both names for lists and settings: «أمانة المحافظة / أمانة المركز». */
export function secretariatBothNames(s: SecretariatNames): string {
  return s.centerLevelName ? `${s.name} / ${s.centerLevelName}` : s.name;
}

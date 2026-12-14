/**
 * Secretariat formation (تشكيل الأمانة, SPEC §7B): the LEADERSHIP of the secretariats whose level is one center (or
 * «المحافظة»), like the party's paper sheet. Pure: the page, the print view and the sheet import use it.
 *
 * Owner's rule (2026-12-12): أمانة المحافظة / أمانة المركز → its أمين أمانة («أمين المحافظة» / «أمين المركز»), every أمين
 * مساعد, every عضو هيئة مكتب (not عضو); أمانة التنظيم → its أمين أمانة only («أمين التنظيم»); each specialized secretariat
 * → its أمين أمانة only. Everyone else keeps their secretariat and role in the member file and is found by search.
 */
import { normalizeArabic } from "./arabic";
import { NO_CENTER_LABEL } from "./member-labels";
import { hasPermission, type SessionUser } from "./permissions";
import { SECRETARIAT_GOVERNORATE, secretariatName, type SecretariatNames } from "./secretariat";
import { firstValue } from "./url-values";

/** A formation is the secretariats of one level: a center, or the governorate. */
export type FormationLevel = { kind: "center"; centerId: number; centerName: string } | { kind: "governorate" };

/** «تشكيل أمانة مركز ديروط» / «تشكيل أمانة المحافظة». */
export function formationTitle(level: FormationLevel): string {
  return level.kind === "center" ? `تشكيل أمانة مركز ${level.centerName}` : "تشكيل أمانة المحافظة";
}

/**
 * The list entries the formation is built from (prisma/data/party-lists.ts), found by name after Arabic normalization.
 * If one is renamed in the settings, the formation says which name it misses instead of silently leaving people out.
 */
export const FORMATION_NAMES = {
  /** the general secretariat; at center level its name is «أمانة المركز» */
  general: "أمانة المحافظة",
  organization: "أمانة التنظيم",
  head: "أمين أمانة",
  assistant: "أمين مساعد",
  office: "عضو هيئة مكتب",
} as const;

const SECRETARIAT_WORD = "أمانة";

/**
 * الموقع التنظيمي of a role in a secretariat, as one phrase: «أمين أمانة» + «أمانة الشباب» → «أمين أمانة الشباب» (the word is
 * not doubled); «أمين مساعد» + «أمانة الشباب» → «أمين مساعد أمانة الشباب».
 */
export function formationSlotLabel(role: string, secretariat: string): string {
  if (role.endsWith(` ${SECRETARIAT_WORD}`) && secretariat.startsWith(`${SECRETARIAT_WORD} `)) {
    return `${role} ${secretariat.slice(SECRETARIAT_WORD.length + 1)}`;
  }
  return `${role} ${secretariat}`;
}

/** The head of the general secretariat or of التنظيم, as the sheet writes it: «أمين المركز», «أمين المحافظة», «أمين التنظيم». */
export function headTitle(secretariat: string): string {
  return `أمين ${secretariat.startsWith(`${SECRETARIAT_WORD} `) ? secretariat.slice(SECRETARIAT_WORD.length + 1) : secretariat}`;
}

export interface FormationSlot {
  /** `${committeeId}:${roleId}` */
  key: string;
  committeeId: number;
  roleId: number;
  /** الموقع التنظيمي */
  label: string;
  /** a slot for one person (every أمين أمانة): two or more get a warning */
  single: boolean;
}
export interface FormationPlanSecretariat {
  id: number;
  /** the name at this level («أمانة المركز» on a center page) */
  name: string;
  slots: FormationSlot[];
}
export interface FormationPlan {
  secretariats: FormationPlanSecretariat[];
  /** FORMATION_NAMES not found in the lists */
  missing: string[];
}

/**
 * The slots of a formation, in the secretariats list order: the general secretariat with its أمين, every أمين مساعد and
 * every عضو هيئة مكتب; every other secretariat with its أمين only. `committees` and `roles` in their list order.
 */
export function formationPlan(
  level: FormationLevel,
  committees: readonly ({ id: number } & SecretariatNames)[],
  roles: readonly { id: number; name: string }[],
): FormationPlan {
  const is = (name: string, wanted: string) => normalizeArabic(name) === normalizeArabic(wanted);
  const role = (wanted: string) => roles.find((r) => is(r.name, wanted));
  const head = role(FORMATION_NAMES.head);
  const assistant = role(FORMATION_NAMES.assistant);
  const office = role(FORMATION_NAMES.office);
  const general = committees.find((c) => is(c.name, FORMATION_NAMES.general));
  const organization = committees.find((c) => is(c.name, FORMATION_NAMES.organization));
  const missing = [
    [general, FORMATION_NAMES.general],
    [organization, FORMATION_NAMES.organization],
    [head, FORMATION_NAMES.head],
    [assistant, FORMATION_NAMES.assistant],
    [office, FORMATION_NAMES.office],
  ].flatMap(([found, name]) => (found ? [] : [name as string]));

  const centerName = level.kind === "center" ? level.centerName : null;
  const slot = (committeeId: number, r: { id: number }, label: string, single: boolean): FormationSlot => ({
    key: `${committeeId}:${r.id}`,
    committeeId,
    roleId: r.id,
    label,
    single,
  });
  const secretariats = committees.map((c): FormationPlanSecretariat => {
    const name = secretariatName(c, centerName);
    const slots: FormationSlot[] = [];
    const titled = c.id === general?.id || c.id === organization?.id;
    if (head) slots.push(slot(c.id, head, titled ? headTitle(name) : formationSlotLabel(head.name, name), true));
    if (c.id === general?.id) {
      if (assistant) slots.push(slot(c.id, assistant, assistant.name, false));
      if (office) slots.push(slot(c.id, office, office.name, false));
    }
    return { id: c.id, name, slots };
  });
  return { secretariats, missing };
}

/** The (secretariat, role) pairs of the plan, grouped by role: a short filter for the members query. */
export function formationSlotPairs(plan: FormationPlan): { roleId: number; committeeIds: number[] }[] {
  const byRole = new Map<number, number[]>();
  for (const s of plan.secretariats.flatMap((x) => x.slots)) byRole.set(s.roleId, [...(byRole.get(s.roleId) ?? []), s.committeeId]);
  return [...byRole].map(([roleId, committeeIds]) => ({ roleId, committeeIds }));
}

/** The placeholder of a member the viewer may not see (SPEC §7B): where they come from, nothing else. */
export function outOfScopeText(centerName: string | null): string {
  return `عضو من ${centerName === null ? NO_CENTER_LABEL : `مركز ${centerName}`} — خارج نطاق صلاحيتك`;
}

/** A slot with nobody. */
export const FORMATION_EMPTY_TEXT = "لم يُحدد";
/** The warning on a slot for one person that has two or more. */
export const FORMATION_DUPLICATE_TEXT = "أكثر من شخص لموقع واحد";

/**
 * Columns by role, as on the member file (SPEC §4, §7B): the national ID (masked) goes with the card section, so Read Only
 * gets neither it nor the phone; «إظهار» only with nationalId.reveal (audited per row like the member file).
 */
export function formationColumns(user: Pick<SessionUser, "role" | "canExport">) {
  return {
    nationalId: hasPermission(user, "member.viewIdCard"),
    phone: hasPermission(user, "member.viewPhone"),
    reveal: hasPermission(user, "nationalId.reveal"),
  };
}
export type FormationColumns = ReturnType<typeof formationColumns>;

/** Everyone else with a secretariat at this level: advanced search with the level filter (SPEC §7). */
export function formationSearchHref(level: FormationLevel): string {
  return `/search?run=1&comlvl=${level.kind === "center" ? level.centerId : SECRETARIAT_GOVERNORATE}`;
}

export interface FormationPrintParams {
  fullId?: string | string[];
  hideEmpty?: string | string[];
}

/**
 * The print view's two boxes (GET): «طباعة الرقم القومي كاملاً» (?fullId=1; the server still requires nationalId.reveal)
 * and «إخفاء الأمانات الفارغة» (?hideEmpty=1). Anything else means off.
 */
export function formationPrintOptions(sp: FormationPrintParams): { fullId: boolean; hideEmpty: boolean } {
  return { fullId: firstValue(sp.fullId) === "1", hideEmpty: firstValue(sp.hideEmpty) === "1" };
}

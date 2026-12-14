/**
 * Activities and attendance (SPEC §8): form rules, list filters in the URL, and the pasted party-code list.
 * Pure: client and server. The server always re-validates.
 */
import { z } from "zod";
import { cleanLine, toLatinDigits } from "../arabic";
import { PARTY_CODE_PATTERN } from "../constants";
import { addDaysUtc, parseIsoDate, toIsoDate, todayInCairo } from "../dates";
import type { IdOrNone, SearchParamsInput } from "./member-filters";

export const ACTIVITY_TYPES = ["CONFERENCE", "EVENT", "MEETING", "TRAINING", "SEMINAR", "CAMPAIGN", "OTHER"] as const;
export type ActivityTypeCode = (typeof ACTIVITY_TYPES)[number];
export const PARTICIPATION_ROLES = ["ATTENDEE", "SPEAKER", "ORGANIZER"] as const;
export type ParticipationRoleCode = (typeof PARTICIPATION_ROLES)[number];

/** Guards against typing mistakes in the year; future activities can be planned up to two years ahead. */
export const MIN_ACTIVITY_DATE = "2000-01-01";
export function maxActivityDate(): string {
  return toIsoDate(addDaysUtc(todayInCairo(), 730));
}

const optionalText = (max: number, label: string) =>
  z
    .string()
    .transform((v) => v.trim())
    .pipe(z.string().max(max, `${label}: النص طويل جدًا`))
    .transform((v) => v || null);

export const activitySchema = z.object({
  title: z
    .string()
    .transform(cleanLine)
    .pipe(z.string().min(3, "اكتب عنوان الفعالية (٣ أحرف على الأقل)").max(200, "العنوان طويل جدًا (٢٠٠ حرف كحد أقصى)")),
  type: z.enum(ACTIVITY_TYPES, { message: "اختر نوع الفعالية" }),
  date: z.string().transform((v, ctx) => {
    const d = parseIsoDate(v);
    if (!d) {
      ctx.addIssue({ code: "custom", message: "اكتب تاريخ الفعالية" });
      return z.NEVER;
    }
    if (v < MIN_ACTIVITY_DATE || v > maxActivityDate()) {
      ctx.addIssue({ code: "custom", message: "تاريخ الفعالية غير منطقي، راجع السنة" });
      return z.NEVER;
    }
    return d;
  }),
  /** null = governorate-wide */
  centerId: z.number({ message: "اختر المركز" }).int().positive().nullable(),
  place: optionalText(200, "المكان"),
  description: optionalText(2000, "الوصف"),
});
export type ActivityInput = z.input<typeof activitySchema>;
export type ActivityData = z.output<typeof activitySchema>;

export const recordIdSchema = z.string().min(1).max(40);
const role = z.enum(PARTICIPATION_ROLES, { message: "اختر الدور" });
export const addAttendeeSchema = z.object({ activityId: recordIdSchema, memberId: recordIdSchema, role });
/** Change the role of someone already registered: same fields. */
export const attendeeRoleSchema = addAttendeeSchema;
export const removeAttendeeSchema = z.object({ activityId: recordIdSchema, memberId: recordIdSchema });

/** Why attendance can't be added now (Arabic message), or null. Same text in the page and in the server's refusal. */
export function attendanceBlock(a: { date: Date; cancelledAt: Date | null }, today: Date = todayInCairo()): string | null {
  if (a.cancelledAt) return "الفعالية ملغاة: لا يمكن تسجيل حضور جديد";
  if (a.date > today) return "لم يحن موعد الفعالية بعد: يمكن تسجيل الحضور بداية من يوم الفعالية";
  return null;
}

// ------------------------------------------------------------------------------------------- bulk add

export const MAX_BULK_CODES = 1000;
export const bulkPreviewSchema = z.object({
  activityId: recordIdSchema,
  text: z.string().max(30_000, "القائمة طويلة جدًا"),
});
export const bulkConfirmSchema = bulkPreviewSchema.extend({ role });

export interface ParsedCodes {
  /** valid and unique, in the pasted order */
  codes: string[];
  /** entries that don't look like a party code (unique, shortened) */
  invalid: string[];
  /** how many repeated entries were ignored */
  repeated: number;
}

/** One code per line; commas, semicolons, tabs and spaces also separate (pasted from Excel or a message). */
export function parsePartyCodes(text: string): ParsedCodes {
  const entries = toLatinDigits(text)
    .replace(/[​-‏‪-‮⁦-⁩﻿]/g, "")
    .split(/[\s,;،؛]+/)
    .filter(Boolean);
  const codes = new Set<string>();
  const invalid = new Set<string>();
  let repeated = 0;
  for (const e of entries) {
    const target = PARTY_CODE_PATTERN.test(e) ? codes : invalid;
    const value = target === codes ? e : e.slice(0, 20);
    if (target.has(value)) repeated++;
    else target.add(value);
  }
  return { codes: [...codes], invalid: [...invalid], repeated };
}

// ------------------------------------------------------------------------------------------- URL filters

export interface ActivityListFilters {
  type?: ActivityTypeCode;
  /** "none" = governorate-wide */
  centerId?: IdOrNone;
  from?: Date;
  to?: Date;
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

/** Never throws: a broken value is ignored (like the member filters). */
export function parseActivityFilters(sp: SearchParamsInput): ActivityListFilters {
  const f: ActivityListFilters = {};
  const type = one(sp.type);
  if ((ACTIVITY_TYPES as readonly string[]).includes(type)) f.type = type as ActivityTypeCode;
  const center = one(sp.center);
  if (center === "none") f.centerId = "none";
  else if (/^[1-9]\d{0,8}$/.test(center)) f.centerId = Number(center);
  const from = parseIsoDate(one(sp.from));
  const to = parseIsoDate(one(sp.to));
  if (from) f.from = from;
  if (to) f.to = to;
  return f;
}

export function activityFiltersToParams(f: ActivityListFilters): Record<string, string> {
  return {
    ...(f.type ? { type: f.type } : {}),
    ...(f.centerId !== undefined ? { center: String(f.centerId) } : {}),
    ...(f.from ? { from: toIsoDate(f.from) } : {}),
    ...(f.to ? { to: toIsoDate(f.to) } : {}),
  };
}

export interface AttendeeFilters {
  /** name / code / phone / national ID, detected like the quick search */
  q?: string;
  role?: ParticipationRoleCode;
}
export function parseAttendeeFilters(sp: SearchParamsInput): AttendeeFilters {
  const f: AttendeeFilters = {};
  const q = one(sp.q).slice(0, 100);
  if (q) f.q = q;
  const r = one(sp.role);
  if ((PARTICIPATION_ROLES as readonly string[]).includes(r)) f.role = r as ParticipationRoleCode;
  return f;
}

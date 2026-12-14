/**
 * Egyptian national ID (الرقم القومي) — SPEC §5.1. Pure: safe on client (form preview) and server.
 *
 *   C YYMMDD GG SSSS X      (14 digits)
 *   C    century: 2 = 1900s, 3 = 2000s
 *   YYMMDD birth date (real date, not in the future)
 *   GG   governorate of birth registration
 *   SSSS serial; its last digit (13th digit of the ID) is odd for male, even for female
 *   X    check digit — not validated (algorithm not officially published; ARCHITECTURE Q7)
 */
import { toLatinDigits } from "./arabic";
import { makeDate, todayInCairo, yearsBetween } from "./dates";

export type Gender = "MALE" | "FEMALE";

export const GOVERNORATE_CODES: Readonly<Record<string, string>> = {
  "01": "القاهرة",
  "02": "الإسكندرية",
  "03": "بورسعيد",
  "04": "السويس",
  "11": "دمياط",
  "12": "الدقهلية",
  "13": "الشرقية",
  "14": "القليوبية",
  "15": "كفر الشيخ",
  "16": "الغربية",
  "17": "المنوفية",
  "18": "البحيرة",
  "19": "الإسماعيلية",
  "21": "الجيزة",
  "22": "بني سويف",
  "23": "الفيوم",
  "24": "المنيا",
  "25": "أسيوط",
  "26": "سوهاج",
  "27": "قنا",
  "28": "أسوان",
  "29": "الأقصر",
  "31": "البحر الأحمر",
  "32": "الوادي الجديد",
  "33": "مطروح",
  "34": "شمال سيناء",
  "35": "جنوب سيناء",
  "88": "خارج الجمهورية",
};

export const ASYUT_GOVERNORATE_CODE = "25";

export type NationalIdError = "FORMAT" | "CENTURY" | "DATE" | "FUTURE" | "GOVERNORATE";

export const NATIONAL_ID_ERROR_MESSAGES: Readonly<Record<NationalIdError, string>> = {
  FORMAT: "الرقم القومي يجب أن يكون ١٤ رقمًا",
  CENTURY: "الرقم القومي غير صحيح: أول رقم يجب أن يكون ٢ أو ٣",
  DATE: "الرقم القومي غير صحيح: تاريخ الميلاد غير موجود",
  FUTURE: "الرقم القومي غير صحيح: تاريخ الميلاد في المستقبل",
  GOVERNORATE: "الرقم القومي غير صحيح: كود المحافظة غير معروف",
};

export interface ParsedNationalId {
  /** 14 Latin digits */
  value: string;
  birthDate: Date;
  gender: Gender;
  governorateCode: string;
  governorateName: string;
}

export type ParseResult = { ok: true; id: ParsedNationalId } | { ok: false; error: NationalIdError };

/** Arabic digits → Latin; spaces, dashes and invisible marks removed. */
export function normalizeNationalId(input: string): string {
  return toLatinDigits(input).replace(/[\s\-​-‏‪-‮]/g, "");
}

/** Validate and decode a national ID. `today` is injectable for tests (default: today in Cairo). */
export function parseNationalId(input: string, today: Date = todayInCairo()): ParseResult {
  const value = normalizeNationalId(input);
  if (!/^\d{14}$/.test(value)) return { ok: false, error: "FORMAT" };

  const centuryDigit = value[0];
  const century = centuryDigit === "2" ? 1900 : centuryDigit === "3" ? 2000 : null;
  if (century === null) return { ok: false, error: "CENTURY" };

  const birthDate = makeDate(
    century + Number(value.slice(1, 3)),
    Number(value.slice(3, 5)),
    Number(value.slice(5, 7)),
  );
  if (!birthDate) return { ok: false, error: "DATE" };
  if (birthDate.getTime() > today.getTime()) return { ok: false, error: "FUTURE" };

  const governorateCode = value.slice(7, 9);
  const governorateName = GOVERNORATE_CODES[governorateCode];
  if (!governorateName) return { ok: false, error: "GOVERNORATE" };

  const genderDigit = Number(value[12]);
  const gender: Gender = genderDigit % 2 === 1 ? "MALE" : "FEMALE";

  return { ok: true, id: { value, birthDate, gender, governorateCode, governorateName } };
}

export const MIN_MEMBER_AGE = 18;

/** SPEC §5.1: the member must be at least 18 on the join date. */
export function isOldEnoughAt(birthDate: Date, onDate: Date, minAge: number = MIN_MEMBER_AGE): boolean {
  return yearsBetween(birthDate, onDate) >= minAge;
}

const MASK = "*******";

/** "29801012512345" → "2980*******345" (SPEC §6 format: first 4 + 7 stars + last 3). */
export function maskNationalId(fullId: string): string {
  const v = normalizeNationalId(fullId);
  if (v.length !== 14) return "**************";
  return v.slice(0, 4) + MASK + v.slice(11);
}

/**
 * Same mask built WITHOUT decrypting (ARCHITECTURE §5): the first 4 digits come from the stored
 * birth date (century digit + YY + first month digit), the last 3 from `nationalIdLast4`.
 */
export function maskFromParts(birthDate: Date, last4: string): string {
  const year = birthDate.getUTCFullYear();
  const century = year >= 2000 ? "3" : "2";
  const yy = String(year % 100).padStart(2, "0");
  const mm = String(birthDate.getUTCMonth() + 1).padStart(2, "0");
  return century + yy + mm[0] + MASK + last4.slice(1);
}

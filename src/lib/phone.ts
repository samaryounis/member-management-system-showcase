/**
 * Egyptian mobile numbers (SPEC §5): 01[0125] + 8 digits = 11 digits.
 * Pure: safe on client and server.
 */
import { toLatinDigits } from "./arabic";

export const EGYPT_MOBILE_PATTERN = /^01[0125]\d{8}$/;

/**
 * Normalize what staff type: Arabic digits → Latin, drop spaces/dashes/dots/brackets,
 * and turn the international forms +20 / 0020 / 20 into the local leading 0.
 * Returns the cleaned string (which may still be invalid — check with isValidEgyptianMobile).
 */
export function normalizePhone(input: string): string {
  let p = toLatinDigits(input).replace(/[\s\-.()​-‏‪-‮]/g, "");
  if (p.startsWith("+20")) p = "0" + p.slice(3);
  else if (p.startsWith("0020")) p = "0" + p.slice(4);
  else if (p.startsWith("20") && p.length === 12) p = "0" + p.slice(2);
  return p;
}

export function isValidEgyptianMobile(input: string): boolean {
  return EGYPT_MOBILE_PATTERN.test(normalizePhone(input));
}

/** Arabic name of the network, for display only (prefix-based; numbers can be ported). */
export function mobileNetwork(phone: string): string | null {
  const p = normalizePhone(phone);
  if (!EGYPT_MOBILE_PATTERN.test(p)) return null;
  return { "0": "فودافون", "1": "اتصالات", "2": "أورنج", "5": "وي" }[p[2]!] ?? null;
}

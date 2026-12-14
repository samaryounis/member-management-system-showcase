/**
 * Quick-search type detection (SPEC §7, ARCHITECTURE §6). Pure: unit-tested, safe on client and server.
 *
 * Order, after Arabic-Indic → Latin digits and removing spaces / dashes from digit-only input:
 *   14 digits → national ID · 11 digits starting 01 → phone · PARTY_CODE_PATTERN → party code ·
 *   3–5 digits → party code prefix · anything else → name (every word must match).
 */
import { searchTokens, toLatinDigits } from "./arabic";
import { PARTY_CODE_PATTERN } from "./constants";

export type DetectedQuery =
  | { kind: "empty" }
  | { kind: "nationalId"; value: string }
  | { kind: "phone"; value: string }
  | { kind: "partyCode"; value: string }
  | { kind: "partyCodePrefix"; value: string }
  | { kind: "name"; tokens: string[] }
  /** Digits that fit no rule (e.g. 1–2 or 7–10 digits): matches nothing rather than guessing. */
  | { kind: "unknownDigits" };

export const MAX_QUERY_LENGTH = 100;

/** What the user may type in the free-text search boxes. */
export function searchBoxLabel(canPhone: boolean, canNationalId: boolean): string {
  const parts = ["الاسم", "كود الحزب", ...(canPhone ? ["الموبايل"] : []), ...(canNationalId ? ["الرقم القومي"] : [])];
  return `${parts.slice(0, -1).join("، ")} أو ${parts.at(-1)}`;
}

const DIGITS_ONLY = /^[\d\s\-+.()\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]+$/;
const SEPARATORS = /\D/g;

export function detectQuery(input: string): DetectedQuery {
  const text = toLatinDigits(input).slice(0, MAX_QUERY_LENGTH).trim();
  if (!text) return { kind: "empty" };
  // "+20 101 234 5678", "(0101) 234.5678", "2900115 2599133": digits with separators only. Numbers copied from a phone
  // or WhatsApp also carry invisible direction marks.
  if (DIGITS_ONLY.test(text)) {
    // +20 / 0020 country code. Checked before the national ID: 0020 + 10 digits is also 14 digits long.
    const digits = text.replace(SEPARATORS, "").replace(/^(?:00)?20(1[0125]\d{8})$/, "0$1");
    if (/^\d{14}$/.test(digits)) return { kind: "nationalId", value: digits };
    if (/^01\d{9}$/.test(digits)) return { kind: "phone", value: digits };
    if (PARTY_CODE_PATTERN.test(digits)) return { kind: "partyCode", value: digits };
    if (/^\d{3,5}$/.test(digits)) return { kind: "partyCodePrefix", value: digits };
    return { kind: "unknownDigits" };
  }
  if (PARTY_CODE_PATTERN.test(text)) return { kind: "partyCode", value: text };
  const tokens = searchTokens(text);
  return tokens.length ? { kind: "name", tokens } : { kind: "empty" };
}

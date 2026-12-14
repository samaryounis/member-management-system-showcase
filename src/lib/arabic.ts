/**
 * Arabic text helpers (SPEC §7 "Arabic matching rules"). Pure functions: safe on client and server.
 */

const ARABIC_INDIC_ZERO = 0x0660; // ٠
const PERSIAN_ZERO = 0x06f0; // ۰ (also typed on some keyboards)

/** ٠١٢٣٤٥٦٧٨٩ and ۰۱۲۳۴۵۶۷۸۹ → 0123456789. Other characters are kept. */
export function toLatinDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => {
    const code = ch.charCodeAt(0);
    const base = code >= PERSIAN_ZERO ? PERSIAN_ZERO : ARABIC_INDIC_ZERO;
    return String(code - base);
  });
}

// Harakat, shadda, sukun, superscript alef, Quranic marks.
const DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭ]/g;
const TATWEEL = /ـ/g;
// Zero-width and direction marks that sneak in from copy/paste.
const INVISIBLES = /[​-‏‪-‮⁦-⁩﻿]/g;

/**
 * Clean one line of typed or pasted text WITHOUT changing its letters: invisible direction marks (phones and WhatsApp put
 * them around names and numbers) and characters PostgreSQL refuses (NUL, half an emoji) are removed; spaces are tidied.
 * The joiners U+200C / U+200D stay: some emoji are built with them.
 */
export function cleanLine(input: string): string {
  return input
    .replace(/[​‎‏‪-‮⁦-⁩﻿]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Cs}]/gu, "")
    .trim();
}

/** The same for a text box with several lines: line breaks are kept, at most one empty line in a row. */
export function cleanLines(input: string): string {
  const lines = input.replace(/\r\n?/g, "\n").split("\n").map(cleanLine);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** A person's name: also without tatweel («محـــمد») and joiners, which are decoration, not letters. */
export function cleanName(input: string): string {
  return cleanLine(input.replace(/[ـ‌‍]/g, ""));
}

const LETTER_MAP: Record<string, string> = {
  "أ": "ا",
  "إ": "ا",
  "آ": "ا",
  "ٱ": "ا",
  "ى": "ي",
  "ة": "ه",
  "ؤ": "و",
  "ئ": "ي",
};
const LETTER_RE = new RegExp(`[${Object.keys(LETTER_MAP).join("")}]`, "g");

/**
 * Normalized form used for storage (`Member.nameNormalized`, `Village.nameNormalized`) and for queries.
 * Removes diacritics, tatweel and invisible marks; unifies alef/ya/ta-marbuta/hamza forms;
 * converts Arabic digits; lowercases Latin; collapses spaces; trims.
 */
export function normalizeArabic(input: string): string {
  return toLatinDigits(input)
    .normalize("NFC")
    .replace(INVISIBLES, "")
    .replace(DIACRITICS, "")
    .replace(TATWEEL, "")
    .replace(LETTER_RE, (ch) => LETTER_MAP[ch] ?? ch)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Stripped from search text: characters with a special meaning in SQL LIKE patterns (SPEC §7), and the ones PostgreSQL
 * refuses (NUL; half an emoji, left when the text is cut at its maximum length).
 */
const LIKE_SPECIALS = /[%_\\\p{Cc}\p{Cs}]/gu;

/** Max words used from one search box, so a pasted paragraph can't create a huge query. */
export const MAX_SEARCH_TOKENS = 6;

/**
 * Split a search query into normalized words. Every returned token must match (AND).
 * Duplicates and empty words are removed.
 */
export function searchTokens(query: string): string[] {
  const words = normalizeArabic(query.replace(LIKE_SPECIALS, " ")).split(" ").filter(Boolean);
  return [...new Set(words)].slice(0, MAX_SEARCH_TOKENS);
}

/** «عبد الله» / «ابو زيد» are one name written as two words. (The SQL in relevance.ts joins stored names the same way.) */
const COMPOUND = /(^| )(عبد|ابو) (?=\S)/g;

/**
 * The typed words for RANKING: like searchTokens, but in the typed order, repeats kept («محمد محمد» = son and father)
 * and compound names joined.
 */
export function nameWords(query: string): string[] {
  const text = normalizeArabic(query.replace(LIKE_SPECIALS, " ")).replace(COMPOUND, "$1$2");
  return text.split(" ").filter(Boolean).slice(0, MAX_SEARCH_TOKENS);
}

/**
 * Spellings of one search word: «عبدالله» also finds names stored as «عبد الله».
 * (The other direction already works: «عبد» and «الله» are both inside «عبدالله».)
 */
export function tokenSpellings(token: string): string[] {
  const m = /^(عبد|ابو)(\S{3,})$/.exec(token);
  return m ? [token, `${m[1]} ${m[2]}`] : [token];
}

/** Number of words in a name after normalization (SPEC §5: full name needs at least 3). */
export function countWords(input: string): number {
  const n = normalizeArabic(input);
  return n === "" ? 0 : n.split(" ").length;
}

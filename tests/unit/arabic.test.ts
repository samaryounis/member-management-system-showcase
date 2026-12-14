import { test } from "node:test";
import assert from "node:assert/strict";
import { countWords, MAX_SEARCH_TOKENS, normalizeArabic, searchTokens, toLatinDigits } from "../../src/lib/arabic";

test("alef forms → ا", () => {
  assert.equal(normalizeArabic("أحمد"), "احمد");
  assert.equal(normalizeArabic("إبراهيم"), "ابراهيم");
  assert.equal(normalizeArabic("آمال"), "امال");
  assert.equal(normalizeArabic("ٱلله"), "الله");
});

test("ى → ي, ة → ه, ؤ → و, ئ → ي", () => {
  assert.equal(normalizeArabic("مصطفى"), "مصطفي");
  assert.equal(normalizeArabic("فاطمة"), "فاطمه");
  assert.equal(normalizeArabic("مؤمن"), "مومن");
  assert.equal(normalizeArabic("هانئ"), "هاني");
});

test("diacritics, tatweel and invisible marks are removed", () => {
  assert.equal(normalizeArabic("مُحَمَّدٌ"), "محمد");
  assert.equal(normalizeArabic("عـــلـي"), "علي");
  assert.equal(normalizeArabic("‏محمد‎"), "محمد");
});

test("spaces collapse and trim; Latin lowercased", () => {
  assert.equal(normalizeArabic("  أحمد   محمد \t علي  "), "احمد محمد علي");
  assert.equal(normalizeArabic("Ahmed  ALI"), "ahmed ali");
});

test("Arabic-Indic and Persian digits → Latin", () => {
  assert.equal(toLatinDigits("٠١٢٣٤٥٦٧٨٩"), "0123456789");
  assert.equal(toLatinDigits("۰۱۲۳۴۵۶۷۸۹"), "0123456789");
  assert.equal(toLatinDigits("كود ٠٤٨٢١٣"), "كود 048213");
  assert.equal(normalizeArabic("قرية ١"), "قريه 1");
});

test("same name typed differently normalizes the same", () => {
  const variants = ["أحمد إبراهيم عبدالله", "احمد ابراهيم عبدالله", "أَحْمَد  إبراهيم عبدالله"];
  const set = new Set(variants.map(normalizeArabic));
  assert.equal(set.size, 1);
});

test("searchTokens: normalized, LIKE specials stripped, deduped, capped", () => {
  assert.deepEqual(searchTokens("أحمد محمد"), ["احمد", "محمد"]);
  assert.deepEqual(searchTokens("أحمد% _محمد\\"), ["احمد", "محمد"]);
  assert.deepEqual(searchTokens("علي علي"), ["علي"]);
  assert.deepEqual(searchTokens("   "), []);
  assert.deepEqual(searchTokens("احمد\u0000محمد \ud83d"), ["احمد", "محمد"], "NUL and half an emoji: PostgreSQL refuses them");
  assert.deepEqual(searchTokens("%_\\"), []);
  assert.equal(searchTokens("ا ب ت ث ج ح خ د ذ").length, MAX_SEARCH_TOKENS);
});

test("countWords", () => {
  assert.equal(countWords("أحمد محمد علي"), 3);
  assert.equal(countWords("  أحمد  "), 1);
  assert.equal(countWords(""), 0);
});

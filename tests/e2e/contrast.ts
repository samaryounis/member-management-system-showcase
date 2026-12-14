/**
 * WCAG AA text contrast in a real browser, for the browser suites (dark mode, owner's request 2026-12-13).
 *
 * Every visible text (text nodes, SVG text such as chart labels, the selected option of a select, typed values) is compared
 * with the background behind it: the element's own and its ancestors' background colours, semi-transparent ones blended
 * in, over the page. Needed: 4.5:1, or 3:1 for large text (24px, or 18.66px bold). Not checked, as WCAG allows: disabled
 * controls, and text over a picture. A string, not a function: page.evaluate gets the script as written (tsx would add
 * helpers the page does not have).
 */
export interface ContrastIssue {
  text: string;
  ratio: number;
  need: number;
  fg: string;
  bg: string;
}

export const CONTRAST_SCRIPT = String.raw`(() => {
  const parse = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c || "");
    if (!m) return null;
    const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const over = (top, bottom) => [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1);
  const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const hex = (c) => "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const page = parse(getComputedStyle(document.body).backgroundColor) || [255, 255, 255, 1];
  const backdrop = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage && s.backgroundImage !== "none") return null; // a picture behind the text
      const c = parse(s.backgroundColor);
      if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; }
    }
    let bg = page[3] >= 1 ? page : over(page, [255, 255, 255, 1]);
    for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    return bg;
  };
  const opacity = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
  const inactive = (el) => !!el.closest(":disabled, [disabled], [aria-disabled=true], [data-disabled]");
  const seen = new Set();
  const issues = [];
  const test = (el, text) => {
    if (!text || inactive(el)) return;
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return; // screen-reader-only text
    const s = getComputedStyle(el);
    let fg = parse(el instanceof SVGElement ? s.fill : s.color);
    const bg = backdrop(el);
    if (!fg || !bg) return;
    fg = over([fg[0], fg[1], fg[2], fg[3] * opacity(el)], bg);
    const size = parseFloat(s.fontSize), bold = Number(s.fontWeight) >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    const got = ratio(fg, bg);
    const key = text.slice(0, 40) + hex(fg) + hex(bg);
    if (got + 0.005 < need && !seen.has(key)) {
      seen.add(key);
      issues.push({ text: text.slice(0, 40), ratio: Math.round(got * 100) / 100, need, fg: hex(fg), bg: hex(bg) });
    }
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.textContent.trim();
    let el = n.parentElement;
    if (!text || !el || el.closest("script, style, noscript, template")) continue;
    if (el.tagName === "OPTION") { if (!el.selected) continue; el = el.closest("select"); if (!el) continue; }
    test(el, text);
  }
  for (const el of document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=color]):not([type=range]), textarea")) {
    test(el, String(el.value || "").trim());
  }
  return issues;
})()`;

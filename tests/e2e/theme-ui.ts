/**
 * Light / dark / follow the system (owner's request, 2026-12-13) in a real browser. Needs a running server with the seeded
 * dev database and Chrome; read-only (it opens one dialog and closes it):
 *
 *   E2E_BASE_URL=http://localhost:3100 npm run test:e2e:theme [-- <screenshot dir>]
 *
 * The toggle and where the choice is kept; no flash of the wrong theme while a page loads, and no CSP refusal (the script
 * carries the nonce); menus, a dialog, the phone drawer and the charts in dark; WCAG AA text contrast in light mode too
 * (every page in dark: test:e2e:pages); print is always light: every element of every print sheet has the same colours
 * whatever the choice, on screen and in print.
 */
import { join } from "node:path";
import { chromium, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "playwright";
import { THEME_STORAGE_KEY } from "../../src/lib/theme";
import { db } from "../../src/server/db";
import { CONTRAST_SCRIPT, type ContrastIssue } from "./contrast";

const BASE = (process.env.E2E_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const SHOTS = process.argv[2];
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail.slice(0, 600)})`}`);
}
const shot = async (page: Page, name: string) => void (SHOTS && (await page.screenshot({ path: join(SHOTS, `${name}.png`) })));

const isDark = (page: Page) => page.evaluate("document.documentElement.classList.contains('dark')") as Promise<boolean>;
const stored = (page: Page) => page.evaluate(`localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})`) as Promise<string | null>;
// waitForFunction gets functions, not strings: a string is compiled in the page, which the CSP (no unsafe-eval) refuses.
/** Waits for the class (timer polling: a background tab draws no frames). */
const becomes = (page: Page, dark: boolean) =>
  page.waitForFunction((want) => document.documentElement.classList.contains("dark") === want, dark, { polling: 100, timeout: 5000 }).then(() => true, () => false);
/** Menus and dialogs fade in: contrast is measured once nothing moves. */
const settle = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"), undefined, { polling: 50, timeout: 5000 });
const lowContrast = async (page: Page) =>
  (await settle(page), (await page.evaluate(CONTRAST_SCRIPT)) as ContrastIssue[]).map((i) => `«${i.text}» ${i.ratio}:1, needs ${i.need} (${i.fg} on ${i.bg})`);

/** Every visible element's colours, in document order: what must not change between the themes. */
const COLOURS = (root: string) => `(() => {
  const root = document.querySelector(${JSON.stringify(root)});
  if (!root) return null;
  return [root, ...root.querySelectorAll("*")].filter((e) => e.checkVisibility()).map((e) => {
    const s = getComputedStyle(e);
    return [e.tagName, s.color, s.backgroundColor, s.borderTopColor, s.borderBottomColor, s.borderRightColor, s.fill, s.stroke, s.boxShadow].join("|");
  });
})()`;

/** Records every animation frame while the page loads: was there content, was the page dark, the body's colour. */
const FRAME_PROBE = `(() => {
  window.__frames = [];
  window.__csp = [];
  document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI));
  const tick = () => {
    const b = document.body;
    window.__frames.push([!!(b && b.firstElementChild), document.documentElement.classList.contains("dark"), b ? getComputedStyle(b).backgroundColor : ""]);
    if (window.__frames.length < 1000 && document.readyState !== "complete") requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})()`;

async function main() {
  const adminName = process.env.SEED_ADMIN_USERNAME || "admin";
  const member = await db.member.findFirstOrThrow({ where: { center: { name: "ديروط" }, partyUnitId: { not: null } }, orderBy: { id: "asc" } });
  const browser: Browser = await chromium.launch({ channel: "chrome" });
  try {
    // One login; every context below reuses its cookie, with or without a stored choice.
    const login = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const lp = await login.newPage();
    await lp.goto(`${BASE}/login`);
    await lp.fill("#username", adminName);
    await lp.fill("#password", process.env.SEED_ADMIN_PASSWORD ?? "");
    await Promise.all([lp.waitForURL((u) => !u.pathname.startsWith("/login")), lp.click("button[type=submit]")]);
    const { cookies } = await login.storageState();
    await login.close();
    const context = (choice: string | null, options: BrowserContextOptions = {}, signedIn = true): Promise<BrowserContext> =>
      browser.newContext({
        viewport: { width: 1366, height: 900 },
        colorScheme: "light",
        ...options,
        storageState: { cookies: signedIn ? cookies : [], origins: choice ? [{ origin: BASE, localStorage: [{ name: THEME_STORAGE_KEY, value: choice }] }] : [] },
      });

    // --- the contrast check itself finds what it must (else "every text meets AA" would prove nothing)
    {
      const ctx = await context("light");
      const page = await ctx.newPage();
      await page.goto(`${BASE}/account`, { waitUntil: "networkidle" });
      await page.evaluate(`document.body.insertAdjacentHTML("beforeend", '<div id="ct" style="background:#fff;padding:8px">' +
        '<p style="color:#949494">bad small</p><p style="color:#767676">good small</p>' +
        '<p style="color:#949494;font-size:24px">good large</p><p style="color:#aaaaaa;font-size:24px">bad large</p>' +
        '<div style="background:rgba(0,0,0,0.6)"><span style="color:#333">bad on a veil</span></div>' +
        '<p style="color:#949494" disabled aria-disabled="true">disabled is exempt</p></div>')`);
      const found = ((await page.evaluate(CONTRAST_SCRIPT)) as ContrastIssue[]).map((i) => i.text).filter((t) => /bad|good|exempt/.test(t));
      check("the contrast check finds the three bad pairs and only those", found.sort().join() === "bad large,bad on a veil,bad small", found.join());
      await ctx.close();
    }

    // --- the toggle; the choice per browser
    {
      const ctx = await context(null);
      const a = await ctx.newPage();
      await a.goto(`${BASE}/`, { waitUntil: "networkidle" });
      const toggle = a.locator("[data-theme-toggle]");
      check("default: follows the system (a light device → light), the button says so", !(await isDark(a)) && (await toggle.getAttribute("aria-label")) === "المظهر: حسب الجهاز" && (await stored(a)) === null);
      const b = await ctx.newPage();
      await b.goto(`${BASE}/members`, { waitUntil: "networkidle" });
      await toggle.click();
      const items = await a.locator("[data-theme-choice]").allTextContents();
      check("the menu: فاتح، داكن، حسب الجهاز", items.map((t) => t.trim()).join("،") === "فاتح،داكن،حسب الجهاز", items.join());
      check("the open menu meets WCAG AA (light)", (await lowContrast(a)).length === 0, (await lowContrast(a)).join("; "));
      await a.locator("[data-theme-choice=dark]").click();
      await becomes(a, true);
      check("«داكن»: dark at once, kept in this browser", (await isDark(a)) && (await stored(a)) === "dark" && (await toggle.getAttribute("aria-label")) === "المظهر: داكن");
      const otherTab = await becomes(b, true);
      check("another open tab turns dark too, without reloading", otherTab);
      await a.reload({ waitUntil: "networkidle" });
      const c = await ctx.newPage();
      await c.goto(`${BASE}/browse`, { waitUntil: "networkidle" });
      check("after a reload and in a new tab: still dark", (await isDark(a)) && (await isDark(c)));
      check("dark: the page and its controls use the dark colour scheme", (await a.evaluate("getComputedStyle(document.documentElement).colorScheme")) === "dark");

      await toggle.click();
      await a.locator("[data-theme-choice=system]").click();
      await becomes(a, false);
      check("«حسب الجهاز»: the choice is removed, a light device → light", !(await isDark(a)) && (await stored(a)) === null);
      // A media change reaches the page in its next frame; headless Chrome draws none on its own here, so one is asked for
      // (a real change of the system theme redraws the page).
      const frame = () => a.evaluate("new Promise((r) => requestAnimationFrame(() => r(null)))");
      await a.bringToFront();
      await a.emulateMedia({ colorScheme: "dark" });
      await frame();
      const live = await becomes(a, true);
      await a.emulateMedia({ colorScheme: "light" });
      await frame();
      const back = await becomes(a, false);
      check("«حسب الجهاز»: follows the device when it changes, with the page open", live && back, `to dark ${live}, back to light ${back}`);
      await ctx.close();

      const darkDevice = await context(null, { colorScheme: "dark" });
      const d = await darkDevice.newPage();
      await d.goto(`${BASE}/`, { waitUntil: "networkidle" });
      const wasDark = await isDark(d);
      await d.locator("[data-theme-toggle]").click();
      await d.locator("[data-theme-choice=light]").click();
      await d.reload({ waitUntil: "networkidle" });
      check("a dark device: dark by default; «فاتح» keeps it light, also after a reload", wasDark && !(await isDark(d)) && (await stored(d)) === "light");
      await darkDevice.close();
    }

    // --- no flash of the wrong theme, and the inline script runs under the CSP (its nonce)
    for (const [choice, scheme, want] of [["dark", "light", true], ["light", "dark", false], [null, "dark", true]] as const) {
      const ctx = await context(choice, { colorScheme: scheme });
      await ctx.addInitScript(FRAME_PROBE);
      const page = await ctx.newPage();
      const wrong: string[] = [], csp: string[] = [];
      let frames = 0;
      for (const path of ["/", `/members/${member.id}`, "/browse"]) {
        const res = await page.goto(BASE + path, { waitUntil: "load" });
        const seen = (await page.evaluate("window.__frames")) as [boolean, boolean, string][];
        frames += seen.length;
        seen.filter(([content, dark]) => content && dark !== want).forEach(() => wrong.push(path));
        const nonce = /'nonce-([^']+)'/.exec(res?.headers()["content-security-policy"] ?? "")?.[1];
        const scripts = (await page.evaluate(
          "[...document.head.querySelectorAll('script:not([src])')].filter((s) => s.textContent.includes('prefers-color-scheme')).map((s) => s.nonce)",
        )) as string[];
        if (!nonce || scripts.length !== 1 || scripts[0] !== nonce) csp.push(`${path}: ${scripts.length} script(s), nonce ${scripts[0] === nonce ? "same" : "different"}`);
        csp.push(...((await page.evaluate("window.__csp")) as string[]).map((v) => `${path}: ${v}`));
      }
      const label = `${choice ?? "no choice"} on a ${scheme} device`;
      check(`no flash (${label}): every frame drawn while loading is already ${want ? "dark" : "light"}`, frames > 0 && wrong.length === 0, `${frames} frames; wrong: ${[...new Set(wrong)].join()}`);
      check(`CSP (${label}): one theme script, with this request's nonce, nothing refused`, csp.length === 0, csp.join("; "));
      await ctx.close();
    }

    // --- the logo: on a white badge in dark mode (login page and sidebar), as it is in light mode
    {
      const logoBg = (page: Page) => page.locator("[data-brand-logo]").first().evaluate((e) => getComputedStyle(e).backgroundColor);
      const out = await context("dark", {}, false);
      const p = await out.newPage();
      await p.goto(`${BASE}/login`, { waitUntil: "networkidle" });
      const loginDark = (await isDark(p)) && (await logoBg(p)) === "rgb(255, 255, 255)";
      check("login page in dark: dark, the logo on a white badge, AA contrast", loginDark && (await lowContrast(p)).length === 0, (await lowContrast(p)).join("; "));
      await shot(p, "theme-login-dark");
      await out.close();
      const light = await context("light");
      const lpg = await light.newPage();
      await lpg.goto(`${BASE}/`, { waitUntil: "networkidle" });
      check("light mode: the logo as before, no badge", (await logoBg(lpg)) === "rgba(0, 0, 0, 0)");
      await light.close();
    }

    // --- dark: menus, a dialog, the phone drawer, the charts
    {
      const ctx = await context("dark");
      const page = await ctx.newPage();
      await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
      const marks = (await page.evaluate(`(() => {
        const parse = (c) => (/rgba?\\(([^)]+)\\)/.exec(c) || [, ""])[1].split(/[\\s,\\/]+/).filter(Boolean).map(Number);
        const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
        const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
        const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        const card = (e) => { for (; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.length && (c[3] ?? 1) === 1) return c; } return [255, 255, 255]; };
        const out = [];
        for (const s of document.querySelectorAll("[data-slice] > span:first-child")) out.push(["slice " + s.parentElement.dataset.slice, ratio(parse(getComputedStyle(s).backgroundColor), card(s.parentElement))]);
        for (const p of document.querySelectorAll(".recharts-area-curve")) out.push(["area line", ratio(parse(getComputedStyle(p).stroke), card(p.parentElement))]);
        return out;
      })()`)) as [string, number][];
      const weak = marks.filter(([, r]) => r < 3).map(([n, r]) => `${n} ${r.toFixed(2)}:1`);
      check("dark charts: every slice and line is at least 3:1 on its card", marks.length >= 3 && weak.length === 0, weak.join("; ") || `${marks.length} marks`);
      await shot(page, "theme-dashboard-dark");

      await page.locator("[data-theme-toggle]").click();
      await page.locator("[data-theme-choice]").first().waitFor();
      check("dark: the theme menu meets WCAG AA", (await lowContrast(page)).length === 0, (await lowContrast(page)).join("; "));
      await shot(page, "theme-menu-dark");
      await page.keyboard.press("Escape");

      await page.goto(`${BASE}/members/${member.id}`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "تسجيل طلب تصحيح" }).click();
      await page.getByRole("dialog").waitFor();
      check("dark: a dialog (طلب تصحيح) meets WCAG AA", (await lowContrast(page)).length === 0, (await lowContrast(page)).join("; "));
      await shot(page, "theme-dialog-dark");
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });

      const phone = await (await context("dark", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
      await phone.goto(`${BASE}/members`, { waitUntil: "networkidle" });
      await phone.getByRole("button", { name: "فتح القائمة" }).click();
      await phone.getByRole("dialog").waitFor();
      check("dark 390px: the menu drawer meets WCAG AA, the logo on its badge", (await lowContrast(phone)).length === 0 && (await phone.locator("[role=dialog] [data-brand-logo]").evaluate((e) => getComputedStyle(e).backgroundColor)) === "rgb(255, 255, 255)", (await lowContrast(phone)).join("; "));
      await shot(phone, "theme-drawer-dark-390");
      await phone.context().close();
      await ctx.close();
    }

    // --- light mode keeps WCAG AA on the main pages (dark mode on every page: test:e2e:pages)
    {
      const ctx = await context("light");
      const page = await ctx.newPage();
      const low: string[] = [];
      for (const path of ["/", "/members", "/search?run=1", "/browse", `/browse/${member.centerId}`, `/members/${member.id}`, "/members/new", "/activities", "/reports", "/import", `/browse/${member.centerId}/formation`, "/users", "/audit", "/corrections", "/settings/committees"]) {
        await page.goto(BASE + path, { waitUntil: "networkidle" });
        low.push(...(await lowContrast(page)).map((i) => `${path}: ${i}`));
      }
      check("light mode: every text on the main pages meets WCAG AA", low.length === 0, low.join("; "));
      await ctx.close();
    }

    // --- print is always light: the same colours on every element, whatever the choice
    {
      const light = await (await context("light")).newPage();
      const dark = await (await context("dark")).newPage();
      const sheets: [string, string][] = [
        [`/members/${member.id}/print`, "[data-print-form]"],
        [`/browse/${member.centerId}/${member.partyUnitId}/print`, "[data-print-list]"],
        [`/browse/${member.centerId}/members/print`, "[data-print-list]"],
        [`/browse/${member.centerId}/formation/print`, "[data-formation-print]"],
        ["/browse/governorate/formation/print", "[data-formation-print]"],
        ["/reports", "main"],
      ];
      const screen: string[] = [], paper: string[] = [];
      for (const [path, sheet] of sheets) {
        for (const p of [light, dark]) {
          await p.emulateMedia({ media: "screen" });
          await p.goto(BASE + path, { waitUntil: "networkidle" });
        }
        if (path !== "/reports") {
          const [a, b] = [await light.evaluate(COLOURS(sheet)), await dark.evaluate(COLOURS(sheet))] as (string[] | null)[];
          if (!a?.length || JSON.stringify(a) !== JSON.stringify(b) || !(await isDark(dark))) screen.push(`${path}: ${a?.length ?? 0} vs ${b?.length ?? 0} elements`);
        }
        for (const p of [light, dark]) await p.emulateMedia({ media: "print" });
        const [a, b] = [await light.evaluate(COLOURS("body")), await dark.evaluate(COLOURS("body"))] as (string[] | null)[];
        const differs = (a ?? []).findIndex((x, i) => x !== b?.[i]);
        if (!a?.length || a.length !== b?.length || differs >= 0) paper.push(`${path}: ${differs >= 0 ? `${a![differs]} ≠ ${b![differs]}` : `${a?.length} vs ${b?.length}`}`);
        if (path.endsWith("/members/" + member.id + "/print")) await shot(dark, "theme-member-print-dark-choice-print-media");
      }
      check("print sheets on screen in dark mode: every element exactly as in light mode", screen.length === 0, screen.join("; "));
      check("printing in dark mode: the whole page exactly as printed in light mode (6 pages, reports included)", paper.length === 0, paper.join("; "));
      await light.context().close();
      await dark.context().close();
    }
  } finally {
    await browser.close();
    await db.$disconnect();
  }
  console.log(failures ? `${failures} THEME CHECK(S) FAILED` : "ALL THEME CHECKS PASSED");
  if (failures) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "failed");
  process.exitCode = 1;
});

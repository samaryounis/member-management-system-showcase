/**
 * Every page and API route, as every role, in a real browser (read-only). Needs a running server, the seeded dev database and Chrome:
 *
 *   E2E_BASE_URL=http://localhost:3100 npm run test:e2e:pages [-- <screenshot dir>]
 *
 * Checks: who may open what; phone width (390px) without sideways scroll; security headers; no request to another host;
 * no browser errors; Read Only never receives a phone number or a national ID. Then every page the role may open again in
 * dark mode, at 390px (a dark device, no choice stored) and at 1366px (the «داكن» choice stored, on a light device): the
 * page is dark, nothing scrolls sideways, no browser errors, and every text meets WCAG AA contrast (tests/e2e/contrast.ts).
 */
import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContextOptions } from "playwright";
import { hasPermission, seesAllCenters, type Permission, type Role } from "../../src/lib/permissions";
import { THEME_STORAGE_KEY } from "../../src/lib/theme";
import { db } from "../../src/server/db";
import { CONTRAST_SCRIPT, type ContrastIssue } from "./contrast";

const BASE = (process.env.E2E_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const OUT = process.argv[2];
let failures = 0;
function check(name: string, bad: string[]) {
  if (bad.length) failures++;
  console.log(`${bad.length ? "FAIL" : "PASS"}  ${name}${bad.length ? `\n      ${bad.slice(0, 12).join("\n      ")}` : ""}`);
}

/** Route files under src/app as "/members/[id]/edit". */
function routes(file: "page.tsx" | "route.ts"): string[] {
  return readdirSync("src/app", { recursive: true, encoding: "utf8" })
    .map((f) => f.replace(/\\/g, "/"))
    .filter((f) => f === file || f.endsWith(`/${file}`))
    .map((f) => `/${f.replace(/\([^)]+\)\//g, "").replace(/\/?(page\.tsx|route\.ts)$/, "")}`)
    .sort();
}

/** "allCenters": users who see all centers (the governorate formation, SPEC §7B). */
type Need = Permission | "login" | "allCenters";
const PAGES: Record<string, Need> = {
  "/": "dashboard.view", "/account": "login", "/activities": "activity.view", "/activities/[id]": "activity.view",
  "/activities/[id]/edit": "activity.manage", "/activities/new": "activity.manage", "/audit": "audit.view",
  "/browse": "member.view", "/browse/[centerId]": "member.view", "/browse/[centerId]/[villageId]": "member.view",
  "/browse/[centerId]/[villageId]/print": "member.view", "/browse/[centerId]/members": "member.view",
  "/browse/[centerId]/members/print": "member.view", "/browse/[centerId]/formation": "member.view", "/browse/[centerId]/formation/print": "member.view",
  "/browse/governorate/formation": "allCenters", "/browse/governorate/formation/print": "allCenters", "/change-password": "login", "/corrections": "correction.handle",
  "/import": "import.run", "/members": "member.view", "/members/[id]": "member.view", "/members/[id]/edit": "member.write",
  "/members/[id]/print": "member.view", "/members/new": "member.write", "/reports": "report.view", "/search": "member.view",
  "/settings/centers": "settings.manage", "/settings/committees": "settings.manage", "/settings/committee-roles": "settings.manage", "/settings/origins": "settings.manage",
  "/settings/positions": "settings.manage", "/settings/villages": "settings.manage", "/users": "users.manage",
  "/users/[id]": "users.manage", "/users/new": "users.manage",
};
const OPEN_PAGES = ["/login", "/forbidden"];
const APIS: Record<string, Permission> = {
  "/api/browse/export": "export.run", "/api/id-cards/[memberId]/[side]": "member.viewIdCardImages", "/api/import/template": "import.run",
  "/api/members/export": "export.run", "/api/photos/[memberId]": "member.view", "/api/search/quick": "member.view",
};

async function open(browser: Browser, username: string, password: string) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill("#username", username);
  await page.fill("#password", password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("button[type=submit]")]);
  return page;
}

/** The dark views: a dark device with no choice stored ("follow the system"), and the stored choice on a light device. */
const DARK_VIEWS: { name: string; options: BrowserContextOptions; stored: boolean }[] = [
  { name: "dark 390px (dark device)", options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: "dark" }, stored: false },
  { name: "dark 1366px (choice «داكن»)", options: { viewport: { width: 1366, height: 900 }, colorScheme: "light" }, stored: true },
];

async function main() {
  if (OUT) mkdirSync(OUT, { recursive: true });
  const unlisted = (found: string[], known: string[]) => [...found.filter((r) => !known.includes(r)), ...known.filter((r) => !found.includes(r))];
  check("this test knows every page and API route", [...unlisted(routes("page.tsx"), [...Object.keys(PAGES), ...OPEN_PAGES]), ...unlisted(routes("route.ts"), Object.keys(APIS))]);

  const demo = process.env.SEED_DEMO_PASSWORD ?? "";
  const adminName = process.env.SEED_ADMIN_USERNAME || "admin";
  const users: { username: string; password: string; role: Role; center: string }[] = [
    { username: adminName, password: process.env.SEED_ADMIN_PASSWORD ?? "", role: "SUPER_ADMIN", center: "ديروط" },
    { username: "org", password: demo, role: "ORG_ADMIN", center: "ديروط" },
    { username: "entry", password: demo, role: "DATA_ENTRY", center: "ديروط" },
    { username: "viewer", password: demo, role: "READ_ONLY", center: "منفلوط" },
  ];
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const u of users) {
      const member = await db.member.findFirstOrThrow({ where: { center: { name: u.center }, partyUnitId: { not: null } }, orderBy: { id: "asc" } });
      const activity = await db.activity.findFirstOrThrow({ where: { centerId: member.centerId }, orderBy: { id: "asc" } });
      const me = await db.user.findUniqueOrThrow({ where: { username: u.username } });
      const fill = (route: string) => {
        const id = route.startsWith("/members") ? member.id : route.startsWith("/activities") ? activity.id : me.id;
        const url = route.replace("[centerId]", String(member.centerId)).replace("[villageId]", String(member.partyUnitId)).replace("[memberId]", member.id).replace("[side]", "front").replace("[id]", id);
        return url === "/search" ? "/search?run=1" : url;
      };
      const page = await open(browser, u.username, u.password);
      const errors: string[] = [];
      const foreign: string[] = [];
      page.on("console", (m) => void (m.type() === "error" && errors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 200)}`)));
      page.on("pageerror", (e) => void errors.push(`${new URL(page.url()).pathname}: ${e.name}`));
      page.on("request", (r) => void (!/^(data|blob):/.test(r.url()) && new URL(r.url()).origin !== BASE && foreign.push(r.url())));

      const access: string[] = [], wide: string[] = [], headers: string[] = [], personal: string[] = [];
      for (const [route, need] of Object.entries(PAGES)) {
        const res = await page.goto(BASE + fill(route), { waitUntil: "networkidle" });
        const at = new URL(page.url()).pathname;
        const allowed = need === "login" || (need === "allCenters" ? seesAllCenters(me) : hasPermission(me, need));
        if (allowed ? at === "/forbidden" || res?.status() !== 200 : at !== "/forbidden") access.push(`${route}: ${res?.status()} at ${at}`);
        const h = res?.headers() ?? {};
        const csp = h["content-security-policy"] ?? "";
        if (!csp.includes("default-src 'self'") || !csp.includes("frame-ancestors 'none'") || csp.includes("unsafe-eval") || h["x-frame-options"] !== "DENY" || h["x-content-type-options"] !== "nosniff" || h["referrer-policy"] !== "no-referrer" || h["x-powered-by"] || !/no-store/.test(h["cache-control"] ?? "")) headers.push(route);
        if (!allowed) continue;
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (over > 0) wide.push(`${route}: ${over}px`);
        if (u.role === "READ_ONLY" && /(?<![\d.])(01[0125]\d{8}|[23]\d{13})(?!\d)/.test((await page.content()).replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c))))) personal.push(route);
        if (OUT && u.role === "SUPER_ADMIN") await page.screenshot({ path: path.join(OUT, `${route.replace(/[^a-zA-Z]+/g, "-").replace(/^-|-$/g, "") || "home"}.png`) });
      }
      check(`${u.username}: opens exactly the pages of the role`, access);
      check(`${u.username}: 390px, no page scrolls sideways`, wide);
      check(`${u.username}: security headers on every page`, headers);
      check(`${u.username}: no request to another host`, [...new Set(foreign)]);
      check(`${u.username}: no browser errors`, [...new Set(errors)]);
      if (u.role === "READ_ONLY") check("viewer: no phone or national ID in any page", personal);

      if (u.role === "SUPER_ADMIN") {
        const file = `/members/${member.id}`;
        const strange = [
          "/members?q=%00", `/members?q=${encodeURIComponent("ا".repeat(99) + "😀")}`, "/search?run=1&name=a%00b", "/api/search/quick?q=%00&activity=%00",
          "/api/photos/%00", "/api/id-cards/%00/front", "/members/%00", "/activities/%00", "/users/%00", `${file}?atype=toString`, `${file}?ayear=9999`,
          `${file}?atype=a&atype=b&ayear=1&ayear=2`, "/audit?from=1&from=2&to=1&to=2&page=1&page=2", "/audit?to=9999-12-31", "/login?next=a&next=b",
        ];
        const broken: string[] = [];
        for (const url of strange) {
          const status = (await page.request.get(BASE + url)).status();
          if (status >= 500) broken.push(`${url.slice(0, 60)}: ${status}`);
        }
        check("strange values in the address never cause a server error", broken);

        const slow: string[] = [];
        for (const url of [`/members/${member.id}`, "/members?q=احمد", "/search?run=1&name=محمد"]) {
          let worst = 0;
          for (let i = 0; i < 4; i++) {
            const t0 = performance.now();
            await (await page.request.get(BASE + url)).body();
            if (i) worst = Math.max(worst, performance.now() - t0); // the first one only warms up
          }
          if (worst >= 300) slow.push(`${url}: ${worst.toFixed(0)} ms`);
        }
        check("member file and search pages answer in under 300 ms", slow);
      }

      const apis: string[] = [];
      for (const [route, need] of Object.entries(APIS)) {
        // An export of one member is enough; the ID card image is asked for only where it must be refused (a view is audited).
        const allowed = hasPermission(me, need);
        if (allowed && route.includes("id-cards")) continue;
        const query = route === "/api/browse/export" ? `?center=${member.centerId}&unit=${member.partyUnitId}` : route === "/api/members/export" ? `?code=${member.partyCode ?? "000000"}` : route === "/api/search/quick" ? "?q=احمد" : "";
        const status = (await page.request.get(BASE + fill(route) + query)).status();
        if (allowed ? ![200, 404].includes(status) : status !== 403) apis.push(`${route}: ${status}`);
      }
      check(`${u.username}: API routes of the role only`, apis);

      // Dark mode, with this login (no second login: the same session cookie).
      const state = await page.context().storageState();
      for (const view of DARK_VIEWS) {
        const origins = view.stored ? [{ origin: BASE, localStorage: [{ name: THEME_STORAGE_KEY, value: "dark" }] }] : [];
        const dark = await browser.newContext({ ...view.options, storageState: { cookies: state.cookies, origins } });
        const p = await dark.newPage();
        const darkErrors: string[] = [], light: string[] = [], darkWide: string[] = [], low: string[] = [];
        p.on("console", (m) => void (m.type() === "error" && darkErrors.push(`${new URL(p.url()).pathname}: ${m.text().slice(0, 200)}`)));
        p.on("pageerror", (e) => void darkErrors.push(`${new URL(p.url()).pathname}: ${e.name}`));
        for (const [route, need] of Object.entries(PAGES)) {
          if (!(need === "login" || (need === "allCenters" ? seesAllCenters(me) : hasPermission(me, need)))) continue;
          await p.goto(BASE + fill(route), { waitUntil: "networkidle" });
          if (!(await p.evaluate("document.documentElement.classList.contains('dark')"))) light.push(route);
          const over = (await p.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")) as number;
          if (view.options.isMobile && over > 0) darkWide.push(`${route}: ${over}px`);
          for (const i of (await p.evaluate(CONTRAST_SCRIPT)) as ContrastIssue[]) low.push(`${route}: «${i.text}» ${i.ratio}:1, needs ${i.need} (${i.fg} on ${i.bg})`);
          if (OUT && u.role === "SUPER_ADMIN") await p.screenshot({ path: path.join(OUT, `dark-${view.options.viewport!.width}-${route.replace(/[^a-zA-Z]+/g, "-").replace(/^-|-$/g, "") || "home"}.png`) });
        }
        check(`${u.username}, ${view.name}: every page is dark`, light);
        if (view.options.isMobile) check(`${u.username}, ${view.name}: no page scrolls sideways`, darkWide);
        check(`${u.username}, ${view.name}: every text meets WCAG AA contrast`, low);
        check(`${u.username}, ${view.name}: no browser errors`, [...new Set(darkErrors)]);
        await dark.close();
      }
      await page.context().close();
    }

    const anon = await browser.newContext();
    const leaks: string[] = [];
    for (const cookie of ["", "sid=not-a-real-session"]) {
      for (const route of [...Object.keys(PAGES), ...Object.keys(APIS)]) {
        const res = await anon.request.get(BASE + route.replace(/\[[^\]]+\]/g, "1"), { maxRedirects: 0, headers: cookie ? { cookie } : {} });
        const ok = route.startsWith("/api/") ? res.status() === 401 : res.status() === 307 && (res.headers().location ?? "").includes("/login");
        if (!ok) leaks.push(`${route}${cookie && " (fake cookie)"}: ${res.status()}`);
      }
    }
    check("not logged in, or a made-up cookie: every page → /login, every API → 401", leaks);
  } finally {
    await browser.close();
    await db.$disconnect();
  }
  console.log(failures ? `${failures} PAGE CHECK(S) FAILED` : "ALL PAGE CHECKS PASSED");
  if (failures) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "failed");
  process.exitCode = 1;
});

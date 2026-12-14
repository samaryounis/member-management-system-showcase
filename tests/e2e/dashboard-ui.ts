/**
 * Phase 9 in a real browser, read-only: the dashboard and reports show the numbers of the dev database (direct SQL), each
 * role sees its own scope, links open the matching list, and the report prints.
 *
 *   E2E_BASE_URL=http://localhost:3100 npm run test:e2e:dashboard [-- <screenshot folder>]
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import { chromium, type Browser, type Page } from "playwright";
import { formatNumber } from "../../src/lib/format";

const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
const OUT = process.argv[2];
const prisma = new PrismaClient();
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
}
const shot = async (page: Page, name: string) => OUT && (await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true }));

async function login(browser: Browser, username: string, password: string, width = 1366): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 768 } })).newPage();
  page.on("pageerror", (e) => check("no script error in the page", false, e.name));
  page.on("console", (m) => m.type() === "error" && check("no error in the console", false, m.text().slice(0, 120)));
  await page.goto(`${BASE}/login`);
  await page.fill("#username", username);
  await page.fill("#password", password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("button[type=submit]")]);
  return page;
}
const open = (page: Page, p: string) => page.goto(BASE + p, { waitUntil: "networkidle" });
const num = async (page: Page, selector: string) => Number(await page.locator(selector).first().getAttribute("data-value"));
const count = async (where: Prisma.Sql) => (await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "Member" WHERE ${where}`)[0]!.n;
const pageScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
/** Text cut off inside a card (the lists and tables may scroll on purpose). */
const clipped = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll("main [data-stat], main [data-panel]")].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.getAttribute("data-stat") ?? e.getAttribute("data-panel")));
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function dashboard(page: Page, who: string, scope: Prisma.Sql) {
  await open(page, "/");
  await page.waitForSelector(".recharts-surface");
  check(`${who}: total = SQL`, (await num(page, '[data-stat="total"]')) === (await count(scope)));
  check(`${who}: active = SQL`, (await num(page, '[data-stat="active"]')) === (await count(Prisma.sql`${scope} AND "status" = 'ACTIVE'`)));
  const photo = await count(Prisma.sql`${scope} AND "photoPath" IS NULL`);
  check(`${who}: missing photo = SQL`, (await num(page, '[data-missing-item="photo"]')) === photo);
  check(`${who}: 4 cards, 2 charts, 3 lists`, (await page.locator("[data-stat]").count()) === 4 && (await page.locator("main svg.recharts-surface").count()) >= 2 && (await page.locator("[data-panel]").count()) === 5);
  check(`${who}: no page scroll at 1366×768`, (await pageScroll(page)) <= 0 && (await overflow(page)) <= 0, `${await pageScroll(page)}px`);
  check(`${who}: nothing cut off in a card`, (await clipped(page)).length === 0, (await clipped(page)).join());
  const hidden = await page.evaluate(() => [...document.querySelectorAll("main [data-panel] ul")].filter((e) => getComputedStyle(e).overflowY === "auto" && e.scrollHeight > e.clientHeight + 1).map((e) => `${e.closest("[data-panel]")!.getAttribute("data-panel")} ${e.scrollHeight}/${e.clientHeight}`));
  check(`${who}: all rows visible without scrolling inside a card`, hidden.length === 0, hidden.join());
  check(`${who}: at most 5 rows per list`, (await page.locator("[data-audit-entry]").count()) <= 5 && (await page.locator("[data-activity]").count()) <= 5);
  const main = await page.locator("main").innerText();
  check(`${who}: no phone or national ID on the page`, !/\b01[0125]\d{8}\b|\b[23]\d{13}\b/.test(main.replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)))));
  await shot(page, `dashboard-${who}`);
}

async function main() {
  if (OUT) mkdirSync(OUT, { recursive: true });
  const demo = process.env.SEED_DEMO_PASSWORD ?? "";
  const dairut = await prisma.center.findFirstOrThrow({ where: { name: "ديروط" } });
  const manfalut = await prisma.center.findFirstOrThrow({ where: { name: "منفلوط" } });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const admin = await login(browser, process.env.SEED_ADMIN_USERNAME || "admin", process.env.SEED_ADMIN_PASSWORD ?? "");
    await dashboard(admin, "admin", Prisma.sql`TRUE`);
    await admin.setViewportSize({ width: 1366, height: 633 });
    // The charts redraw a moment after a resize: up to 3 s to settle, then the same strict check.
    for (let i = 0; i < 30 && (await clipped(admin)).length; i++) await admin.waitForTimeout(100);
    await admin.waitForTimeout(300);
    check("1366×633 (browser bars on a 768 screen): no page scroll", (await pageScroll(admin)) <= 0 && (await clipped(admin)).length === 0, `${await pageScroll(admin)}px ${await clipped(admin)}`);
    await shot(admin, "dashboard-633");
    await admin.setViewportSize({ width: 1366, height: 768 });
    const growth = admin.locator('[data-panel="نمو العضوية"]');
    const donut = admin.locator('[data-panel="توزيع الأعضاء"]');
    await growth.locator(".recharts-surface").first().hover();
    check("tooltip on the growth chart", await growth.locator(".recharts-tooltip-wrapper >> text=عضو").first().waitFor({ timeout: 3000 }).then(() => true, () => false));
    const growthBox = (await growth.boundingBox())!;
    const donutBox = (await donut.boundingBox())!;
    check("growth on the left with about 2/3, donut on the right", growthBox.x < donutBox.x && growthBox.width / donutBox.width > 1.9);
    for (const [label, n] of [["٣ أشهر", 3], ["٦ أشهر", 6], ["١٢ شهرًا", 12]] as const) {
      await growth.getByRole("button", { name: label }).click();
      check(`growth: ${n} months`, (await growth.locator(".recharts-area-dot").count()) === n, String(await growth.locator(".recharts-area-dot").count()));
    }
    await growth.getByRole("button", { name: "عرض كجدول" }).click();
    const month = growth.locator("tr[data-key]").last();
    const key = (await month.getAttribute("data-key"))!;
    check("growth as a table = SQL", Number(await month.getAttribute("data-value")) === (await count(Prisma.sql`to_char("joinDate", 'YYYY-MM') = ${key}`)));
    check("growth as a table: still no page scroll", (await pageScroll(admin)) <= 0);
    await growth.getByRole("button", { name: "عرض كرسم" }).click();

    const slices = () => donut.locator("[data-slice]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-slice")!, Number(e.getAttribute("data-value"))] as const));
    const total = await count(Prisma.sql`TRUE`);
    const byCenter = await slices();
    check("donut by center: top 5 + أخرى = everybody", byCenter.length === 6 && byCenter[5]![0] === "other" && byCenter.reduce((n, x) => n + x[1], 0) === total);
    await donut.getByRole("button", { name: "الحالة المهنية" }).click();
    const jobs = await slices();
    check("donut by occupation = SQL", jobs.length === 5 && jobs[0]![1] === (await count(Prisma.sql`"occupationStatus" = 'EMPLOYED'`)));
    await shot(admin, "dashboard-occupation");
    await donut.getByRole("button", { name: "نشط وغير نشط" }).click();
    check("donut active / inactive = SQL", (await slices())[1]![1] === (await count(Prisma.sql`"status" = 'INACTIVE'`)));
    await donut.getByRole("button", { name: "حسب المركز" }).click();
    await donut.getByRole("button", { name: "عرض كجدول" }).click();
    check("donut as a table lists every center", (await donut.locator("tr[data-key]").count()) >= (await prisma.center.count()) && (await pageScroll(admin)) <= 0);
    await shot(admin, "dashboard-table");

    const photo = await num(admin, '[data-missing-item="photo"]');
    await admin.click('[data-missing-item="photo"] a');
    await admin.waitForURL((u) => u.pathname === "/search" && u.searchParams.get("missing") === "photo");
    await admin.waitForLoadState("networkidle");
    check("missing photo link → list with the same total", (await admin.locator("main").innerText()).includes(formatNumber(photo)));
    check("the filter shows what is applied", (await admin.locator("#missing").inputValue()) === "photo");
    await shot(admin, "search-missing");

    const entry = await login(browser, "entry", demo);
    await dashboard(entry, "entry", Prisma.sql`"centerId" = ${dairut.id}`);
    check("entry: the donut knows only their center", (await entry.locator("[data-slice]").evaluateAll((e) => e.map((x) => x.getAttribute("data-slice")).join())) === String(dairut.id));
    await open(entry, "/reports");
    check("entry: /reports → forbidden", new URL(entry.url()).pathname === "/forbidden");
    const viewer = await login(browser, "viewer", demo);
    await dashboard(viewer, "viewer", Prisma.sql`"centerId" = ${manfalut.id}`);
    await open(viewer, "/reports");
    check("viewer: /reports → forbidden", new URL(viewer.url()).pathname === "/forbidden");

    await open(admin, "/reports");
    check("report total = SQL", Number(await admin.locator("[data-report-total]").getAttribute("data-report-total")) === (await count(Prisma.sql`TRUE`)));
    await admin.locator("select[aria-label='مركز القرى']").selectOption(String(manfalut.id));
    await admin.waitForURL((u) => u.searchParams.get("vc") === String(manfalut.id));
    const none = await count(Prisma.sql`"centerId" = ${manfalut.id} AND "partyUnitId" IS NULL`);
    check(
      "reports: the center picker changes the villages",
      await admin.waitForSelector(`[data-report*="القرية"][data-report*="منفلوط"] [data-key="none"][data-value="${none}"]`, { timeout: 5000 }).then(() => true, () => false),
    );
    for (const t of ["حسب المركز", "المنصب", "القرية", "الفئات العمرية", "الفعاليات والحضور"]) check(`reports: ${t} has bars`, (await admin.locator(`[data-report*="${t}"] .bg-chart-1`).count()) > 0);
    await shot(admin, "reports");
    if (OUT) await admin.pdf({ path: path.join(OUT, "reports.pdf"), format: "A4", printBackground: true });
    await admin.fill("#from", "2026-01-01");
    await admin.selectOption("#center", String(dairut.id));
    await admin.click("main form button[type=submit]");
    await admin.waitForURL((u) => u.searchParams.get("from") === "2026-01-01");
    await admin.waitForLoadState("networkidle");
    check(
      "report with period and center = SQL",
      Number(await admin.locator("[data-report-total]").getAttribute("data-report-total")) === (await count(Prisma.sql`"centerId" = ${dairut.id} AND "joinDate" >= '2026-01-01'`)),
    );
    await admin.click("main form a[href='/reports']");
    await admin.waitForURL((u) => u.pathname === "/reports" && !u.search);
    await admin.waitForLoadState("networkidle");
    check("clear resets the form", (await admin.locator("#from").inputValue()) === "" && (await admin.locator("#center").inputValue()) === "");
    await admin.emulateMedia({ media: "print" });
    check("print: no menu, filters or buttons", !(await admin.locator("aside").first().isVisible()) && !(await admin.locator("main form").isVisible()));
    await shot(admin, "reports-print");

    const wide = await login(browser, "org", demo, 1920);
    await wide.setViewportSize({ width: 1920, height: 1080 });
    await open(wide, "/");
    check("1920×1080: no page scroll", (await pageScroll(wide)) <= 0);
    await shot(wide, "dashboard-1920");
    await wide.setViewportSize({ width: 1024, height: 768 });
    await open(wide, "/");
    check("1024 wide: stacked, no sideways scroll", (await overflow(wide)) <= 0 && (await clipped(wide)).length === 0);
    const phone = await login(browser, "org", demo, 390);
    for (const p of ["/", "/reports"]) {
      await open(phone, p);
      check(`phone ${p}: no sideways scroll`, (await overflow(phone)) <= 0, String(await overflow(phone)));
      await shot(phone, `phone-${p === "/" ? "dashboard" : "reports"}`);
    }
  } finally {
    await browser.close();
  }
  console.log(failures ? `${failures} FAILED` : "ALL DASHBOARD CHECKS PASSED");
  if (failures) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message.slice(0, 500) : "failed");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

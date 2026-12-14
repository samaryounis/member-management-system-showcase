/**
 * Search in a real browser (changes nothing; adds and removes its own audit rows): default order, clearing filters, and quick search + Enter.
 * Needs a running server with the seeded dev database and Chrome:
 *
 *   E2E_BASE_URL=http://localhost:3100 npm run test:e2e:search
 */
import { PrismaClient } from "@prisma/client";
import { chromium, type Browser, type Page } from "playwright";
import { normalizeArabic } from "../../src/lib/arabic";

const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
}
const firstNames = async (page: Page) =>
  (await page.locator("[data-member-row] a").allTextContents()).map((n) => normalizeArabic(n).split(" ")[0]);
const submit = (page: Page, form: string) =>
  Promise.all([page.waitForNavigation({ waitUntil: "networkidle" }), page.click(`${form} button[type=submit]`)]);

/** SPEC §7: Read Only can't search by national ID; Data Entry gets a clear message at the hourly limit. */
async function nationalIdRules(browser: Browser) {
  const prisma = new PrismaClient({ log: [], errorFormat: "minimal" });
  const open = async (username: string) => {
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
    await page.goto(`${BASE}/login`);
    await page.fill("#username", username);
    await page.fill("#password", process.env.SEED_DEMO_PASSWORD ?? "");
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("button[type=submit]")]);
    return page;
  };
  const NID = "29001152599993"; // synthetic, nobody has it
  const start = new Date();
  const entryId = (await prisma.user.findUniqueOrThrow({ where: { username: "entry" } })).id;
  try {
    const viewer = await open("viewer");
    await viewer.goto(`${BASE}/search`);
    const offered = [await viewer.locator("#nid").count(), (await viewer.locator("[data-quick-search]").getAttribute("placeholder"))?.includes("القومي")];
    check("Read Only: national ID is not offered in the search boxes", offered.join() === "0,false", offered.join());
    await viewer.locator("[data-quick-search]").fill(NID);
    await viewer.getByText("البحث بالرقم القومي غير متاح لصلاحيتك").waitFor();
    for (const url of [`/members?q=${NID}`, `/search?run=1&nid=${NID}`]) {
      await viewer.goto(BASE + url);
      check(`Read Only: ${url.split("?")[0]} by typed URL is refused with a message`, (await viewer.locator("main").innerText()).includes("غير متاح لصلاحيتك"));
    }

    const entry = await open("entry");
    const count = () => prisma.auditLog.count({ where: { actorId: entryId, action: "nationalId.search", createdAt: { gte: start } } });
    await entry.locator("[data-quick-search]").fill(NID);
    await entry.getByText("لا توجد نتائج").waitFor();
    await entry.locator("[data-quick-search]").press("Enter");
    await entry.waitForURL((u) => u.pathname === "/members");
    check("Data Entry: quick search + Enter is one audited search", (await count()) === 1, String(await count()));
    await prisma.auditLog.createMany({ data: Array.from({ length: 20 }, () => ({ actorId: entryId, action: "nationalId.search", entityType: "Member", summary: "E2E" })) });
    await entry.locator("[data-quick-search]").fill("29001152599973");
    await entry.getByText("وصلت إلى الحد الأقصى").first().waitFor();
    await entry.goto(`${BASE}/search?run=1&nid=29001152599953`);
    check("Data Entry: over the hourly limit → a clear message", (await entry.locator("main").innerText()).includes("وصلت إلى الحد الأقصى"));
  } finally {
    await prisma.auditLog.deleteMany({ where: { actorId: entryId, createdAt: { gte: start }, action: { startsWith: "nationalId.search" } } });
    await prisma.$disconnect();
  }
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
    await page.goto(`${BASE}/login`);
    await page.fill("#username", process.env.SEED_ADMIN_USERNAME || "admin");
    await page.fill("#password", process.env.SEED_ADMIN_PASSWORD ?? "");
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("button[type=submit]")]);

    // Typing in the form (not only opening a link) must give the relevance order.
    const sortText = () => page.locator("#sort option:checked").textContent();
    for (const { path, box, form } of [
      { path: "/members", box: "#q", form: "main form" },
      { path: "/search", box: "#name", form: "form[role=search]" },
      { path: "/browse/1/members", box: "main #name", form: "form[aria-label='تصفية داخل المجموعة']" },
    ]) {
      await page.goto(BASE + path, { waitUntil: "networkidle" });
      const before = await sortText();
      await page.fill(box, "احمد");
      await submit(page, form);
      const names = await firstNames(page);
      check(`${path}: typing «احمد» lists first name أحمد first`, names[0] === "احمد" && (await sortText()) === "الأقرب للبحث", names.slice(0, 5).join(", "));
      await page.selectOption("#sort", "joinDate");
      await submit(page, form);
      check(`${path}: a picked sort is kept`, new URL(page.url()).searchParams.get("sort") === "joinDate" && (await sortText())?.includes("الانضمام") === true);
      await page.selectOption("#status", "INACTIVE");
      await submit(page, form);
      await page.locator("a", { hasText: /^مسح/ }).first().click();
      await page.waitForURL((u) => u.search === "");
      await page.waitForFunction(() => (document.querySelector("#status") as HTMLSelectElement | null)?.value === "", null, { timeout: 5000 }).catch(() => undefined);
      const cleared = [await page.inputValue(box), await page.inputValue("#status"), await sortText()];
      check(`${path}: clearing the filters resets every field`, cleared.join("|") === `||${before}`, cleared.join("|"));
    }

    const quick = page.locator("[data-quick-search]");
    await quick.fill("شعبان");
    await page.waitForSelector("[data-quick-result]");
    const top = await page.locator("[data-quick-result] .font-medium").first().textContent();
    check("quick search «شعبان»: first result has that first name", normalizeArabic(top ?? "").startsWith("شعبان "), top ?? "");
    await quick.fill("احمد");
    await quick.press("Enter"); // before the new results arrive
    await page.waitForURL((u) => u.pathname.startsWith("/members"));
    const url = new URL(page.url());
    check("quick search: retype + Enter at once never opens a person from the previous search", url.pathname === "/members" && url.searchParams.get("q") === "احمد", url.pathname);
    await page.waitForLoadState("networkidle");
    await quick.fill("شعبان");
    await page.waitForFunction((t) => document.querySelector("[data-quick-result] .font-medium")?.textContent === t, top);
    const href = await page.locator("[data-quick-result]").first().getAttribute("href");
    await quick.press("Enter");
    await page.waitForURL((u) => u.pathname === href);
    check("quick search: Enter on loaded results opens the first one", true);
    await nationalIdRules(browser);
  } finally {
    await browser.close();
  }
  console.log(failures ? `${failures} SEARCH UI CHECK(S) FAILED` : "ALL SEARCH UI CHECKS PASSED");
  if (failures) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "failed");
  process.exitCode = 1;
});

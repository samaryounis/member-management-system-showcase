/**
 * Visual check of data tables in a real browser (Playwright driving the installed Chrome).
 *   npx tsx --env-file=.env tests/visual/tables.ts [outDir]     (VISUAL_BASE_URL defaults to http://localhost:3000)
 * Logs in as the seed admin (password from .env, never printed), screenshots each page at 1366px and 390px,
 * and measures whether every <th> sits over the cells of its column. Prints console errors seen on each page.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";

const BASE = (process.env.VISUAL_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const OUT = path.resolve(process.argv[2] ?? "visual-out");
const PAGES = (
  process.env.VISUAL_PAGES ??
  "/members,/users,/audit,/corrections?status=ALL,/settings/centers,/settings/villages,/settings/positions,/settings/committees,/settings/committee-roles,/settings/origins,/search?run=1&sort=name,/browse,@member"
).split(",");
const WIDTHS = [1366, 390];

/**
 * For each table: header vs first-row cell count; the largest misalignment (px) between each header and the content
 * of its column, measured according to the header's own alignment (start/right edge in RTL, center, or end/left edge);
 * headers whose text wraps; whether the table scrolls sideways inside its wrapper.
 * "Content" = the visible pieces only (text, buttons, icons, images, badges/pills), not full-width wrapper boxes.
 */
async function measure(page: Page) {
  return page.$$eval("table", (tables) =>
    tables.map((t) => {
      const box = (el: Element) => {
        const rects: DOMRect[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.textContent?.trim()) continue;
          const r = document.createRange();
          r.selectNodeContents(n);
          rects.push(...[...r.getClientRects()].filter((x) => x.width > 0));
        }
        // Boxed pieces count by their visible box (a badge's edge, not the text inside its padding).
        for (const e of el.querySelectorAll("button, img, svg, input, select, [class*='rounded']")) {
          if (e.parentElement?.closest("button, [class*='rounded']") && el.contains(e.parentElement.closest("button, [class*='rounded']"))) continue;
          const r = e.getBoundingClientRect();
          if (r.width > 0) rects.push(r);
        }
        if (!rects.length) return null;
        const left = Math.min(...rects.map((x) => x.left));
        const right = Math.max(...rects.map((x) => x.right));
        return { left, right, center: (left + right) / 2, lines: new Set(rects.map((x) => Math.round(x.top))).size };
      };
      const ths = [...t.querySelectorAll("thead tr:first-child > th")];
      const rows = [...t.querySelectorAll("tbody tr")].filter((r) => !r.querySelector("td[colspan]")).slice(0, 5);
      let maxGap = 0;
      let wrapped = 0;
      let sideDiff = 0; // centered columns: |space left of content − space right of content| inside the cell
      const aligns = new Set<string>();
      ths.forEach((th, i) => {
        const h = box(th);
        if (!h) return;
        if (h.lines > 1) wrapped++;
        const align = getComputedStyle(th).textAlign; // "start" | "center" | "end" | "right" | "left"
        aligns.add(align);
        for (const row of rows) {
          const td = row.querySelectorAll(":scope > td")[i];
          const c = td && box(td);
          if (!c) continue;
          const gap =
            align === "center" ? Math.abs(h.center - c.center)
            : align === "end" || align === "left" ? Math.abs(h.left - c.left)
            : Math.abs(h.right - c.right); // start/right in RTL
          maxGap = Math.max(maxGap, gap);
          if (align === "center") {
            const r = td.getBoundingClientRect();
            sideDiff = Math.max(sideDiff, Math.abs(c.left - r.left - (r.right - c.right)));
          }
        }
      });
      const wrapper = t.parentElement!;
      return {
        headers: ths.length,
        cells: rows[0]?.querySelectorAll(":scope > td").length ?? 0,
        maxGap: Math.round(maxGap),
        sideDiff: Math.round(sideDiff),
        wrapped,
        aligns: [...aligns].join("/"),
        scrolls: wrapper.scrollWidth > wrapper.clientWidth + 1,
      };
    }),
  );
}

async function main() {
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) throw new Error("SEED_ADMIN_PASSWORD missing in .env");
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const width of WIDTHS) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, locale: "ar-EG" });
      // tsx/esbuild wraps named functions with __name(); give the page a no-op so $eval callbacks run.
      await ctx.addInitScript("globalThis.__name = (f) => f");
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && errors.push(`${m.type()}: ${m.text().slice(0, Number(process.env.VISUAL_MSG_LEN ?? 300))}`));
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message.slice(0, 300)}`));

      await page.goto(`${BASE}/login`);
      await page.fill("#username", process.env.SEED_ADMIN_USERNAME || "admin");
      await page.fill("#password", password);
      await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click('button[type="submit"]')]);

      for (const entry of PAGES) {
        errors.length = 0;
        // "@member" = the file page of the first member on /members (has the activities / change-log tables).
        let p = entry;
        if (entry === "@member") {
          // First member (of the first page) whose file shows at least one table.
          await page.goto(`${BASE}/members`, { waitUntil: "networkidle" });
          const links = await page.$$eval("tbody tr a[href^='/members/']", (as: Element[]) => as.map((a) => a.getAttribute("href")!));
          for (const href of links) {
            await page.goto(BASE + href, { waitUntil: "networkidle" });
            p = href;
            if (await page.$("table")) break;
          }
        }
        await page.goto(BASE + p, { waitUntil: "networkidle" });
        const label = entry === "@member" ? "member-file" : p.replace(/[/?=&]+/g, "_").replace(/^_/, "");
        const file = path.join(OUT, `${label}-${width}.png`);
        // caret: "initial" — Playwright otherwise sets caret-color on inputs, which React then reports as a hydration mismatch.
        await page.screenshot({ path: file, fullPage: false, caret: "initial" });
        const tables = await measure(page);
        const overlay = await page.evaluate(() => {
          const portal = document.querySelector("nextjs-portal");
          return portal?.shadowRoot?.textContent?.replace(/\s+/g, " ").slice(0, 300) ?? null;
        });
        console.log(`${entry} @${width}px → ${path.basename(file)}`);
        for (const t of tables) console.log(`   table: ${t.headers} th / ${t.cells} td · header↔column misalignment max ${t.maxGap}px · wrapped headers ${t.wrapped} · header aligns ${t.aligns} ·${t.aligns.includes("center") ? ` centered content side-gap difference max ${t.sideDiff}px ·` : ""} scrolls sideways: ${t.scrolls ? "yes" : "no"}`);
        if (overlay) console.log(`   dev overlay: ${overlay}`);
        for (const e of errors) console.log(`   ${e}`);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
}

main().catch((e: unknown) => {
  console.error(`visual check failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
});

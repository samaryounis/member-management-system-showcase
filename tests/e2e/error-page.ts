/**
 * The Arabic error page. Starts its own copy of the built app on port 3102 with an unreachable database, so every page that
 * needs data fails; the real database is not touched. Needs a build and Chrome:
 *
 *   npm run test:e2e:error
 */
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const PORT = 3102;
const BASE = `http://localhost:${PORT}`;
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
}

async function main() {
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], {
    env: { ...process.env, DATABASE_URL: "postgresql://nobody:nothing@127.0.0.1:1/none?connect_timeout=2" },
    stdio: "ignore",
  });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (let i = 0; i < 60 && !(await fetch(`${BASE}/login`).then(() => true, () => false)); i++) await new Promise((r) => setTimeout(r, 500));
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.addCookies([{ name: "sid", value: "x".repeat(43), url: BASE }]);
    const page = await context.newPage();
    await page.goto(`${BASE}/members`);
    await page.locator("[data-error-view]").waitFor({ timeout: 20_000 });
    const text = await page.locator("body").innerText();
    check("an unexpected error shows the Arabic page", text.includes("حدث خطأ غير متوقع") && !/Application error|Internal Server Error/.test(text), text.slice(0, 200));
    check("no technical details on the page", !/prisma|postgres|127\.0\.0\.1|nobody/i.test(await page.content()));
    const [reload] = await Promise.all([page.waitForRequest((r) => r.isNavigationRequest()), page.getByRole("button", { name: "حاول مرة أخرى" }).click()]);
    check("«حاول مرة أخرى» loads the same page again", reload.url() === `${BASE}/members`, reload.url());
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(failures ? `${failures} ERROR PAGE CHECK(S) FAILED` : "ALL ERROR PAGE CHECKS PASSED");
  if (failures) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "failed");
  process.exitCode = 1;
});

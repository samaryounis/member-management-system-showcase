/**
 * The session ends, or the connection drops, while somebody fills the member form: nothing typed may be lost, and no write
 * action may run without a login. Needs a running server with the seeded dev database and Chrome; saves nothing:
 *
 *   E2E_BASE_URL=http://localhost:3100 npm run test:e2e:session
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = (process.env.E2E_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const login = async (p: typeof page) => {
      await p.fill("#username", "entry");
      await p.fill("#password", process.env.SEED_DEMO_PASSWORD ?? "");
      await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login")), p.click("button[type=submit]")]);
    };
    await page.goto(`${BASE}/login`);
    await page.fill("#username", "no-such-user");
    await page.fill("#password", "wrong-password");
    await page.click("button[type=submit]");
    await page.locator("form [role=alert]").waitFor();
    check("after a wrong password the username stays, the password is emptied", (await page.inputValue("#username")) === "no-such-user" && (await page.inputValue("#password")) === "");
    await login(page);
    await page.goto(`${BASE}/members/new`);
    await page.fill("#fullName", "تجربة انتهاء الجلسة");
    await page.fill("#notes", "نص طويل كتبه المستخدم");
    const save = page.getByRole("button", { name: "إضافة العضو" });
    const alert = page.locator("form [role=alert]");
    const kept = async () => (await page.inputValue("#fullName")) === "تجربة انتهاء الجلسة" && (await page.inputValue("#notes")) === "نص طويل كتبه المستخدم";

    await context.setOffline(true);
    await save.click();
    await alert.filter({ hasText: "تعذر الاتصال" }).waitFor();
    check("connection lost while saving: a message, nothing typed is lost", await kept());
    await context.setOffline(false);

    await context.clearCookies(); // what the browser does when the 8 hours are over
    await save.click();
    await alert.filter({ hasText: "انتهت جلستك" }).waitFor();
    check("session over while saving: a message, nothing typed is lost", await kept());

    const [tab] = await Promise.all([context.waitForEvent("page"), alert.getByRole("link", { name: "تسجيل الدخول" }).click()]);
    await login(tab);
    await save.click();
    await page.locator("#nationalId-error").waitFor(); // the normal validation again: the form works with the new session
    check("after logging in again in the new tab the same form works", await kept());

    // The same for a short form (as admin).
    const adminContext = await browser.newContext();
    const form = await adminContext.newPage();
    form.setDefaultTimeout(15_000);
    await form.goto(`${BASE}/login`);
    await form.fill("#username", process.env.SEED_ADMIN_USERNAME || "admin");
    await form.fill("#password", process.env.SEED_ADMIN_PASSWORD ?? "");
    await Promise.all([form.waitForURL((u) => !u.pathname.startsWith("/login")), form.click("button[type=submit]")]);
    await form.goto(`${BASE}/activities/new`);
    await form.fill("#title", "فعالية لن تُحفظ");
    await form.selectOption("#type", "EVENT");
    await form.fill("#date", "2026-01-01");
    await form.locator("#center").selectOption({ index: 1 });
    await form.fill("#description", "وصف طويل");
    const saveActivity = form.getByRole("button", { name: "إضافة الفعالية" });
    const problem = form.locator("form [role=alert]");
    const activityKept = async () => (await form.inputValue("#title")) === "فعالية لن تُحفظ" && (await form.inputValue("#description")) === "وصف طويل";
    await adminContext.setOffline(true);
    await saveActivity.click();
    await problem.filter({ hasText: "تعذر الاتصال" }).waitFor();
    check("activity form, connection lost: a message, nothing typed is lost", await activityKept());
    await adminContext.setOffline(false);
    await adminContext.clearCookies();
    await saveActivity.click();
    await problem.filter({ hasText: "انتهت جلستك" }).waitFor();
    check("activity form, session over: a message with a login link, nothing typed is lost", (await activityKept()) && (await problem.locator("a[href='/login'][target=_blank]").count()) === 1);

    const manifest = JSON.parse(readFileSync(path.join(process.env.NEXT_DIST_DIR || ".next", "server", "server-reference-manifest.json"), "utf8")) as { node: Record<string, { exportedName?: string }> };
    const anon = await browser.newContext();
    const open: string[] = [];
    let tried = 0;
    for (const [id, { exportedName = id }] of Object.entries(manifest.node)) {
      if (exportedName === "loginAction") continue;
      tried++;
      const res = await anon.request.post(`${BASE}/account`, { data: "[{},{}]", maxRedirects: 0, headers: { "Next-Action": id, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", origin: BASE } });
      const toLogin = (res.headers()["x-action-redirect"] ?? "").startsWith("/login");
      const told = (await res.text()).includes("انتهت جلستك"); // the form or dialog stays open with a message
      if (!toLogin && !told) open.push(`${exportedName}: ${res.status()}`);
    }
    check(`no write action works without a login (${tried} actions)`, open.length === 0 && tried > 20, open.join(", "));
    const plain = await anon.request.post(`${BASE}/members`, { maxRedirects: 0, headers: { "Next-Action": "0".repeat(42), origin: BASE } });
    check("a made-up action without a login shows no page", plain.status() !== 200, String(plain.status()));
  } finally {
    await browser.close();
  }
  console.log(failures ? `${failures} SESSION CHECK(S) FAILED` : "ALL SESSION CHECKS PASSED");
  if (failures) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "failed");
  process.exitCode = 1;
});

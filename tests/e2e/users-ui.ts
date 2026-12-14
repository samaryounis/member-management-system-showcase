/**
 * The user form in a real browser: nothing typed is lost after an error, and the form keeps showing what was saved (a second
 * save must not undo the first one). Needs a running server with the seeded dev database and Chrome:
 *
 *   E2E_BASE_URL=http://localhost:3100 npm run test:e2e:users
 *
 * Creates one user and deletes exactly that user at the end (the audit entries stay).
 */
import { chromium } from "playwright";
import { db } from "../../src/server/db";

const BASE = (process.env.E2E_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const USERNAME = `e2e-user-${Date.now()}`;
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
    page.setDefaultTimeout(15_000);
    await page.goto(`${BASE}/login`);
    await page.fill("#username", process.env.SEED_ADMIN_USERNAME || "admin");
    await page.fill("#password", process.env.SEED_ADMIN_PASSWORD ?? "");
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("button[type=submit]")]);

    const box = (label: string) => page.locator("label", { hasText: label }).locator("button[role=checkbox]");
    const state = async (label: string) => (await box(label).getAttribute("data-state")) === "checked";
    const [first, second] = (await db.center.findMany({ orderBy: { sortOrder: "asc" }, take: 2 })).map((c) => c.name) as [string, string];

    await page.goto(`${BASE}/users/new`);
    await page.fill("#fullName", "مستخدم اختبار آلي");
    await page.fill("#username", "x"); // too short
    await page.locator("#role").click();
    await page.getByRole("option", { name: "إدخال بيانات" }).click();
    await box(first).click();
    await page.getByRole("button", { name: "إنشاء المستخدم" }).click();
    await page.locator("#username-error").waitFor();
    const kept = [await page.inputValue("#fullName"), await page.inputValue("#username"), await page.locator("#role").innerText(), String(await state(first))];
    check("new user: after an error everything typed is still there", kept.join("|") === "مستخدم اختبار آلي|x|إدخال بيانات|true", kept.join("|"));

    await page.fill("#username", USERNAME);
    await page.getByRole("button", { name: "إنشاء المستخدم" }).click();
    await page.getByRole("link", { name: "فتح صفحة المستخدم" }).click();
    await page.waitForURL(/\/users\/(?!new)/);
    const load = () => db.user.findUniqueOrThrow({ where: { username: USERNAME }, include: { centers: true } });
    const created = await load();
    check("new user: role and center saved", created.role === "DATA_ENTRY" && created.centers.length === 1 && created.isActive);

    const save = async () => {
      await page.getByRole("button", { name: "حفظ التعديلات" }).click();
      await page.getByText(/^تم الحفظ/).first().waitFor();
      await page.waitForTimeout(500); // the page is refreshed after the save
    };
    await box("الحساب نشط").click();
    await box(second).click();
    await save();
    check("edit: the form shows the saved values (not active, two centers)", !(await state("الحساب نشط")) && (await state(first)) && (await state(second)));
    await page.fill("#fullName", "مستخدم اختبار آلي معدل");
    await save();
    const after = await load();
    check("edit: a second save does not undo the first (still not active, two centers)", !after.isActive && after.centers.length === 2 && after.fullName.endsWith("معدل"), `active=${after.isActive} centers=${after.centers.length}`);
  } finally {
    await db.user.deleteMany({ where: { username: USERNAME } });
    await browser.close();
    await db.$disconnect();
  }
  console.log(failures ? `${failures} USER FORM CHECK(S) FAILED` : "ALL USER FORM CHECKS PASSED");
  if (failures) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "failed");
  process.exitCode = 1;
});

/**
 * Members import and export in a real browser. Needs a running server with the seeded dev database and Chrome:
 *
 *   E2E_BASE_URL=http://localhost:3100 npm run test:e2e:import [-- <screenshot dir>]
 *
 * Imports two synthetic members and deletes exactly those two at the end (the audit entries stay).
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { hashNationalId } from "../../src/lib/crypto";
import { parseCsv, toCsv } from "../../src/lib/csv";
import { IMPORT_COLUMNS } from "../../src/lib/validation/member-import";
import { db } from "../../src/server/db";

const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
const SHOTS = process.argv[2];
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
}
const shot = async (page: Page, name: string) => void (SHOTS && (await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true })));

async function login(browser: Browser, username: string, password: string, width = 1366) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  await page.goto(`${BASE}/login`);
  await page.fill("#username", username);
  await page.fill("#password", password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("button[type=submit]")]);
  return page;
}

// Synthetic IDs (serial 99xx)
const IDS = ["26103072599131", "26103082599131"];
const row = (extra: Record<string, string>): Record<string, string> => ({
  form_type: "أول مرة", full_name: "تجربة استيراد أول صف", phone: "01012345678", origin_governorate: "أسيوط", origin_district: "مركز ديروط",
  center: "ديروط", position: "عضو", join_date: "2021-03-01", occupation_status: "لا يعمل", ...extra,
});

async function main() {
  const mine = { nationalIdHash: { in: IDS.map((i) => hashNationalId(i)) } };
  if (await db.member.count({ where: mine })) throw new Error("the test members already exist; nothing was changed");
  const position = (await db.partyPosition.findFirstOrThrow({ orderBy: { id: "asc" } })).name;
  const rows = [
    row({ position, national_id: IDS[0]! }),
    row({ position, national_id: IDS[1]!, full_name: "تجربة استيراد ثاني صف", consent_date: "2021-03-01", consent_method: "paper_form" }),
    row({ position, national_id: "123", full_name: "صف رقمه القومي خطأ" }),
    row({ position, national_id: "26103092599131", center: "مركز وهمي", full_name: "صف مركزه غير موجود" }),
  ];
  const buffer = Buffer.from(toCsv([IMPORT_COLUMNS.map((c) => c.key), ...rows.map((r) => IMPORT_COLUMNS.map((c) => r[c.key] ?? ""))]));
  const upload = { name: "import-test.csv", mimeType: "text/csv", buffer };

  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const admin = await login(browser, process.env.SEED_ADMIN_USERNAME || "admin", process.env.SEED_ADMIN_PASSWORD ?? "");
    await admin.goto(`${BASE}/import`, { waitUntil: "networkidle" });
    await shot(admin, "import-start");
    const label = "إضافة أعضاء من ملف"; // the owner's name for it (2026-12-13); the URL stays /import
    const shown = async () => [
      ((await admin.locator("aside [data-nav='/import']").textContent()) ?? "").trim(),
      await admin.title(),
      ((await admin.locator("h1").textContent()) ?? "").trim(),
    ];
    const members = await shown();
    check("label: «إضافة أعضاء من ملف» in the sidebar, tab title and heading", members[0] === label && members[1]!.startsWith(label) && members[2] === label, members.join(" | "));
    await admin.goto(`${BASE}/import?mode=formation`, { waitUntil: "networkidle" });
    const formation = await shown();
    check("label: the formation mode keeps «استيراد تشكيل الأمانة»", formation[1]!.startsWith("استيراد تشكيل الأمانة") && formation[2] === "استيراد تشكيل الأمانة", formation.join(" | "));
    check("label: the old «استيراد الأعضاء» is gone", !(await admin.locator("body").innerText()).includes("استيراد الأعضاء"));
    await admin.goto(`${BASE}/import`, { waitUntil: "networkidle" });
    const [template] = await Promise.all([admin.waitForEvent("download"), admin.click("a[href='/api/import/template']")]);
    const t = parseCsv(await readFile(await template.path(), "utf8"));
    check("template: English and Arabic header rows", t.length === 2 && t[0]!.join() === IMPORT_COLUMNS.map((c) => c.key).join() && t[1]!.every((c) => /[\u0600-\u06ff]/.test(c)));

    const preview = async (page: Page) => {
      await page.setInputFiles("input[type=file]", upload);
      await page.getByRole("button", { name: "معاينة" }).click();
      await page.waitForSelector("[data-import-preview]");
    };
    await preview(admin);
    const box = admin.locator("[data-import-preview]");
    const counts = [await box.getAttribute("data-valid"), await box.getAttribute("data-errors")].join("/");
    const errorRows = await admin.locator("[data-import-issues=errors] [data-issue-row]").evaluateAll((e) => [...new Set(e.map((x) => x.getAttribute("data-issue-row")))].join());
    check("mixed file: 2 valid, 2 with errors, right row numbers", counts === "2/2" && errorRows === "4,5", `${counts} rows ${errorRows}`);
    await shot(admin, "import-preview");
    await admin.getByRole("button", { name: "إلغاء" }).click();
    check("cancel: the preview closes and nothing is saved", (await box.count()) === 0 && (await db.member.count({ where: mine })) === 0);

    await preview(admin);
    const accept = admin.getByLabel("راجعت التنبيهات", { exact: false });
    if (await accept.count()) await accept.check();
    await admin.getByRole("button", { name: /تأكيد إضافة/ }).click();
    await admin.waitForSelector("[data-import-done='2']");
    check("confirm: exactly the good rows are saved", (await db.member.count({ where: mine })) === 2 && (await db.member.count({ where: { fullName: "صف مركزه غير موجود" } })) === 0);
    await shot(admin, "import-done");

    // Export of the search results
    await admin.goto(`${BASE}/search?run=1&name=${encodeURIComponent("تجربة استيراد")}`, { waitUntil: "networkidle" });
    await shot(admin, "export-search");
    const download = async () => {
      const [d] = await Promise.all([admin.waitForEvent("download"), admin.click("[data-export-form] button[type=submit]")]);
      return readFile(await d.path(), "utf8");
    };
    const plain = await download();
    check("export: the filtered rows, no phone or national ID", parseCsv(plain).length === 3 && !plain.includes(IDS[0]!) && !plain.includes("01012345678"), String(parseCsv(plain).length));
    for (const c of ["phone", "nationalId"]) await admin.check(`[data-export-form] input[value=${c}]`);
    const full = await download();
    check("export: ticked columns are added for Super Admin", IDS.every((i) => full.includes(i)) && full.includes("01012345678"));
    check("export: unknown column is refused", (await admin.request.get(`${BASE}/api/members/export?cols=idCardFront`)).status() === 400);

    const phone = await login(browser, process.env.SEED_ADMIN_USERNAME || "admin", process.env.SEED_ADMIN_PASSWORD ?? "", 390);
    await phone.goto(`${BASE}/import`, { waitUntil: "networkidle" });
    await preview(phone);
    await shot(phone, "import-phone");
    check("390px: no sideways page scroll", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

    const org = await login(browser, "org", process.env.SEED_DEMO_PASSWORD ?? "");
    check("Org Admin: sensitive columns are refused", (await org.request.get(`${BASE}/api/members/export?cols=nationalId`)).status() === 403);
    await org.goto(`${BASE}/search?run=1&name=${encodeURIComponent("احمد")}`, { waitUntil: "networkidle" });
    check("Org Admin: no tick boxes for them", (await org.locator("[data-export-form] input[type=checkbox]").count()) === 0);
    for (const name of ["entry", "viewer"]) {
      const p = await login(browser, name, process.env.SEED_DEMO_PASSWORD ?? "");
      const codes = [];
      for (const path of ["/api/import/template", "/api/members/export"]) codes.push((await p.request.get(BASE + path)).status());
      await p.goto(`${BASE}/import`, { waitUntil: "networkidle" });
      check(`${name}: no import, no export`, codes.join() === "403,403" && (await p.locator("input[type=file]").count()) === 0, codes.join());
    }
    const anonymous = await (await browser.newContext()).request.get(`${BASE}/api/members/export`, { maxRedirects: 0 });
    check("not logged in: no export", anonymous.status() !== 200, String(anonymous.status()));
  } finally {
    await browser.close();
    const { count } = await db.member.deleteMany({ where: mine });
    console.log(`removed ${count} test member(s)`);
    await db.$disconnect();
  }
  console.log(failures ? `${failures} IMPORT/EXPORT CHECK(S) FAILED` : "ALL IMPORT/EXPORT CHECKS PASSED");
  if (failures) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "failed");
  process.exitCode = 1;
});

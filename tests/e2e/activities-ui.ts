/**
 * Phase 8 in a real browser: create an activity, record attendance one by one and by codes, see it at once on the member
 * file, remove it, and check what each role may do. Uses existing (synthetic) members of the seeded dev database; the
 * activity and its attendance are deleted at the end (audit rows stay: the log is append-only).
 *
 *   E2E_BASE_URL=http://localhost:3100 npm run test:e2e:activities [-- <screenshot folder>]
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { addDaysUtc, todayInCairo, toIsoDate } from "../../src/lib/dates";
import { chromium, type Browser, type Page } from "playwright";

const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
const OUT = process.argv[2];
const TITLE = `فعالية اختبار المتصفح ${Date.now()}`;
const prisma = new PrismaClient();
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
}
const shot = async (page: Page, name: string) => OUT && (await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true }));

async function login(browser: Browser, username: string, password: string, width = 1366): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  page.on("pageerror", (e) => check("no script error in the page", false, e.name));
  await page.goto(`${BASE}/login`);
  await page.fill("#username", username);
  await page.fill("#password", password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("button[type=submit]")]);
  return page;
}
const open = (page: Page, p: string) => page.goto(BASE + p, { waitUntil: "networkidle" });
const total = (page: Page, n: number) => page.waitForSelector(`[data-attendee-total="${n}"]`, { timeout: 10_000 }).then(() => true, () => false);

async function main() {
  if (OUT) mkdirSync(OUT, { recursive: true });
  const demo = process.env.SEED_DEMO_PASSWORD ?? "";
  const dairut = await prisma.center.findFirstOrThrow({ where: { name: "ديروط" } });
  const other = await prisma.member.findFirstOrThrow({ where: { centerId: { not: dairut.id }, partyCode: { not: null } } });
  const members = await prisma.member.findMany({ where: { centerId: dairut.id, partyCode: { not: null } }, orderBy: { partyCode: "asc" }, take: 3 });
  const [one, two, three] = members as [(typeof members)[0], (typeof members)[0], (typeof members)[0]];
  const browser = await chromium.launch({ channel: "chrome" });
  let activityId: string | undefined;
  let futureId: string | undefined;
  try {
    // 1. Create + edit (admin)
    const admin = await login(browser, process.env.SEED_ADMIN_USERNAME || "admin", process.env.SEED_ADMIN_PASSWORD ?? "");
    await open(admin, "/activities/new");
    await admin.fill("#title", TITLE);
    await admin.selectOption("#type", "TRAINING");
    await admin.fill("#date", "2026-11-20");
    await admin.selectOption("#center", String(dairut.id));
    await admin.fill("#place", "قاعة اختبار");
    await shot(admin, "activity-form");
    await admin.click("main form button[type=submit]");
    await admin.waitForURL((u) => /^\/activities\/(?!new)[^/]+$/.test(u.pathname));
    activityId = new URL(admin.url()).pathname.split("/")[2]!;
    const url = `/activities/${activityId}`;
    check("create → the activity page", (await admin.locator("h1").textContent()) === TITLE && (await total(admin, 0)));
    await open(admin, `${url}/edit`);
    await admin.fill("#place", "قاعة معدلة");
    await admin.click("main form button[type=submit]");
    await admin.waitForURL((u) => u.pathname === url);
    check("edit → new value shown", await admin.waitForSelector("dd:has-text('قاعة معدلة')").then(() => true, () => false));

    // 2. Attendance (Data Entry of ديروط)
    const entry = await login(browser, "entry", demo);
    const file = await entry.context().newPage();
    const onFile = async (id: string) => {
      await open(file, `/members/${id}`);
      return (await file.locator(`a[href="${url}"]`).count()) === 1;
    };
    check("before: not on the member file", !(await onFile(one.id)));
    await open(entry, url);
    check("Data Entry: no edit button, attendance buttons", (await entry.locator(`a[href="${url}/edit"]`).count()) === 0 && (await entry.getByRole("button", { name: "إضافة حضور" }).count()) === 1);
    await entry.getByRole("button", { name: "إضافة حضور" }).click();
    await entry.fill("#attendee-q", other.partyCode!);
    await entry.waitForSelector("text=لا توجد نتائج");
    check("add: a member of another center is not found", (await entry.locator("[data-attendee-result]").count()) === 0);
    await entry.selectOption("#attendee-role", "SPEAKER");
    await entry.fill("#attendee-q", one.partyCode!);
    await entry.locator(`[data-attendee-result="${one.id}"] button`).click();
    await entry.waitForSelector(`[data-attendee-result="${one.id}"] >> text=مسجل`);
    await shot(entry, "add-attendee");
    await entry.keyboard.press("Escape");
    check("add one → the table updates without a reload", await total(entry, 1));
    check("… and it is on the member file at once, with the role", (await onFile(one.id)) && (await file.locator(`tr:has(a[href="${url}"])`).textContent())!.includes("متحدث"));

    // 3. Bulk add
    await entry.getByRole("button", { name: "إضافة بالأكواد" }).click();
    await entry.fill("#bulk-codes", [one, two, three, two, other].map((m) => m.partyCode).join("\n") + "\n12");
    await entry.getByRole("button", { name: "معاينة" }).click();
    await entry.waitForSelector("[data-bulk-preview]");
    const group = async (k: string) => (await entry.locator(`[data-bulk="${k}"]`).textContent()) ?? "";
    check(
      "bulk preview: found / already / not found (other center) / invalid",
      (await entry.locator('[data-bulk="found"] li').count()) === 2 &&
        (await group("already")).includes(one.partyCode!) && (await group("notFound")).includes(other.partyCode!) && (await group("invalid")).includes("12"),
    );
    check("bulk preview saves nothing", (await prisma.memberActivity.count({ where: { activityId } })) === 1);
    await shot(entry, "bulk-preview");
    await entry.getByRole("button", { name: /تأكيد إضافة/ }).click();
    check("bulk confirm → the table updates", await total(entry, 3));
    check("… and it is on both member files at once", (await onFile(two.id)) && (await onFile(three.id)));
    await shot(entry, "activity-page");
    await shot(file, "member-file");

    // 4. Attendee filter: clear resets the select
    await entry.selectOption("select[name=role]", "SPEAKER");
    await Promise.all([entry.waitForNavigation({ waitUntil: "networkidle" }), entry.click("main form button[type=submit]")]);
    check("attendee filter by role", (await entry.locator("[data-attendee-row]").count()) === 1);
    await entry.locator("main form a", { hasText: "مسح" }).click();
    await entry.waitForURL((u) => u.search === "");
    check("clearing it resets the select", await entry.waitForFunction(() => (document.querySelector("select[name=role]") as HTMLSelectElement | null)?.value === "", null, { timeout: 5000 }).then(() => true, () => false));

    // 4b. Change a role in the list
    const roleOf = (id: string) => entry.locator(`[data-attendee-row="${id}"] select`);
    await roleOf(three.id).selectOption("ORGANIZER");
    check("role change → counts update", await entry.waitForSelector("text=منظم: ١", { timeout: 10_000 }).then(() => true, () => false));
    check("… the select keeps the new role", (await roleOf(three.id).inputValue()) === "ORGANIZER");
    check("… and the member file shows it", (await onFile(three.id)) && (await file.locator(`tr:has(a[href="${url}"])`).textContent())!.includes("منظم"));

    // 5. Remove
    await entry.locator(`[data-attendee-row="${two.id}"] button`).click();
    await entry.getByRole("button", { name: "حذف الحضور", exact: true }).last().click();
    check("remove → the table updates", await total(entry, 2));
    check("… and it is gone from the member file", !(await onFile(two.id)));

    // 5b. Cancel and restore (has attendance → no delete button)
    const press = (p: Page, name: string) => p.getByRole("button", { name, exact: true }).last().click();
    await open(admin, url);
    check("with attendance: no delete button", (await admin.getByRole("button", { name: "حذف الفعالية" }).count()) === 0);
    await press(admin, "إلغاء الفعالية");
    await press(admin, "نعم، إلغاء الفعالية");
    check("cancel → badge and message instead of the add buttons", await admin.waitForSelector("[data-attendance-block]:has-text('ملغاة')").then(() => true, () => false));
    check("cancelled: add buttons gone", (await admin.getByRole("button", { name: /إضافة/ }).count()) === 0);
    await admin.waitForSelector("[role=dialog]", { state: "detached" });
    await shot(admin, "activity-cancelled");
    check("cancelled: still on the member file, with the badge", (await onFile(one.id)) && (await file.locator(`tr:has(a[href="${url}"])`).textContent())!.includes("ملغاة"));
    // A page opened before the cancellation: the server refuses.
    await entry.getByRole("button", { name: "إضافة حضور" }).click();
    await entry.fill("#attendee-q", two.partyCode!);
    await entry.locator(`[data-attendee-result="${two.id}"] button`).click();
    check("cancelled: an old open page can't add either", await entry.waitForSelector("text=لا يمكن تسجيل حضور جديد").then(() => true, () => false));
    await press(admin, "إعادة تفعيل");
    await press(admin, "إعادة تفعيل");
    check("restore → add buttons are back", await admin.getByRole("button", { name: "إضافة حضور" }).waitFor().then(() => true, () => false));

    // 5c. Future activity: created, no attendance, deleted
    await open(admin, "/activities/new");
    await admin.fill("#title", `${TITLE} قادمة`);
    await admin.selectOption("#type", "EVENT");
    await admin.fill("#date", toIsoDate(addDaysUtc(todayInCairo(), 30)));
    await admin.selectOption("#center", String(dairut.id));
    await admin.click("main form button[type=submit]");
    await admin.waitForURL((u) => /^\/activities\/(?!new)[^/]+$/.test(u.pathname));
    futureId = new URL(admin.url()).pathname.split("/")[2]!;
    check("future activity: clear message, no add buttons", await admin.waitForSelector("[data-attendance-block]:has-text('لم يحن موعد')").then(async () => (await admin.getByRole("button", { name: /إضافة/ }).count()) === 0, () => false));
    await shot(admin, "activity-future");
    await press(admin, "حذف الفعالية");
    await press(admin, "حذف نهائي");
    await admin.waitForURL((u) => u.pathname === "/activities");
    check("delete without attendance → back to the list, gone", (await prisma.activity.count({ where: { id: futureId } })) === 0);

    // 6. Roles and scope
    await open(entry, "/activities/new");
    check("Data Entry can't create activities", new URL(entry.url()).pathname === "/forbidden");
    const viewer = await login(browser, "viewer", demo);
    await open(viewer, "/activities");
    const list = await viewer.content();
    check("Read Only (another center): list without this activity and without 'إضافة فعالية'", !list.includes(TITLE) && (await viewer.locator('a[href="/activities/new"]').count()) === 0);
    await open(viewer, url);
    check("Read Only: an activity of another center is refused", new URL(viewer.url()).pathname === "/forbidden");
    const wide = await prisma.activity.findFirst({ where: { centerId: null } });
    if (wide) {
      await open(viewer, `/activities/${wide.id}`);
      check("Read Only: a governorate-wide activity opens, without attendance buttons", (await viewer.locator("[data-attendee-total]").count()) === 1 && (await viewer.getByRole("button", { name: /إضافة/ }).count()) === 0);
    }

    // 7. Audit
    const logs = await prisma.auditLog.findMany({ where: { entityId: activityId } });
    const actions = logs.map((l) => l.action).sort().join();
    check("every change audited", actions === "activity.cancel,activity.create,activity.restore,activity.update,attendance.add,attendance.bulkAdd,attendance.remove,attendance.role", actions);
    const text = JSON.stringify(logs.map((l) => [l.summary, l.details]));
    check("audit without names or titles", ![TITLE, one.fullName, two.fullName].some((s) => text.includes(s)));

    await open(admin, "/activities");
    await shot(admin, "activities-list");
    const phone = await login(browser, "entry", demo, 390);
    await open(phone, url);
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check("phone width: the page does not scroll sideways", overflow <= 0, `${overflow}px`);
    await shot(phone, "activity-mobile");
    await prisma.activity.update({ where: { id: activityId }, data: { title: "ك".repeat(200), place: "م".repeat(200), description: "و".repeat(500) } });
    await open(phone, url);
    const longText = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check("phone width: very long words do not scroll sideways", longText <= 0, `${longText}px`);
  } finally {
    await browser.close();
    if (futureId) await prisma.activity.deleteMany({ where: { id: futureId } });
    if (activityId) {
      await prisma.memberActivity.deleteMany({ where: { activityId } });
      await prisma.activity.delete({ where: { id: activityId } });
    }
  }
  console.log(failures ? `${failures} ACTIVITY CHECK(S) FAILED` : "ALL ACTIVITY CHECKS PASSED");
  if (failures) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : "failed");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

/**
 * Secretariat formation in a real browser (SPEC §7B, §12A): the page by role, print (a secretariat longer than a page),
 * and the formation sheet import (preview, D download, confirm, a one-person slot given twice). Needs a running server with
 * the seeded dev database and Chrome:
 *
 *   E2E_BASE_URL=http://localhost:3100 npm run test:e2e:formation [-- <screenshot dir>]
 *
 * Creates 36 synthetic members (serial 9917) and deletes exactly those, with their change log, at the end (audit entries stay).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { normalizeArabic } from "../../src/lib/arabic";
import { encryptNationalId, hashNationalId } from "../../src/lib/crypto";
import { parseCsvRows, toCsv } from "../../src/lib/csv";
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
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true })).newPage();
  await page.goto(`${BASE}/login`);
  await page.fill("#username", username);
  await page.fill("#password", password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("button[type=submit]")]);
  return page;
}

// Synthetic national IDs: serial 9917 (male) for the members made here, 9918 for rows that must stay unregistered.
const nid = (n: number, serial = "9917") => {
  const d = new Date(Date.UTC(1955, 0, 1) + n * 86_400_000).toISOString().slice(2, 10).replace(/-/g, "");
  return `2${d}25${serial}1`;
};
const HEADER = ["الموقع التنظيمي", "الاسم", "الوظيفة", "الرقم القومي", "التلفون", "العنوان"];
const sheet = (rows: string[][]) => ({ name: "formation.csv", mimeType: "text/csv", buffer: Buffer.from(toCsv([["تشكيل أمانة مركز ديروط"], HEADER, ...rows])) });

/** Lay the print sheet out in page-sized columns (Chrome's own fragmentation): pages, split groups, pages of the first block. */
const LAYOUT = `(() => {
  const PAGE_H = 190 * 96 / 25.4, PAGE_W = 277 * 96 / 25.4;
  const art = document.querySelector("[data-formation-print]");
  Object.assign(art.style, { width: PAGE_W + "px", maxWidth: "none", minWidth: "0", padding: "0", margin: "0", columnWidth: PAGE_W + "px", columnGap: "0", columnFill: "auto", height: PAGE_H + "px" });
  const right = art.getBoundingClientRect().right;
  const pages = (el) => new Set([...el.getClientRects()].map((r) => 1 + Math.floor((right - r.right + 1) / PAGE_W))).size;
  const groups = [...art.querySelectorAll("[data-print-group]")];
  return { pages: Math.round(art.scrollWidth / PAGE_W), split: groups.filter((g) => pages(g) > 1).length, groups: groups.length, block: pages(art.querySelector("[data-print-block]")) };
})()`;

async function main() {
  const [dairut, manfalut] = [await db.center.findFirstOrThrow({ where: { name: "ديروط" } }), await db.center.findFirstOrThrow({ where: { name: "منفلوط" } })];
  const committee = async (name: string) => (await db.committee.findFirstOrThrow({ where: { name } })).id;
  const role = async (name: string) => (await db.committeeRole.findFirstOrThrow({ where: { name } })).id;
  const [general, farmers] = [await committee("أمانة المحافظة"), await committee("أمانة الفلاحين")];
  const [head, assistant, office] = [await role("أمين أمانة"), await role("أمين مساعد"), await role("عضو هيئة مكتب")];
  const [entry, viewer] = await Promise.all(
    ["entry", "viewer"].map((username) => db.user.findUniqueOrThrow({ where: { username }, select: { allCenters: true, centers: { select: { centerId: true } } } })),
  );
  if (entry.allCenters || !entry.centers.some((c) => c.centerId === dairut.id)) throw new Error("the demo user entry should have ديروط only");
  if (viewer.allCenters || !viewer.centers.some((c) => c.centerId === manfalut.id)) throw new Error("the demo user viewer should have منفلوط");

  const all = Array.from({ length: 36 }, (_, i) => nid(i + 1));
  const unregistered = [nid(1, "9918"), nid(2, "9918")];
  const mine = { nationalIdHash: { in: all.map(hashNationalId) } };
  if (await db.member.count({ where: { nationalIdHash: { in: [...all, ...unregistered].map(hashNationalId) } } })) {
    throw new Error("the test members already exist; nothing was changed");
  }
  const template = await db.member.findFirstOrThrow({ select: { originGovernorateId: true, positionId: true } });
  const made: Record<string, string> = {};
  const make = async (key: string, i: number, centerId: number, slot: { committeeId: number; roleId: number } | null) => {
    const fullName = `اختبار التشكيل ${key}`;
    const m = await db.member.create({
      data: {
        fullName,
        nameNormalized: normalizeArabic(fullName),
        nationalIdEncrypted: encryptNationalId(all[i]!),
        nationalIdHash: hashNationalId(all[i]!),
        nationalIdLast4: all[i]!.slice(-4),
        birthDate: new Date(Date.UTC(1955, 0, 1) + (i + 1) * 86_400_000),
        gender: "MALE",
        phone: `0101999${String(i).padStart(4, "0")}`,
        originGovernorateId: template.originGovernorateId,
        originDistrictOther: "غير مدرج",
        centerId,
        positionId: template.positionId,
        occupationStatus: "NOT_WORKING",
        joinDate: new Date(Date.UTC(2020, 0, 1)),
        formType: "FIRST_TIME",
        ...(slot ? { committeeId: slot.committeeId, committeeCenterId: dairut.id, committeeRoleId: slot.roleId } : {}),
      },
    });
    made[key] = m.id;
  };

  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await make("أ", 0, dairut.id, null);
    await make("ب", 1, dairut.id, null);
    for (let i = 0; i < 12; i++) await make(`مساعد ${i + 1}`, 2 + i, dairut.id, { committeeId: general, roleId: assistant });
    for (let i = 0; i < 22; i++) await make(`مكتب ${i + 1}`, 14 + i, i === 0 ? manfalut.id : dairut.id, { committeeId: general, roleId: office });
    const outsider = made["مكتب 1"]!;

    // ---- the page, by role
    const admin = await login(browser, process.env.SEED_ADMIN_USERNAME || "admin", process.env.SEED_ADMIN_PASSWORD ?? "");
    await admin.goto(`${BASE}/browse/${dairut.id}/formation`, { waitUntil: "networkidle" });
    const inGeneral = async (page: Page, id: string) => {
      const rowOf = page.locator(`[data-formation-secretariat="${general}"] [data-member-id="${id}"]`);
      return (await rowOf.count()) ? ((await rowOf.getAttribute("data-slot")) ?? "") : "";
    };
    const slots = await Promise.all(Object.entries(made).map(async ([k, id]) => [k, await inGeneral(admin, id)] as const));
    check(
      "admin: the 12 assistants and 22 office members in their slots, the two others not in the formation",
      slots.every(([k, s]) => (k.startsWith("مساعد") ? s === `${general}:${assistant}` : k.startsWith("مكتب") ? s === `${general}:${office}` : s === "")),
    );
    check("admin: link to the search for everyone else", (await admin.locator(`a[href="/search?run=1&comlvl=${dairut.id}"]`).count()) === 1);
    const reveals = await db.auditLog.count({ where: { action: "nationalId.reveal" } });
    const row = admin.locator(`[data-member-id="${made["مساعد 1"]}"]`);
    await row.getByRole("button", { name: /إظهار/ }).click();
    await row.getByText(all[2]!).waitFor();
    check("admin: «إظهار» shows the full number and writes one audit row", (await db.auditLog.count({ where: { action: "nationalId.reveal" } })) === reveals + 1);
    await shot(admin, "formation-admin");

    const entryPage = await login(browser, "entry", process.env.SEED_DEMO_PASSWORD ?? "");
    await entryPage.goto(`${BASE}/browse/${dairut.id}/formation`, { waitUntil: "networkidle" });
    const officeRows = entryPage.locator(`[data-formation-secretariat="${general}"] [data-slot="${general}:${office}"]`);
    check(
      "entry: the Manfalout office member is a placeholder; no «إظهار»",
      (await entryPage.locator(`[data-member-id="${outsider}"]`).count()) === 0 &&
        (await officeRows.filter({ hasText: "عضو من مركز منفلوط — خارج نطاق صلاحيتك" }).count()) >= 1 &&
        (await entryPage.getByRole("button", { name: /إظهار/ }).count()) === 0,
    );
    for (const path of ["/browse/governorate/formation", "/browse/governorate/formation/print", "/import?mode=formation"]) {
      await entryPage.goto(BASE + path, { waitUntil: "networkidle" });
      check(`entry: ${path} refused`, new URL(entryPage.url()).pathname === "/forbidden", entryPage.url());
    }
    const viewerPage = await login(browser, "viewer", process.env.SEED_DEMO_PASSWORD ?? "");
    await viewerPage.goto(`${BASE}/browse/${manfalut.id}/formation`, { waitUntil: "networkidle" });
    const heads = await viewerPage.locator("[data-formation] th").allTextContents();
    check("viewer: no national ID or phone column", heads.length === 4 && !heads.includes("الرقم القومي") && !heads.includes("التلفون"), heads.join("|"));

    // ---- print: the general secretariat is longer than a page and breaks between its slots only
    await admin.goto(`${BASE}/browse/${dairut.id}/formation/print`, { waitUntil: "networkidle" });
    await admin.emulateMedia({ media: "print" });
    const pdf = await admin.pdf({ preferCSSPageSize: true, printBackground: true });
    const pdfPages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    const [, w, h] = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(pdf.toString("latin1")) ?? [];
    const landscape = Number(w) > Number(h);
    const layout = (await admin.evaluate(LAYOUT)) as { pages: number; split: number; groups: number; block: number };
    check("print: a secretariat over two pages, no slot split, landscape PDF", layout.block >= 2 && layout.split === 0 && pdfPages >= 2 && landscape, JSON.stringify({ ...layout, pdfPages, w, h }));
    await admin.emulateMedia({ media: "screen" });
    await admin.goto(`${BASE}/browse/${dairut.id}/formation/print?hideEmpty=1`, { waitUntil: "networkidle" });
    const shown = await admin.locator("[data-print-group]").count();
    check("print: «إخفاء الأمانات الفارغة» prints fewer groups", shown < layout.groups, `${shown} of ${layout.groups}`);
    const printed = await db.auditLog.count({ where: { action: "formation.printFullId" } });
    await admin.goto(`${BASE}/browse/${dairut.id}/formation/print?fullId=1`, { waitUntil: "networkidle" });
    const ids = await admin.locator("[data-print-national-id]").allTextContents();
    const audit = await db.auditLog.findMany({ where: { action: "formation.printFullId" }, orderBy: { id: "desc" }, take: 1, select: { details: true, summary: true } });
    check(
      "print: full national IDs, ONE audit row with the count and no number",
      ids.length > 0 && ids.every((t) => /^\d{14}$/.test(t.trim())) &&
        (await db.auditLog.count({ where: { action: "formation.printFullId" } })) === printed + 1 &&
        (audit[0]!.details as { count: number }).count === ids.length && !/\d{6,}/.test(JSON.stringify(audit)),
    );
    await entryPage.goto(`${BASE}/browse/${dairut.id}/formation/print?fullId=1`, { waitUntil: "networkidle" });
    const entryIds = await entryPage.locator("[data-print-national-id]").allTextContents();
    check(
      "print: Data Entry asking for full IDs gets masked ones and no audit row",
      entryIds.length > 0 && entryIds.every((t) => t.includes("*")) && (await db.auditLog.count({ where: { action: "formation.printFullId" } })) === printed + 1,
    );

    // ---- import: preview, D, confirm; then the same one-person slot to a second member
    const imports = await db.auditLog.count({ where: { action: "formation.import" } });
    await admin.goto(`${BASE}/import?mode=formation`, { waitUntil: "networkidle" });
    await admin.setInputFiles("input[type=file]", sheet([
      ["أمانة الفلاحين", "اختبار التشكيل أ", "", all[0]!, "", ""],
      ["عضوة هيئة المكتب", "اختبار التشكيل ب", "", all[1]!, "", ""],
      ["أمينة مساعدة", "اختبار غير مسجل", "معلم", unregistered[0]!, "01000000021", ""],
      ["عضو الهيئة", "اختبار موقع خطأ", "", unregistered[1]!, "", ""],
    ]));
    await admin.getByRole("button", { name: "معاينة" }).click();
    const box = admin.locator("[data-formation-import-preview]");
    await box.waitFor();
    const counts = ["data-assign", "data-unregistered", "data-errors"].map((a) => box.getAttribute(a));
    check("import: 2 to assign (with the variants), 1 for D, 2 with errors", (await Promise.all(counts)).join() === "2,1,2", (await Promise.all(counts)).join());
    await shot(admin, "formation-import-preview");
    const [download] = await Promise.all([admin.waitForEvent("download"), admin.getByRole("button", { name: /ملف استكمال غير المسجلين/ }).click()]);
    const d = parseCsvRows(await readFile(await download.path(), "utf8"));
    const k = d[0]!.cells;
    const at = (key: string) => d[2]?.cells[k.indexOf(key)];
    check("D: one row, what the sheet gives, as the members file", d.length === 3 && at("national_id") === unregistered[0] && at("committee_role") === "أمين مساعد" && at("center") === "");
    if (SHOTS) await writeFile(join(SHOTS, "formation-unregistered.csv"), toCsv(d.map((r) => r.cells)));
    const accept = admin.getByLabel("راجعت التنبيهات", { exact: false });
    if (await accept.count()) await accept.check();
    await admin.getByRole("button", { name: /تأكيد تعيين/ }).click();
    await admin.locator("[data-formation-import-done]").waitFor();
    const [a, b] = await Promise.all([made["أ"]!, made["ب"]!].map((id) => db.member.findUniqueOrThrow({ where: { id }, select: { committeeId: true, committeeCenterId: true, committeeRoleId: true } })));
    check(
      "confirm: أمين أمانة الفلاحين and عضو هيئة مكتب at Dairut level",
      a.committeeId === farmers && a.committeeRoleId === head && a.committeeCenterId === dairut.id && b.committeeId === general && b.committeeRoleId === office,
    );

    await admin.setInputFiles("input[type=file]", sheet([["أمين أمانة الفلاحين", "", "", all[1]!, "", ""]]));
    await admin.getByRole("button", { name: "معاينة" }).click();
    await box.waitFor();
    const warnings = (await admin.locator("[data-import-issues=warnings] [data-issue-row]").allTextContents()).join(" | ");
    check("a held slot: the warning names the holder", warnings.includes("يشغله الآن") && warnings.includes("اختبار التشكيل أ") && warnings.includes("مسجل حاليًا"), warnings);
    await admin.getByLabel("راجعت التنبيهات", { exact: false }).check();
    await admin.getByRole("button", { name: /تأكيد تعيين/ }).click();
    await admin.locator("[data-formation-import-done]").waitFor();
    const audits = await db.auditLog.findMany({ where: { action: "formation.import" }, orderBy: { id: "desc" }, take: 2, select: { summary: true, details: true } });
    check("two formation.import audit rows, counts only", (await db.auditLog.count({ where: { action: "formation.import" } })) === imports + 2 && !JSON.stringify(audits).includes("اختبار"));

    await admin.goto(`${BASE}/browse/${dairut.id}/formation`, { waitUntil: "networkidle" });
    const farmersRows = admin.locator(`[data-slot="${farmers}:${head}"]`);
    check(
      "the formation: both in the slot, the holder unchanged, with the warning badge",
      (await admin.locator(`[data-slot="${farmers}:${head}"][data-member-id="${made["أ"]}"]`).count()) === 1 &&
        (await admin.locator(`[data-slot="${farmers}:${head}"][data-member-id="${made["ب"]}"]`).count()) === 1 &&
        (await farmersRows.locator("[data-formation-duplicate]").count()) === 1,
    );

    // ---- phone width
    const phone = await login(browser, process.env.SEED_ADMIN_USERNAME || "admin", process.env.SEED_ADMIN_PASSWORD ?? "", 390);
    for (const path of [`/browse/${dairut.id}/formation`, `/browse/${dairut.id}/formation/print`, "/import?mode=formation"]) {
      await phone.goto(BASE + path, { waitUntil: "networkidle" });
      const over = (await phone.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")) as number;
      check(`390px: no sideways page scroll on ${path.replace(String(dairut.id), "<id>")}`, over <= 0, `${over}px`);
    }
  } finally {
    await browser.close();
    const ids = (await db.member.findMany({ where: mine, select: { id: true } })).map((m) => m.id);
    const logs = await db.memberChangeLog.deleteMany({ where: { memberId: { in: ids } } });
    const { count } = await db.member.deleteMany({ where: { id: { in: ids } } });
    console.log(`removed ${count} test member(s) and ${logs.count} change log row(s)`);
    await db.$disconnect();
  }
  console.log(failures ? `${failures} FORMATION CHECK(S) FAILED` : "ALL FORMATION CHECKS PASSED");
  if (failures) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "failed");
  process.exitCode = 1;
});

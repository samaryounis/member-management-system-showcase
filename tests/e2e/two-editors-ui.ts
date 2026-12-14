/**
 * Two people edit the same member (SPEC §5): the second save is refused with a message, what was typed stays in the form, and
 * nothing is overwritten. Works on its own synthetic member, deleted at the end. Needs a running server and Chrome:
 *
 *   E2E_BASE_URL=http://localhost:3100 npm run test:e2e:editors
 */
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { chromium } from "playwright";
import sharp from "sharp";
import { photoDir } from "../../src/server/photos";

const BASE = (process.env.E2E_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const prisma = new PrismaClient({ log: [], errorFormat: "minimal" });
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome" });
  const id = randomUUID();
  try {
    const { centers } = await prisma.user.findUniqueOrThrow({ where: { username: "entry" }, select: { centers: true } });
    const base = await prisma.member.findFirstOrThrow({ where: { centerId: centers[0]!.centerId, consentDate: { not: null } }, orderBy: { id: "asc" } });
    await prisma.member.create({
      data: { ...base, id, fullName: "تجربة محررين اثنين آلي", nameNormalized: "تجربه محررين اثنين الي", partyCode: null, nationalIdHash: `e2e-${id}`, photoPath: null, idCardFrontPath: null, idCardBackPath: null, address: "قديم", notes: null },
    });
    const open = async (username: string, password: string) => {
      const page = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
      page.setDefaultTimeout(15_000);
      await page.goto(`${BASE}/login`);
      await page.fill("#username", username);
      await page.fill("#password", password);
      await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("button[type=submit]")]);
      await page.goto(`${BASE}/members/${id}/edit`, { waitUntil: "networkidle" });
      return page;
    };
    const stored = () => prisma.member.findUniqueOrThrow({ where: { id } });
    const admin = await open(process.env.SEED_ADMIN_USERNAME || "admin", process.env.SEED_ADMIN_PASSWORD ?? "");
    const entry = await open("entry", process.env.SEED_DEMO_PASSWORD ?? "");
    const save = { name: "حفظ التعديلات" };

    await admin.fill("#address", "عنوان من المدير");
    await Promise.all([admin.waitForURL(/saved=updated/), admin.getByRole("button", save).click()]);
    await entry.fill("#notes", "ملاحظة طويلة كتبها الموظف");
    // A photo change refreshes the page data: it must not hide the admin's edit.
    const photo = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#446688" } }).jpeg().toBuffer();
    await entry.locator("input[type=file]").first().setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: photo });
    await entry.getByText("تم حفظ الصورة").waitFor();
    await entry.waitForLoadState("networkidle");
    for (const attempt of ["first", "second"]) {
      await entry.getByRole("button", save).click();
      await entry.waitForTimeout(500);
      await entry.locator("form [role=alert]").filter({ hasText: "تم تعديل هذا العضو بواسطة مستخدم آخر بعد فتحك للصفحة. افتح الصفحة من جديد." }).waitFor();
      const m = await stored();
      check(`second editor, ${attempt} try: refused, the first edit is safe`, m.address === "عنوان من المدير" && m.notes === null);
    }
    check("what the second editor typed is still in the form", (await entry.inputValue("#notes")) === "ملاحظة طويلة كتبها الموظف");

    const [tab] = await Promise.all([entry.context().waitForEvent("page"), entry.locator("form [role=alert] a").click()]);
    await tab.waitForLoadState("networkidle");
    check("the link opens the current data in a new tab", (await tab.inputValue("#address")) === "عنوان من المدير");
    await tab.locator("input[type=file]").first().setInputFiles({ name: "p2.jpg", mimeType: "image/jpeg", buffer: photo });
    await tab.getByText("تم حفظ الصورة").waitFor();
    await tab.fill("#notes", "ملاحظة طويلة كتبها الموظف");
    await Promise.all([tab.waitForURL(/saved=updated/), tab.getByRole("button", save).click()]);
    const m = await stored();
    check("saving there works (also after changing the photo) and keeps both edits", m.address === "عنوان من المدير" && m.notes === "ملاحظة طويلة كتبها الموظف" && !!m.photoPath);
  } finally {
    await browser.close();
    const m = await prisma.member.findUnique({ where: { id }, select: { photoPath: true } });
    if (m) {
      await prisma.$transaction([prisma.memberChangeLog.deleteMany({ where: { memberId: id } }), prisma.memberSyndicate.deleteMany({ where: { memberId: id } }), prisma.member.delete({ where: { id } })]);
      if (m.photoPath) await rm(path.join(photoDir(), m.photoPath), { force: true });
    }
  }
  console.log(failures ? `${failures} TWO-EDITOR CHECK(S) FAILED` : "ALL TWO-EDITOR CHECKS PASSED");
  if (failures) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : "failed");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

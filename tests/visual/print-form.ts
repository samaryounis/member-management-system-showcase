/**
 * Print view check (SPEC §6): the official membership form must fit on at most 2 A4 pages.
 * Prints two members to PDF with the browser's print engine (A4, the page's own @page margins) and counts pages:
 *   1. the seeded member with the most filled-in sections (previous party, parliament, syndicates, work);
 *   2. a TEMPORARY worst-case member (male, every section "yes", 10 syndicates, maximum-length texts), deleted afterwards;
 *   3. the worst case again with "طباعة سجل الفعاليات" (?activities=1): exactly one more page (the activities page).
 * Also saves the PDFs and screenshots of the form, the member file and the print view.
 *
 *   npx tsx --env-file=.env tests/visual/print-form.ts <outDir>        (VISUAL_BASE_URL, default http://localhost:3000)
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { chromium, type Page } from "playwright";

const BASE = process.env.VISUAL_BASE_URL ?? "http://localhost:3000";
const OUT = process.argv[2];
const MAX_PAGES = 2;
const PAGE_OBJECT = /\/Type\s*\/Page[^s]/g;

async function countPrintedPages(page: Page, memberId: string, file: string, query = ""): Promise<number> {
  await page.emulateMedia({ media: "screen" });
  await page.goto(`${BASE}/members/${memberId}/print${query}`, { waitUntil: "networkidle" });
  await page.emulateMedia({ media: "print" });
  const pdf = await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true });
  writeFileSync(file, pdf);
  return (pdf.toString("latin1").match(PAGE_OBJECT) ?? []).length;
}

/** A synthetic member with every printed section at its longest (dummy national ID: the print shows it masked). */
async function createWorstCase(prisma: PrismaClient): Promise<string> {
  const longest = <T extends { name: string }>(rows: T[]) => rows.reduce((a, b) => (b.name.length > a.name.length ? b : a));
  const [center, position, committees, roles, centers, recorder, governorate] = await Promise.all([
    prisma.center.findFirstOrThrow({ include: { villages: { take: 1 } } }),
    prisma.partyPosition.findFirstOrThrow(),
    prisma.committee.findMany({ select: { id: true, name: true } }),
    prisma.committeeRole.findMany({ select: { id: true, name: true } }),
    prisma.center.findMany({ select: { id: true, name: true } }),
    prisma.user.findFirstOrThrow({ where: { role: "SUPER_ADMIN" }, select: { id: true } }),
    prisma.originGovernorate.findFirstOrThrow({ orderBy: { sortOrder: "asc" }, select: { id: true } }),
  ]);
  // Longest secretariat line: the longest secretariat, at the center with the longest name, with the longest role.
  const secretariat = committees.length && roles.length
    ? { committeeId: longest(committees).id, committeeCenterId: longest(centers).id, committeeRoleId: longest(roles).id }
    : {};
  let partyCode = "";
  for (let n = 999_000; !partyCode; n--) if (!(await prisma.member.findUnique({ where: { partyCode: String(n) } }))) partyCode = String(n);
  const long = (text: string, max: number) => text.repeat(Math.ceil(max / text.length)).slice(0, max);
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const m = await prisma.member.create({
    data: {
      partyCode,
      fullName: "عضو اختبار طباعة الحد الأقصى للبيانات",
      nameNormalized: "عضو اختبار طباعه الحد الاقصي للبيانات",
      nationalIdEncrypted: "v1:visual-test",
      nationalIdHash: `visual-${randomBytes(12).toString("hex")}`,
      nationalIdLast4: "9919",
      birthDate: d("1980-02-02"),
      gender: "MALE",
      phone: "01099999990",
      phone2: "01199999990",
      email: "longest.address.for.print@example.com",
      // Longest origin: the «أخرى» free text and the village text at their 100-character maximum.
      originGovernorateId: governorate.id,
      originDistrictOther: long("اسم مركز أو قسم غير مدرج طويل ", 100),
      originVillage: long("اسم قرية طويل جدًا ", 100),
      centerId: center.id,
      partyUnitId: center.villages[0]?.id ?? null,
      address: long("شارع طويل جدًا للاختبار، ", 200),
      positionId: position.id,
      ...secretariat,
      occupationStatus: "EMPLOYED",
      jobTitle: long("وظيفة طويلة ", 120),
      employer: long("جهة عمل طويلة ", 120),
      employerAddress: long("عنوان جهة عمل طويل ", 200),
      graduationYear: 2002,
      qualification: long("مؤهل طويل ", 120),
      educationLevel: "POSTGRADUATE",
      higherDegrees: long("ماجستير ودكتوراه ودبلومات متعددة، ", 500),
      joinDate: d("2015-01-01"),
      formType: "RENEWAL",
      idIssueDate: d("2020-01-01"),
      idExpiryDate: d("2027-01-01"),
      maritalStatus: "MARRIED",
      militaryStatus: "COMPLETED",
      hasPreviousParty: true,
      prevPartyName: long("حزب سابق طويل الاسم ", 120),
      prevPartyPosition: long("موقع تنظيمي ", 120),
      prevPartyJoinDate: d("2005-01-01"),
      prevPartyEndDate: d("2010-01-01"),
      wasParliamentMember: true,
      parliamentDistrict: long("دائرة انتخابية ", 120),
      parliamentTerm: long("الفصل التشريعي ", 60),
      hasAwards: true,
      awardBody: long("جهة منح الجائزة ", 200),
      awardDate: d("2018-01-01"),
      feeAmount: "99999.99",
      feePaidDate: d("2015-01-01"),
      feeReceiptNumber: long("R", 40),
      // Names only (no such files): the print view must not even ask for the card images.
      idCardFrontPath: "00000000-0000-4000-8000-000000000001.enc",
      idCardBackPath: "00000000-0000-4000-8000-000000000002.enc",
      attReceiptCopy: true,
      attIdCopy: true,
      attCouncilCardCopy: true,
      consentDate: d("2015-01-01"),
      consentMethod: "PAPER_FORM",
      consentRecordedById: recorder.id,
      notes: "عضو اختبار مؤقت لفحص الطباعة",
      syndicates: {
        create: Array.from({ length: 10 }, (_, i) => ({ institutionName: long(`نقابة رقم ${i + 1} `, 120), membershipNumber: long("1234567890", 40) })),
      },
    },
  });
  const activities = await prisma.activity.findMany({ take: 3, select: { id: true } });
  if (activities.length) await prisma.memberActivity.createMany({ data: activities.map((a) => ({ memberId: m.id, activityId: a.id, addedById: recorder.id })) });
  return m.id;
}

async function main() {
  if (!OUT) throw new Error("usage: print-form.ts <outDir>");
  mkdirSync(OUT, { recursive: true });
  const prisma = new PrismaClient({ log: [] });
  const browser = await chromium.launch({ channel: "chrome" });
  let failed = false;
  try {
    const busiest = await prisma.member.findFirst({
      where: { hasPreviousParty: true, wasParliamentMember: true, occupationStatus: "EMPLOYED" },
      orderBy: [{ syndicates: { _count: "desc" } }, { hasAwards: "desc" }],
      select: { id: true, _count: { select: { syndicates: true } } },
    });
    if (!busiest) throw new Error("no member with previous party + parliament found (seed the database first)");

    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await ctx.addInitScript("globalThis.__name = (f) => f");
    const page = await ctx.newPage();
    await page.goto(`${BASE}/login`);
    await page.fill("#username", process.env.SEED_ADMIN_USERNAME || "admin");
    await page.fill("#password", process.env.SEED_ADMIN_PASSWORD ?? "");
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click('button[type="submit"]')]);

    for (const [name, url] of [
      ["form-new", "/members/new"],
      ["member-file", `/members/${busiest.id}`],
      ["member-edit", `/members/${busiest.id}/edit`],
      ["print-view", `/members/${busiest.id}/print`],
    ] as const) {
      await page.goto(BASE + url, { waitUntil: "networkidle" });
      await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true, caret: "initial" });
    }

    const cardRequests: string[] = [];
    page.on("request", (r) => r.url().includes("/api/id-cards") && cardRequests.push(r.url()));
    const pages = await countPrintedPages(page, busiest.id, path.join(OUT, "print-view.pdf"));
    console.log(`busiest seeded member (syndicates: ${busiest._count.syndicates}) → ${pages} A4 page(s) — ${pages > MAX_PAGES ? "FAIL" : "ok"}`);

    const worstId = await createWorstCase(prisma);
    try {
      const worst = await countPrintedPages(page, worstId, path.join(OUT, "print-worst-case.pdf"));
      console.log(`worst case (every section, 10 syndicates, max-length texts) → ${worst} A4 page(s) — ${worst > MAX_PAGES ? "FAIL" : "ok"}`);
      const withActivities = await countPrintedPages(page, worstId, path.join(OUT, "print-worst-case-activities.pdf"), "?activities=1");
      const activitiesOk = withActivities === worst + 1;
      console.log(`worst case + activities page → ${withActivities} A4 page(s) — ${activitiesOk ? "ok" : "FAIL"} (expected ${worst + 1})`);
      console.log(`ID card images requested while printing: ${cardRequests.length} — ${cardRequests.length ? "FAIL" : "ok"}`);
      failed = pages > MAX_PAGES || worst > MAX_PAGES || !activitiesOk || cardRequests.length > 0;
    } finally {
      await prisma.memberActivity.deleteMany({ where: { memberId: worstId } }); // member → activities is Restrict
      await prisma.member.delete({ where: { id: worstId } }); // syndicates cascade
    }
  } finally {
    await browser.close();
    await prisma.$disconnect();
  }
  process.exitCode = failed ? 1 : 0;
}

main().catch((e: unknown) => {
  console.error(`print check failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
});

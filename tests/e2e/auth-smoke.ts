/**
 * Phase 4 end-to-end check against a RUNNING app (dev or `next start`), over plain HTTP like a no-JS browser:
 * submits the real login form (server action), follows redirects, reads the menu from the HTML,
 * tries forbidden URLs, logs out, triggers the lockout and the forced password change.
 *
 *   npm run test:e2e            (E2E_BASE_URL defaults to http://localhost:3000)
 *
 * Uses the seeded demo accounts; passwords come from .env and are never printed.
 * It temporarily changes the `viewer` (lockout) and `entry` (must-change-password) accounts and restores them.
 */
import { PrismaClient } from "@prisma/client";
import { decryptNationalId } from "../../src/lib/crypto";
import { navForUser } from "../../src/lib/navigation";
import type { Role } from "../../src/lib/permissions";

const BASE = (process.env.E2E_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const prisma = new PrismaClient({ log: [], errorFormat: "minimal" });
const LOGIN_ERROR = "اسم المستخدم أو كلمة المرور غير صحيحة";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

function decodeHtml(s: string): string {
  return s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/** Hidden inputs of the n-th <form> in the HTML (React puts the server-action reference there). */
function hiddenInputs(html: string, formIndex = 0): [string, string][] {
  const forms = [...html.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/g)];
  const body = forms[formIndex]?.[1] ?? "";
  return [...body.matchAll(/<input\b[^>]*type="hidden"[^>]*>/g)].map((m) => {
    const tag = m[0];
    const name = decodeHtml(tag.match(/\bname="([^"]*)"/)?.[1] ?? "");
    const value = decodeHtml(tag.match(/\bvalue="([^"]*)"/)?.[1] ?? "");
    return [name, value];
  });
}

async function get(path: string, cookie?: string) {
  const res = await fetch(BASE + path, { redirect: "manual", headers: cookie ? { cookie } : {} });
  return { status: res.status, location: res.headers.get("location"), html: await res.text(), setCookie: res.headers.getSetCookie() };
}

async function submitForm(pagePath: string, fields: Record<string, string>, cookie?: string, formIndex = 0) {
  const page = await get(pagePath, cookie);
  const body = new FormData();
  for (const [k, v] of hiddenInputs(page.html, formIndex)) body.append(k, v);
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  const res = await fetch(BASE + pagePath, {
    method: "POST",
    body,
    redirect: "manual",
    headers: { origin: BASE, ...(cookie ? { cookie } : {}) },
  });
  const sid = res.headers.getSetCookie().find((c) => c.startsWith("sid="));
  return {
    status: res.status,
    location: res.headers.get("location"),
    html: await res.text(),
    cookie: sid ? sid.split(";")[0]! : undefined,
    setCookieRaw: sid ?? "",
  };
}

function navHrefs(html: string): string[] {
  // The desktop sidebar is rendered once on the server; the drawer copy only renders when opened.
  return [...new Set([...html.matchAll(/data-nav="([^"]+)"/g)].map((m) => m[1]!))];
}

function pathOf(location: string | null): string {
  if (!location) return "";
  return new URL(location, BASE).pathname + new URL(location, BASE).search;
}

async function login(username: string, password: string, next?: string) {
  return submitForm(next ? `/login?next=${encodeURIComponent(next)}` : "/login", { username, password });
}

async function main() {
  const adminUser = (process.env.SEED_ADMIN_USERNAME || "admin").toLowerCase();
  const adminPw = process.env.SEED_ADMIN_PASSWORD;
  const demoPw = process.env.SEED_DEMO_PASSWORD;
  if (!adminPw || !demoPw) throw new Error("SEED_ADMIN_PASSWORD / SEED_DEMO_PASSWORD missing in .env");

  // -- no session --------------------------------------------------------------------------------
  const anon = await get("/members");
  check("no cookie: /members → /login?next=/members", anon.status === 307 && pathOf(anon.location) === "/login?next=%2Fmembers", `${anon.status} ${pathOf(anon.location)}`);
  const anonApi = await get("/api/photos/x");
  check("no cookie: /api/* → 401", anonApi.status === 401);
  const fake = await get("/members", "sid=not-a-real-session");
  check("fake cookie: server rejects it → /login", fake.status === 307 && pathOf(fake.location).startsWith("/login"));
  const loginPage = await get("/login");
  check("login page: 200, RTL, CSP nonce on scripts", loginPage.status === 200 && loginPage.html.includes('dir="rtl"') && /<script[^>]+nonce=/.test(loginPage.html));

  // -- each role ---------------------------------------------------------------------------------
  // Phase 5 admin-only pages, typed directly (including sub-pages and query strings).
  const adminOnly = [
    "/users", "/users/new", `/users/${encodeURIComponent((await prisma.user.findFirstOrThrow({ where: { username: adminUser } })).id)}`,
    "/settings/centers", "/settings/villages", "/settings/villages?center=1", "/settings/positions", "/settings/committees", "/settings/committee-roles",
    "/settings/origins", "/settings/origins?gov=18",
    "/audit", "/audit?action=auth.login&page=2",
  ];
  const accounts: { username: string; password: string; role: Role; canExport: boolean; forbidden: string[] }[] = [
    { username: adminUser, password: adminPw, role: "SUPER_ADMIN", canExport: true, forbidden: [] },
    { username: "org", password: demoPw, role: "ORG_ADMIN", canExport: true, forbidden: adminOnly },
    { username: "entry", password: demoPw, role: "DATA_ENTRY", canExport: false, forbidden: [...adminOnly, "/reports", "/import", "/corrections"] },
    { username: "viewer", password: demoPw, role: "READ_ONLY", canExport: false, forbidden: [...adminOnly, "/reports", "/import", "/corrections"] },
  ];

  for (const a of accounts) {
    const res = await login(a.username, a.password);
    check(`${a.username}: login → 303 /`, res.status === 303 && pathOf(res.location) === "/" && !!res.cookie, `${res.status} ${pathOf(res.location)}`);
    if (!res.cookie) continue;
    check(`${a.username}: cookie httpOnly + SameSite=Strict`, /HttpOnly/i.test(res.setCookieRaw) && /SameSite=Strict/i.test(res.setCookieRaw));

    const home = await get("/", res.cookie);
    const expected = navForUser({ role: a.role, canExport: a.canExport }).flatMap((s) => s.items.map((i) => i.href));
    const shown = navHrefs(home.html);
    check(`${a.username}: menu shows exactly the allowed items (${shown.length})`, JSON.stringify(shown) === JSON.stringify(expected), shown.join(" "));

    let allowedOk = true;
    for (const href of expected) {
      const page = await get(href, res.cookie);
      if (page.status !== 200) {
        allowedOk = false;
        console.log(`      ${href} → ${page.status} ${pathOf(page.location)}`);
      }
    }
    check(`${a.username}: every menu page opens (200)`, allowedOk);

    if (a.role === "SUPER_ADMIN") {
      let subOk = true;
      for (const href of adminOnly) {
        const page = await get(href, res.cookie);
        if (page.status !== 200) {
          subOk = false;
          console.log(`      ${href} → ${page.status} ${pathOf(page.location)}`);
        }
      }
      check(`admin: Phase 5 pages incl. sub-pages and filters open (${adminOnly.length})`, subOk);
      const villages = await get("/settings/villages", res.cookie);
      check("admin: villages page lists seeded villages", (villages.html.match(/<tr[^>]*data-item=/g) ?? []).length > 50);
      const origins = await get("/settings/origins", res.cookie);
      check("admin: origins page lists the 27 governorates and their units", (origins.html.match(/<tr[^>]*data-item=/g) ?? []).length > 27 && origins.html.includes("أسيوط"));
      const units = await get("/settings/units", res.cookie);
      check("admin: the removed party-units page is gone (404)", units.status === 404, String(units.status));
      const audit = await get("/audit?action=auth.login", res.cookie);
      const auditRows = (audit.html.match(/<tr[^>]*data-audit-row/g) ?? []).length;
      check("admin: audit filter shows login rows (≤ 50 per page)", auditRows > 0 && auditRows <= 50, String(auditRows));
      const missing = await get("/users/does-not-exist", res.cookie);
      check("admin: unknown user id → 404", missing.status === 404, String(missing.status));
    }

    let forbiddenOk = true;
    for (const href of a.forbidden) {
      const page = await get(href, res.cookie);
      if (!(page.status === 307 && pathOf(page.location) === "/forbidden")) {
        forbiddenOk = false;
        console.log(`      ${href} → ${page.status} ${pathOf(page.location)}`);
      }
    }
    if (a.forbidden.length) check(`${a.username}: typed URLs outside the role → /forbidden (${a.forbidden.length})`, forbiddenOk);

    if (a.role === "DATA_ENTRY") {
      // Logout: the user menu's hidden form is the only form on the page.
      const out = await submitForm("/", {}, res.cookie, 0);
      check("logout → /login", out.status === 303 && pathOf(out.location) === "/login", `${out.status} ${pathOf(out.location)}`);
      const after = await get("/", res.cookie);
      check("old cookie no longer works after logout", after.status === 307 && pathOf(after.location).startsWith("/login"));
    }
  }

  // -- next= redirect and open-redirect protection -----------------------------------------------
  const nextOk = await login("org", demoPw, "/activities");
  check("login with next=/activities → /activities", pathOf(nextOk.location) === "/activities", pathOf(nextOk.location));
  const nextBad = await login("org", demoPw, "//evil.example");
  check("login with next=//evil.example → / (blocked)", pathOf(nextBad.location) === "/", pathOf(nextBad.location));

  // -- generic errors ----------------------------------------------------------------------------
  const unknown = await login("no-such-user", "whatever123");
  const wrong = await login("org", "wrong-password-1");
  check("unknown user and wrong password show the same generic error", unknown.status === 200 && wrong.status === 200 && unknown.html.includes(LOGIN_ERROR) && wrong.html.includes(LOGIN_ERROR));
  await prisma.user.update({ where: { username: "org" }, data: { failedLoginCount: 0 } });

  // -- lockout (viewer) --------------------------------------------------------------------------
  try {
    for (let i = 1; i <= 5; i++) await login("viewer", `wrong-password-${i}`);
    const locked = await prisma.user.findUniqueOrThrow({ where: { username: "viewer" }, select: { lockedUntil: true } });
    const minutes = locked.lockedUntil ? (locked.lockedUntil.getTime() - Date.now()) / 60_000 : 0;
    check("5 wrong passwords lock the account for ~15 minutes", minutes > 14 && minutes <= 15, `${minutes.toFixed(1)} min`);
    const whileLocked = await login("viewer", demoPw);
    check("correct password while locked is refused with the generic error", whileLocked.status === 200 && whileLocked.html.includes(LOGIN_ERROR) && !whileLocked.cookie);
  } finally {
    await prisma.user.update({ where: { username: "viewer" }, data: { failedLoginCount: 0, lockedUntil: null } });
  }
  const unlocked = await login("viewer", demoPw);
  check("after the lock is cleared, viewer can log in again", unlocked.status === 303);

  // -- forced password change (entry) -------------------------------------------------------------
  try {
    await prisma.user.update({ where: { username: "entry" }, data: { mustChangePassword: true } });
    const res = await login("entry", demoPw);
    check("must-change user: login → /change-password", pathOf(res.location) === "/change-password", pathOf(res.location));
    const other = await get("/members", res.cookie);
    check("must-change user: other pages → /change-password", other.status === 307 && pathOf(other.location) === "/change-password");
    const weak = await submitForm("/change-password", { currentPassword: demoPw, newPassword: "short", confirmPassword: "short" }, res.cookie);
    check("weak new password is rejected with a message", weak.status === 200 && weak.html.includes("كلمة المرور يجب أن تكون"));
  } finally {
    await prisma.user.update({ where: { username: "entry" }, data: { mustChangePassword: false } });
  }

  // -- Phase 6: member pages, scope, field rules, photo route, audited full-ID print ----------------
  {
    const [adminS, entryS, viewerS] = [await login(adminUser, adminPw), await login("entry", demoPw), await login("viewer", demoPw)];
    const scopeOf = async (username: string) =>
      (await prisma.userCenter.findMany({ where: { user: { username } }, select: { centerId: true } })).map((c) => c.centerId);
    const entryCenters = await scopeOf("entry");
    const viewerCenters = await scopeOf("viewer");
    const pick = { id: true, partyCode: true, phone: true, birthDate: true, nationalIdEncrypted: true } as const;
    const inEntry = await prisma.member.findFirstOrThrow({ where: { centerId: { in: entryCenters } }, select: pick });
    const outEntry = await prisma.member.findFirstOrThrow({ where: { centerId: { notIn: entryCenters } }, select: pick });
    const inViewer = await prisma.member.findFirstOrThrow({ where: { centerId: { in: viewerCenters } }, select: pick });

    let ok = true;
    for (const p of ["/members", "/members/new", `/members/${inEntry.id}`, `/members/${inEntry.id}/edit`, `/members/${inEntry.id}/print`, "/corrections", "/corrections?status=ALL"]) {
      const r = await get(p, adminS.cookie);
      if (r.status !== 200) {
        ok = false;
        console.log(`      ${p} → ${r.status}`);
      }
    }
    check("admin: member list, new, file, edit, print and corrections open (200)", ok);
    check("admin: unknown member id → 404", (await get("/members/no-such-member", adminS.cookie)).status === 404);
    const list = await get(`/members?q=${inEntry.partyCode}`, adminS.cookie);
    check("member list finds a member by party code", list.html.includes(`/members/${inEntry.id}`) && (list.html.match(/<tr[^>]*data-member-row/g) ?? []).length === 1);

    const own = await get(`/members/${inEntry.id}`, entryS.cookie);
    check("entry: member in own center opens, with phone", own.status === 200 && own.html.includes(inEntry.phone));
    let forbiddenOk = true;
    for (const p of [`/members/${outEntry.id}`, `/members/${outEntry.id}/edit`, `/members/${outEntry.id}/print`]) {
      const r = await get(p, entryS.cookie);
      if (!(r.status === 307 && pathOf(r.location) === "/forbidden")) {
        forbiddenOk = false;
        console.log(`      ${p} → ${r.status} ${pathOf(r.location)}`);
      }
    }
    check("entry: member of another center → /forbidden (file, edit, print)", forbiddenOk);
    check("entry: photo of a member in another center → 403", (await get(`/api/photos/${outEntry.id}`, entryS.cookie)).status === 403);
    check("photo route: member without photo → 404, never cacheable", (await get(`/api/photos/${inEntry.id}`, adminS.cookie)).status === 404);

    const vFile = await get(`/members/${inViewer.id}`, viewerS.cookie);
    check("viewer: member file opens without phone or edit button", vFile.status === 200 && !vFile.html.includes(inViewer.phone) && !vFile.html.includes(`/members/${inViewer.id}/edit`));
    const vNew = await get("/members/new", viewerS.cookie);
    check("viewer: /members/new → /forbidden", vNew.status === 307 && pathOf(vNew.location) === "/forbidden");

    const fullId = decryptNationalId(inViewer.nationalIdEncrypted);
    const vPrint = await get(`/members/${inViewer.id}/print?fullId=1`, viewerS.cookie);
    check("viewer: print ignores fullId=1 (ID stays masked)", vPrint.status === 200 && !vPrint.html.includes(fullId) && vPrint.html.includes(fullId.slice(0, 4) + "*******"));
    const before = await prisma.auditLog.count({ where: { action: "member.printFullId", entityId: inViewer.id } });
    const aPrint = await get(`/members/${inViewer.id}/print?fullId=1`, adminS.cookie);
    const after = await prisma.auditLog.count({ where: { action: "member.printFullId", entityId: inViewer.id } });
    check("admin: print with full ID shows it and is audited", aPrint.html.includes(fullId) && after === before + 1);
    const plainPrint = await get(`/members/${inViewer.id}/print`, adminS.cookie);
    check("print header has the party logo; ID masked by default", plainPrint.html.includes("/brand/logo.png") && !plainPrint.html.includes(fullId));
    check(
      "print: official declaration, paper-form decision box, no activities page by default",
      plainPrint.html.includes("بإطلاعي التام على النظام الأساسي للحزب") &&
        plainPrint.html.includes("توقيع محصل الاشتراك أو إرفاق إيصال السداد") &&
        !plainPrint.html.includes("قبول العضوية") &&
        !plainPrint.html.includes("data-activities-page"),
    );
    const actPrint = await get(`/members/${inViewer.id}/print?activities=1`, viewerS.cookie);
    check("print: ?activities=1 adds the activities page (also for Read Only)", actPrint.status === 200 && actPrint.html.includes("data-activities-page"));
  }

  // -- Phase 7: quick search, members list, advanced search, browse, print list, export -------------
  {
    const [adminS, orgS, entryS, viewerS] = [await login(adminUser, adminPw), await login("org", demoPw), await login("entry", demoPw), await login("viewer", demoPw)];
    const entryCenters = (await prisma.userCenter.findMany({ where: { user: { username: "entry" } }, select: { centerId: true } })).map((c) => c.centerId);
    const dairut = await prisma.center.findFirstOrThrow({ where: { name: "ديروط" }, select: { id: true } });
    const village = await prisma.village.findFirstOrThrow({ where: { centerId: dairut.id, members: { some: {} } }, select: { id: true, name: true } });
    const other = await prisma.center.findFirstOrThrow({ where: { id: { notIn: entryCenters } }, select: { id: true } });
    const withPhone = await prisma.member.findFirstOrThrow({ where: { centerId: { in: entryCenters } }, select: { id: true, phone: true } });
    const json = async (path: string, cookie?: string) => {
      const r = await fetch(BASE + path, { headers: cookie ? { cookie } : {} });
      return { status: r.status, cache: r.headers.get("cache-control"), body: r.status === 200 ? ((await r.json()) as { results: { id: string; center: string | null }[] }) : null };
    };

    check("quick search API: no cookie → 401", (await json("/api/search/quick?q=احمد")).status === 401);
    const qs = await json(`/api/search/quick?q=${encodeURIComponent("احمد")}`, adminS.cookie);
    check("quick search: 'احمد' → up to 8 results, never cached", qs.status === 200 && qs.body!.results.length === 8 && qs.cache === "private, no-store");
    const t0 = performance.now();
    await json(`/api/search/quick?q=${encodeURIComponent("محمد علي")}`, adminS.cookie);
    const ms = performance.now() - t0;
    check("quick search answers in < 300 ms over HTTP", ms < 300, `${ms.toFixed(0)} ms`);
    const qsEntry = await json(`/api/search/quick?q=${encodeURIComponent("احمد")}`, entryS.cookie);
    check("quick search (entry): only ديروط members", qsEntry.body!.results.length > 0 && qsEntry.body!.results.every((r) => r.center === "ديروط"));
    const byPhoneEntry = await json(`/api/search/quick?q=${withPhone.phone}`, entryS.cookie);
    const byPhoneViewer = await json(`/api/search/quick?q=${withPhone.phone}`, viewerS.cookie);
    check("quick search by phone: entry finds the member, Read Only can't search phones", byPhoneEntry.body!.results.some((r) => r.id === withPhone.id) && byPhoneViewer.body!.results.length === 0);
    const shell = await get("/", adminS.cookie);
    check("top bar has the live quick search box", shell.html.includes("data-quick-search") && !shell.html.includes("(قريبًا)"));

    const variants = await Promise.all(["احمد", "أحمد"].map((q) => get(`/members?q=${encodeURIComponent(q)}`, adminS.cookie)));
    const count = (html: string) => Number(html.match(/data-result-count="(\d+)"/)?.[1] ?? -1);
    check("members list: 'احمد' and 'أحمد' give the same count", count(variants[0]!.html) > 0 && count(variants[0]!.html) === count(variants[1]!.html), String(count(variants[0]!.html)));
    const sorted = await get(`/members?center=${dairut.id}&status=ACTIVE&sort=name`, adminS.cookie);
    check("members list: center + status + sort filters work", sorted.status === 200 && count(sorted.html) > 0);

    const searchIdle = await get("/search", adminS.cookie);
    check("advanced search: no results before pressing بحث", searchIdle.status === 200 && !searchIdle.html.includes("data-member-row") && searchIdle.html.includes("اضغط «بحث»"));
    const searchRun = await get(`/search?run=1&name=${encodeURIComponent("احمد")}&center=${dairut.id}&size=50&sort=activities`, adminS.cookie);
    check("advanced search: URL state → results, 50 per page", searchRun.status === 200 && (searchRun.html.match(/<tr[^>]*data-member-row/g) ?? []).length > 0 && count(searchRun.html) > 0);
    const searchEntry = await get(`/search?run=1&center=${other.id}`, entryS.cookie);
    check("advanced search (entry): another center's filter → 0 results", count(searchEntry.html) === 0);
    check("advanced search (viewer): no phone filter", !(await get("/search", viewerS.cookie)).html.includes('name="phone"'));

    const browse = await get("/browse", adminS.cookie);
    check("browse (admin): 13 center cards + «أمانة المحافظة» card + tree", (browse.html.match(/data-center-card="\d+"/g) ?? []).length === 13 && browse.html.includes('data-center-card="none"') && browse.html.includes("data-browse-tree"));
    const browseEntry = await get("/browse", entryS.cookie);
    check("browse (entry): only own center card, no «أمانة المحافظة»", (browseEntry.html.match(/data-center-card="/g) ?? []).length === entryCenters.length && !browseEntry.html.includes('data-center-card="none"'));
    const villages = await get(`/browse/${dairut.id}`, adminS.cookie);
    check("browse: ديروط → villages page lists village cards + «بدون قرية محددة»", villages.html.includes(`data-village-card="${village.id}"`) && villages.html.includes('data-village-card="none"'));
    const vPage = await get(`/browse/${dairut.id}/${village.id}`, adminS.cookie);
    const vRows = (vPage.html.match(/<tr[^>]*data-member-row/g) ?? []).length;
    const vTotal = await prisma.member.count({ where: { centerId: dairut.id, partyUnitId: village.id } });
    check("browse: village page shows only that village's members (count matches DB)", count(vPage.html) === vTotal && vRows === Math.min(25, vTotal), `${count(vPage.html)} / ${vTotal}`);
    check("browse: breadcrumb links back to /browse and to the center", vPage.html.includes('href="/browse"') && vPage.html.includes(`href="/browse/${dairut.id}"`));
    let browseForbidden = true;
    for (const p of [`/browse/${other.id}`, `/browse/${other.id}/members`, "/browse/none/members"]) {
      const r = await get(p, entryS.cookie);
      if (!(r.status === 307 && pathOf(r.location) === "/forbidden")) {
        browseForbidden = false;
        console.log(`      ${p} → ${r.status} ${pathOf(r.location)}`);
      }
    }
    check("browse (entry): another center / «أمانة المحافظة» by URL → /forbidden", browseForbidden);
    check("browse: unknown center → 404", (await get("/browse/999999/members", adminS.cookie)).status === 404);
    const noneList = await get("/browse/none/members", adminS.cookie);
    check("browse (admin): «أمانة المحافظة» member list opens", noneList.status === 200 && count(noneList.html) === (await prisma.member.count({ where: { centerId: null } })));

    const print = await get(`/browse/${dairut.id}/${village.id}/print`, entryS.cookie);
    const printRows = (print.html.match(/<tr[^>]*data-print-row/g) ?? []).length;
    check("print list: all village members, no phone numbers", print.status === 200 && printRows === vTotal && !print.html.includes(withPhone.phone), `${print.status} ${pathOf(print.location)} rows=${printRows}/${vTotal}`);

    const exportPath = `/api/browse/export?center=${dairut.id}&unit=${village.id}`;
    check("export: entry (no export permission) → 403", (await get(exportPath, entryS.cookie)).status === 403);
    check("export button hidden for entry, shown for org", !(await get(`/browse/${dairut.id}/${village.id}`, entryS.cookie)).html.includes("data-export-link") && (await get(`/browse/${dairut.id}/${village.id}`, orgS.cookie)).html.includes("data-export-link"));
    const auditBefore = await prisma.auditLog.count({ where: { action: "member.export" } });
    const exp = await fetch(BASE + exportPath, { headers: { cookie: orgS.cookie ?? "" } });
    const bytes = new Uint8Array(await exp.arrayBuffer()); // .text() would drop the BOM while decoding
    const hasBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
    const csv = new TextDecoder().decode(bytes);
    check(
      "export (org with canExport): CSV with BOM, header + one row per member, audited",
      exp.status === 200 && (exp.headers.get("content-disposition") ?? "").includes(".csv") && hasBom &&
        csv.trim().split("\r\n").length === vTotal + 1 && (await prisma.auditLog.count({ where: { action: "member.export" } })) === auditBefore + 1,
      `${exp.status} lines=${csv.trim().split("\r\n").length}/${vTotal + 1} bom=${hasBom}`,
    );
    check("export (org, all centers): any center's group → 200", (await get(`/api/browse/export?center=${other.id}`, orgS.cookie)).status === 200);
  }

  // -- audit -------------------------------------------------------------------------------------
  const since = new Date(Date.now() - 10 * 60_000);
  const actions = await prisma.auditLog.groupBy({ by: ["action"], where: { createdAt: { gte: since } }, _count: true });
  const has = (a: string) => actions.some((x) => x.action === a);
  check("audit has login, failed login, lock and logout entries", ["auth.login", "auth.login.failed", "auth.login.locked", "auth.logout"].every(has), actions.map((a) => `${a.action}=${a._count}`).join(" "));
  const leaked = await prisma.auditLog.count({
    where: { createdAt: { gte: since }, OR: [{ summary: { contains: demoPw } }, { summary: { contains: "wrong-password" } }] },
  });
  check("no password text in audit summaries", leaked === 0);

  console.log(failures === 0 ? "\nALL E2E CHECKS PASSED" : `\n${failures} E2E CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main()
  .catch((e: unknown) => {
    console.error(`e2e failed to run: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

/**
 * Phase 6 end-to-end check of the member SERVER ACTIONS against a running app, sent exactly like the browser
 * sends them (React's encodeReply format: field "0" = JSON args, FormData fields prefixed "_1_", header Next-Action).
 * Creates one synthetic member as `entry` (with a photo), edits it, checks the change log + duplicate block,
 * then deletes everything it created. Action ids come from the build's server-reference manifest.
 *
 *   npm run test:e2e:members     (after `npm run build` + `npm start`; E2E_BASE_URL defaults to http://localhost:3000)
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { hashNationalId } from "../../src/lib/crypto";
import { idCardDir, shredIdCardImage } from "../../src/server/id-cards";
import { photoDir } from "../../src/server/photos";

const BASE = (process.env.E2E_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const prisma = new PrismaClient({ log: [], errorFormat: "minimal" });
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

function actionId(name: string): string {
  const dir = process.env.NEXT_DIST_DIR || ".next";
  const m = JSON.parse(readFileSync(path.join(dir, "server", "server-reference-manifest.json"), "utf8")) as {
    node: Record<string, { exportedName?: string; filename?: string }>;
  };
  const hit = Object.entries(m.node).find(([, v]) => v.exportedName === name && v.filename?.includes("members"));
  if (!hit) throw new Error(`action ${name} not in the build manifest — run npm run build first`);
  return hit[0];
}

async function login(username: string, password: string): Promise<string> {
  const page = await fetch(`${BASE}/login`).then((r) => r.text());
  const body = new FormData();
  for (const m of page.matchAll(/<input\b[^>]*type="hidden"[^>]*>/g)) {
    const name = m[0].match(/\bname="([^"]*)"/)?.[1];
    if (name) body.append(name.replace(/&quot;/g, '"'), (m[0].match(/\bvalue="([^"]*)"/)?.[1] ?? "").replace(/&quot;/g, '"'));
  }
  body.append("username", username);
  body.append("password", password);
  const res = await fetch(`${BASE}/login`, { method: "POST", body, redirect: "manual", headers: { origin: BASE } });
  const sid = res.headers.getSetCookie().find((c) => c.startsWith("sid="));
  if (!sid) throw new Error(`login failed for ${username}`);
  return sid.split(";")[0]!;
}

/** Call a server action whose args are (prevState, formData) — as useActionState does. */
async function callFormAction(page: string, id: string, cookie: string, fields: Record<string, string | Blob>, boundArgs: unknown[] = []) {
  // The edit form carries the version of the data it was opened with.
  if (page.endsWith("/edit") && !fields.version) {
    const html = await fetch(BASE + page, { headers: { cookie } }).then((r) => r.text());
    fields = { ...fields, version: html.match(/name="version" value="([^"]+)"/)?.[1] ?? "" };
  }
  const body = new FormData();
  const formRef = 1; // React numbers extra reply parts from 1; bound args stay inline in part "0"
  for (const [k, v] of Object.entries(fields)) body.append(`_${formRef}_${k}`, v); // this React build: "_<id>_<field>"
  // The root part "0" goes LAST (as React's encodeReply does): the server resolves "$K1" as soon as "0" arrives.
  body.append("0", JSON.stringify([...boundArgs, { status: "idle" }, `$K${formRef.toString(16)}`]));
  const res = await fetch(BASE + page, {
    method: "POST",
    body,
    redirect: "manual",
    headers: { "Next-Action": id, Accept: "text/x-component", origin: BASE, cookie },
  });
  return { status: res.status, redirect: res.headers.get("x-action-redirect"), text: await res.text() };
}

/** Call a server action with plain (JSON) arguments. */
async function callAction(page: string, id: string, cookie: string, args: unknown[]) {
  const res = await fetch(BASE + page, {
    method: "POST",
    body: JSON.stringify(args),
    redirect: "manual",
    headers: { "Next-Action": id, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", origin: BASE, cookie },
  });
  return { status: res.status, redirect: res.headers.get("x-action-redirect"), text: await res.text() };
}

/** Random noise as PNG: does not compress, so the size is about side × side × 3 bytes. */
async function noise(side: number, name: string): Promise<File> {
  const png = await sharp(randomBytes(side * side * 3), { raw: { width: side, height: side, channels: 3 } }).png().toBuffer();
  return new File([new Uint8Array(png)], name, { type: "image/png" });
}

async function checkIdCard(memberId: string, partyCode: string, entry: string, demoPw: string) {
  const m = await prisma.member.findUniqueOrThrow({ where: { id: memberId } });
  const onDisk = (n: string | null) => !!n && existsSync(path.join(idCardDir(), n));
  check("ID card: both sides stored as encrypted files, attachment box ticked by itself", onDisk(m.idCardFrontPath) && onDisk(m.idCardBackPath) && m.attIdCopy);
  const head = readFileSync(path.join(idCardDir(), m.idCardFrontPath!)).toString("latin1", 0, 4);
  check("ID card: the file on disk is ciphertext", head === "IDC1", head);

  const admin = await login(process.env.SEED_ADMIN_USERNAME || "admin", process.env.SEED_ADMIN_PASSWORD ?? "");
  const viewer = await login("viewer", demoPw);
  const url = `${BASE}/api/id-cards/${memberId}/front`;
  const get = (u: string, cookie?: string) => fetch(u, { redirect: "manual", headers: cookie ? { cookie } : {} });
  const views = () => prisma.auditLog.count({ where: { action: "idCard.view", entityId: memberId } });
  const denied = [(await get(url)).status, (await get(url, entry)).status, (await get(url, viewer)).status];
  check("ID card route: no login 401, Data Entry 403 (even own upload), Read Only 403, none audited as a view", denied.join() === "401,403,403" && (await views()) === 0, denied.join());
  const ok = await get(url, admin);
  const meta = await sharp(Buffer.from(await ok.arrayBuffer())).metadata();
  check("ID card route: admin gets the image, no-store, audited", ok.status === 200 && meta.format === "webp" && ok.headers.get("cache-control") === "private, no-store" && (await views()) === 1);
  check("ID card route: unknown side → 404", (await get(url.replace("front", "other"), admin)).status === 404);

  const html = async (p: string, cookie: string) => (await get(BASE + p, cookie)).text();
  const [adminFile, entryFile] = [await html(`/members/${memberId}`, admin), await html(`/members/${memberId}`, entry)];
  check("member file: status for admin and Data Entry; file names never sent", [adminFile, entryFile].every((h) => h.includes("وش ✓ / ضهر ✓") && !h.includes(m.idCardFrontPath!)));
  // Read Only, with the member IN scope (the demo viewer has another center, where a "forbidden" page would prove nothing).
  const { centers } = await prisma.user.findUniqueOrThrow({ where: { username: "viewer" }, select: { centers: true } });
  await prisma.member.update({ where: { id: memberId }, data: { centerId: centers[0]!.centerId, partyUnitId: null } });
  try {
    const viewerFile = await html(`/members/${memberId}`, viewer);
    check("member file: Read Only opens it but gets no card status or button", viewerFile.includes(m.fullName) && !viewerFile.includes("data-id-card-status") && !viewerFile.includes("canView"));
    const inScope = (await get(url, viewer)).status;
    check("ID card route: Read Only 403 even in scope", inScope === 403, String(inScope));
  } finally {
    await prisma.member.update({ where: { id: memberId }, data: { centerId: m.centerId, partyUnitId: m.partyUnitId } });
  }
  check("member file: «عرض» for admin only", /"canView":true|\\"canView\\":true/.test(adminFile) && !/canView\\?":true/.test(entryFile));
  const prints = [await html(`/members/${memberId}/print`, admin), await html(`/members/${memberId}/print?fullId=1&activities=1`, admin)];
  check("print view never contains the card images (with or without the full ID)", prints.every((h) => h.includes("data-print-form") && !h.includes("id-cards") && !h.includes(".enc") && !h.includes("data-id-card")));
  const edit = await html(`/members/${memberId}/edit`, entry);
  check("edit form (Data Entry): upload fields, no stored image", edit.includes('name="idCardFront"') && !edit.includes("/api/id-cards/"));

  const del = actionId("deleteIdCardImageAction");
  const no = await callAction(`/members/${memberId}`, del, entry, [memberId, "front"]);
  check("delete by Data Entry → refused", !!no.redirect?.includes("/forbidden") && onDisk(m.idCardFrontPath), no.redirect ?? String(no.status));
  await callAction(`/members/${memberId}`, del, admin, [memberId, "front"]);
  const after = await prisma.member.findUniqueOrThrow({ where: { id: memberId } });
  const log = await prisma.auditLog.findFirst({ where: { action: "idCard.delete", entityId: memberId } });
  check("delete by admin → file removed, audited", after.idCardFrontPath === null && !onDisk(m.idCardFrontPath) && onDisk(m.idCardBackPath) && JSON.stringify(log?.details).includes(partyCode));
}

async function main() {
  const demoPw = process.env.SEED_DEMO_PASSWORD;
  if (!demoPw) throw new Error("SEED_DEMO_PASSWORD missing in .env");
  const cookie = await login("entry", demoPw);
  const entry = await prisma.user.findUniqueOrThrow({ where: { username: "entry" }, include: { centers: true } });
  const centerId = entry.centers[0]!.centerId;
  const position = await prisma.partyPosition.findFirstOrThrow({ orderBy: { sortOrder: "asc" } });
  const asyut = await prisma.originGovernorate.findFirstOrThrow({ where: { code: "EGY.018" }, include: { districts: { take: 1, orderBy: { id: "asc" } } } });
  const cairo = await prisma.originGovernorate.findFirstOrThrow({ where: { code: "EGY.001" }, include: { districts: { take: 1, orderBy: { id: "asc" } } } });

  // Unused synthetic national ID (serial 99xx) and party code.
  // C=2, born 1985-06-07, governorate 25 (Asyut), serial 99xx (clearly fake), last digit 5.
  let nationalId = "";
  for (let serial = 9999; serial >= 9900 && !nationalId; serial--) {
    const candidate = `2850607${"25"}${serial}5`;
    if (!(await prisma.member.findUnique({ where: { nationalIdHash: hashNationalId(candidate) } }))) nationalId = candidate;
  }
  if (!nationalId) throw new Error("no free synthetic national ID");
  let partyCode = "";
  for (let n = 999999; !partyCode; n--) if (!(await prisma.member.findUnique({ where: { partyCode: String(n) } }))) partyCode = String(n);
  const name = "عضو اختبار آلي للنظام";

  // Near the maximum on purpose (≈ 2.9 + 4.8 + 4.8 MB): Next.js cuts requests at 10 MB unless next.config.ts raises it.
  const [photo, front, back] = await Promise.all([noise(980, "p.png"), noise(1260, "f.png"), noise(1260, "b.png")]);
  const base = {
    fullName: name, nationalId, partyCode, phone: "01099999999", centerId: String(centerId), positionId: String(position.id),
    originGovernorateId: String(asyut.id), originDistrictId: String(asyut.districts[0]!.id), originVillage: "قرية اختبار آلي",
    occupationStatus: "STUDENT", academicYear: "3", university: "جامعة أسيوط", joinDate: "2015-01-01",
    consentDate: "2015-01-01", consentMethod: "PAPER_FORM", formType: "RENEWAL", maritalStatus: "SINGLE",
    hasPreviousParty: "yes", prevPartyName: "حزب سابق (تجريبي) أ", idIssueDate: "2020-03-01", idExpiryDate: "2027-03-01",
  };
  let memberId: string | null = null;
  try {
    // 1. validation error comes back as state (no redirect)
    const bad = await callFormAction("/members/new", actionId("createMemberAction"), cookie, { ...base, academicYear: "" });
    check("create with a missing required field → no save, error returned", bad.status === 200 && !bad.redirect && bad.text.includes("academicYear"), process.env.E2E_DEBUG ? bad.text.slice(0, 400) : "");

    // 2. valid create with photo → redirect to the member file
    const ok = await callFormAction("/members/new", actionId("createMemberAction"), cookie, {
      ...base,
      photo,
      idCardFront: front,
      idCardBack: back,
    });
    memberId = ok.redirect?.match(/\/members\/([^?;]+)/)?.[1] ?? null;
    check("the request was larger than 10 MB", photo.size + front.size + back.size > 10.5 * 1024 * 1024);
    check("create (entry, own center, with photo + both card sides) → redirect to the new member file", !!memberId && ok.redirect!.includes("saved=created"), ok.redirect ?? String(ok.status));
    if (!memberId) return;
    const m = await prisma.member.findUniqueOrThrow({ where: { id: memberId } });
    check("photo saved as WebP ≤ 600px", !!m.photoPath && (await sharp(readFileSync(path.join(photoDir(), m.photoPath))).metadata()).width! <= 600);
    const img = await fetch(`${BASE}/api/photos/${memberId}?size=thumb`, { headers: { cookie } });
    check("photo route serves it privately", img.status === 200 && img.headers.get("content-type") === "image/webp" && img.headers.get("cache-control") === "private, no-store");

    await checkIdCard(memberId, partyCode, cookie, demoPw);

    // 2b. a scoped user can't leave the party center empty (أمانة المحافظة), and the district must match the governorate
    const noCenter = await callFormAction("/members/new", actionId("createMemberAction"), cookie, { ...base, nationalId: "", centerId: "" });
    check("entry: empty party center → refused (centerId error)", !noCenter.redirect && noCenter.text.includes("centerId"));
    const wrongDistrict = await callFormAction(`/members/${memberId}/edit`, actionId("updateMemberAction"), cookie, { ...base, nationalId: "", originGovernorateId: String(cairo.id) }, [memberId]);
    check("district of another governorate → refused (originDistrictId error)", !wrongDistrict.redirect && wrongDistrict.text.includes("originDistrictId"));
    const other = await callFormAction(`/members/${memberId}/edit`, actionId("updateMemberAction"), cookie, {
      ...base, nationalId: "", originGovernorateId: String(cairo.id), originDistrictId: "other", originDistrictOther: "حي اختبار آلي",
    }, [memberId]);
    const moved = await prisma.member.findUniqueOrThrow({ where: { id: memberId } });
    check("«أخرى» saves the free text, no listed district", !!other.redirect && moved.originDistrictId === null && moved.originDistrictOther === "حي اختبار آلي" && moved.originGovernorateId === cairo.id);
    const otherLog = await prisma.memberChangeLog.findFirst({ where: { memberId, field: "originDistrictOther" } });
    check("«أخرى» text logged as 'changed' only", !!otherLog && otherLog.oldValue === null && otherLog.newValue === null);

    // 3. same national ID again → hard block with a link to the existing member
    const dup = await callFormAction("/members/new", actionId("createMemberAction"), cookie, { ...base, partyCode: String(Number(partyCode) - 1).padStart(6, "0") });
    check("duplicate national ID → blocked, links the existing member", !dup.redirect && dup.text.includes(`/members/${memberId}`));

    // 4. edit (bound member id) → change log with readable values
    const upd = await callFormAction(`/members/${memberId}/edit`, actionId("updateMemberAction"), cookie, { ...base, nationalId: "", academicYear: "4" }, [memberId]);
    check("edit → redirect with saved=updated", !!upd.redirect?.includes("saved=updated"), upd.redirect ?? String(upd.status));
    const log = await prisma.memberChangeLog.findFirst({ where: { memberId, field: "academicYear" } });
    check("change log row academicYear 3 → 4", log?.oldValue === "3" && log?.newValue === "4");
    const saved = await prisma.member.findUniqueOrThrow({ where: { id: memberId } });
    check(
      "official form fields saved (form type, marital status, previous party, ID card dates)",
      saved.formType === "RENEWAL" && saved.maritalStatus === "SINGLE" && saved.hasPreviousParty && saved.prevPartyName === "حزب سابق (تجريبي) أ" &&
        saved.idExpiryDate?.toISOString().slice(0, 10) === "2027-03-01",
    );
    // 5. "no" to the previous-party question clears its fields; expiry before issue is refused
    const no = await callFormAction(`/members/${memberId}/edit`, actionId("updateMemberAction"), cookie, { ...base, nationalId: "", academicYear: "4", hasPreviousParty: "no" }, [memberId]);
    const cleared = await prisma.member.findUniqueOrThrow({ where: { id: memberId } });
    check("previous party answered 'no' → its fields are emptied", !!no.redirect && !cleared.hasPreviousParty && cleared.prevPartyName === null);
    const badDates = await callFormAction(`/members/${memberId}/edit`, actionId("updateMemberAction"), cookie, { ...base, nationalId: "", idExpiryDate: "2019-01-01" }, [memberId]);
    check("ID card expiry before issue → refused", !badDates.redirect && badDates.text.includes("idExpiryDate"));
  } finally {
    if (memberId) {
      const m = await prisma.member.findUnique({ where: { id: memberId }, select: { photoPath: true, idCardFrontPath: true, idCardBackPath: true } });
      await prisma.$transaction([
        prisma.memberChangeLog.deleteMany({ where: { memberId } }),
        prisma.memberCenterHistory.deleteMany({ where: { memberId } }),
        prisma.member.delete({ where: { id: memberId } }),
      ]);
      for (const f of [m?.idCardFrontPath, m?.idCardBackPath]) await shredIdCardImage(f);
      if (m?.photoPath) await import("node:fs/promises").then((fs) => fs.rm(path.join(photoDir(), m.photoPath!), { force: true }));
    }
  }
  console.log(failures === 0 ? "\nALL MEMBER ACTION CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main()
  .catch((e: unknown) => {
    console.error(`member e2e failed to run: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

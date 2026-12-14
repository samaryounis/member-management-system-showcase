import { before, test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { makeDate } from "../../src/lib/dates";
import { hasPermission, type SessionUser } from "../../src/lib/permissions";
import { parseMemberForm, type MemberData, type MemberFormInput } from "../../src/lib/validation/member";
import { exportMembersCsv } from "../../src/server/export/members-export";
import { idCardDir, readIdCardImage } from "../../src/server/id-cards";
import { deleteIdCardImage, viewIdCardImage } from "../../src/server/members/id-card-service";
import { getMemberFile, getMemberFormValues } from "../../src/server/members/queries";
import { createMember, updateMember } from "../../src/server/members/service";
import { EditConflictError } from "../../src/server/members/version";
import { FieldError, ForbiddenError, NotFoundError, UserFacingError } from "../../src/server/result";
import { db, makeOrigins, makeUser, resetDatabase } from "./helpers";

/** National ID card images (SPEC §5, §13). Synthetic plain-color images only. */

let admin: SessionUser, entry: SessionUser, orgOther: SessionUser, viewer: SessionUser;
let origins: Awaited<ReturnType<typeof makeOrigins>>;
let centerA: number, pos: number, id: string;

const files = () => (existsSync(idCardDir()) ? readdirSync(idCardDir()) : []);
const row = () => db.member.findUniqueOrThrow({ where: { id } });
async function card(color: string, format: "jpeg" | "png" | "webp" = "jpeg", width = 2400): Promise<File> {
  const bytes = await sharp({ create: { width, height: Math.round(width * 0.63), channels: 3, background: color } })
    .withExif({ IFD0: { Copyright: "SECRET-EXIF" } })
    .toFormat(format)
    .toBuffer();
  return new File([new Uint8Array(bytes)], "رقم-قومي.jpg", { type: `image/${format}` });
}
function data(extra: MemberFormInput = {}, mode: "create" | "edit" = "create"): MemberData {
  const r = parseMemberForm(
    {
      fullName: "حسن محمود علي سيد", nationalId: mode === "create" ? "29001152599133" : "", partyCode: "300001", phone: "01012345678",
      originGovernorateId: String(origins.asyut), originDistrictId: String(origins.dairut), centerId: String(centerA), positionId: String(pos),
      occupationStatus: "NOT_WORKING", joinDate: "2021-01-01", consentDate: "2021-01-01", consentMethod: "PAPER_FORM", formType: "FIRST_TIME", ...extra,
    },
    mode,
    makeDate(2026, 12, 9)!,
    { canFee: false },
  );
  assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
  return r.data;
}

before(async () => {
  assert.ok(idCardDir().includes("asyut-members-test-id-cards"));
  rmSync(idCardDir(), { recursive: true, force: true });
  await resetDatabase();
  origins = await makeOrigins();
  centerA = (await db.center.create({ data: { name: "أبنوب", sortOrder: 1 } })).id;
  const centerB = (await db.center.create({ data: { name: "الفتح", sortOrder: 2 } })).id;
  pos = (await db.partyPosition.create({ data: { name: "عضو", sortOrder: 1 } })).id;
  admin = await makeUser("SUPER_ADMIN");
  entry = await makeUser("DATA_ENTRY", { centerIds: [centerA] });
  orgOther = await makeUser("ORG_ADMIN", { centerIds: [centerB] });
  viewer = await makeUser("READ_ONLY", { allCenters: true });
});

test("create by Data Entry with the front: encrypted on disk, random name, re-encoded ≤ 1600px without EXIF", async () => {
  const r = await createMember(entry, data(), null, { front: await card("#aa0000") });
  assert.ok(r.kind === "saved");
  id = r.id;
  const m = await row();
  assert.match(m.idCardFrontPath!, /^[0-9a-f-]{36}\.enc$/);
  assert.deepEqual([m.idCardBackPath, m.attIdCopy], [null, false], "one side does not tick the attachment");
  const raw = readFileSync(path.join(idCardDir(), m.idCardFrontPath!));
  await assert.rejects(sharp(raw).metadata(), "the stored file is not an image");
  const image = (await readIdCardImage(m.idCardFrontPath!))!;
  const meta = await sharp(image).metadata();
  assert.deepEqual([meta.format, meta.width, meta.exif], ["webp", 1600, undefined]);
  assert.ok(!image.includes("SECRET-EXIF"));
  const log = await db.auditLog.findFirstOrThrow({ where: { action: "member.create" } });
  assert.deepEqual((log.details as { idCardSides: string[] }).idCardSides, ["front"]);
});

test("adding the back in edit ticks «صورة البطاقة» by itself; change log says 'changed' only", async () => {
  await updateMember(entry, id, data({}, "edit"), { back: await card("#00aa00", "png") });
  const m = await row();
  assert.ok(m.idCardFrontPath && m.idCardBackPath && m.attIdCopy);
  const log = await db.memberChangeLog.findMany({ where: { memberId: id }, orderBy: { field: "asc" } });
  assert.deepEqual(log.map((l) => [l.field, l.oldValue, l.newValue]), [["attIdCopy", null, null], ["idCardBack", null, null]]);
  await updateMember(entry, id, data({ attIdCopy: "" }, "edit"));
  assert.equal((await row()).attIdCopy, true, "stays ticked while both sides are stored");
});

test("replace: the old file is gone, the other side is untouched", async () => {
  const old = await row();
  await updateMember(entry, id, data({}, "edit"), { front: await card("#0000aa", "webp") });
  const now = await row();
  assert.notEqual(now.idCardFrontPath, old.idCardFrontPath);
  assert.equal(now.idCardBackPath, old.idCardBackPath);
  assert.deepEqual(files().sort(), [now.idCardFrontPath!, now.idCardBackPath!].sort());
});

test("two replacements at once leave no forgotten file", async () => {
  const [a, b] = [await card("#111111"), await card("#222222")];
  const saves = await Promise.allSettled([updateMember(entry, id, data({}, "edit"), { front: a }), updateMember(admin, id, data({}, "edit"), { front: b })]);
  // Saved at the same moment, one is refused (two people editing); its new file must be removed again.
  assert.ok(saves.some((s) => s.status === "fulfilled"));
  for (const s of saves) assert.ok(s.status === "fulfilled" || s.reason instanceof EditConflictError);
  const now = await row();
  assert.deepEqual(files().sort(), [now.idCardFrontPath!, now.idCardBackPath!].sort());
});

test("bad files are refused with the field name, and a failed save leaves nothing behind", async () => {
  const count = files().length;
  const bad: [File, RegExp][] = [
    [new File(["<svg xmlns='http://www.w3.org/2000/svg'/>"], "a.jpg", { type: "image/jpeg" }), /JPEG/],
    [new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], "a.jpg", { type: "image/jpeg" }), /صالحة/],
    [new File([new Uint8Array(5 * 1024 * 1024 + 1)], "a.jpg", { type: "image/jpeg" }), /٥ ميجابايت/],
  ];
  for (const [file, message] of bad) {
    const good = await card("#333333");
    await assert.rejects(updateMember(entry, id, data({}, "edit"), { front: good, back: file }), (e) => e instanceof FieldError && e.field === "idCardBack" && message.test(e.message));
  }
  await assert.rejects(createMember(entry, data({ partyCode: "300009" }), null, { front: await card("#444444") }), (e) => e instanceof FieldError && e.field === "nationalId");
  assert.equal(files().length, count);
});

test("view: allowed role + scope only; every view audited without file name or image", async () => {
  const bytes = await viewIdCardImage(admin, id, "back");
  assert.equal((await sharp(bytes).metadata()).format, "webp");
  const logs = await db.auditLog.findMany({ where: { action: "idCard.view" } });
  assert.equal(logs.length, 1);
  assert.deepEqual([logs[0]!.actorId, logs[0]!.details], [admin.id, { side: "back", partyCode: "300001" }]);
  await assert.rejects(viewIdCardImage(orgOther, id, "back"), ForbiddenError);
  await assert.rejects(deleteIdCardImage(orgOther, id, "back"), ForbiddenError);
  assert.equal(await db.auditLog.count({ where: { action: "idCard.view" } }), 1);
  // The route and the delete action ask for this permission.
  assert.deepEqual([admin, orgOther, entry, viewer].map((u) => hasPermission(u, "member.viewIdCardImages")), [true, true, false, false]);
});

test("member file and edit form carry only ✓ flags; Read Only gets nothing; export has no trace", async () => {
  const m = await row();
  const payloads = [await getMemberFile(admin, id), await getMemberFormValues(entry, id), (await exportMembersCsv(admin, {}, "name", "browse")).csv];
  for (const p of payloads) {
    const text = JSON.stringify(p);
    assert.ok(!text.includes(m.idCardFrontPath!) && !text.includes(m.idCardBackPath!) && !text.includes(".enc"));
  }
  assert.ok(!String(payloads[2]).includes("صورة البطاقة"));
  assert.deepEqual((await getMemberFile(entry, id)).idCard?.images, { front: true, back: true });
  assert.equal((await getMemberFile(viewer, id)).idCard, null);
});

test("a copy of the folder (as a backup makes) decrypts with the same key; a damaged or swapped file doesn't", async () => {
  const m = await row();
  const original = process.env.ID_CARD_DIR;
  const copy = mkdtempSync(path.join(tmpdir(), "asyut-id-card-restore-"));
  try {
    const expected = await readIdCardImage(m.idCardFrontPath!);
    cpSync(idCardDir(), copy, { recursive: true });
    process.env.ID_CARD_DIR = copy;
    assert.ok((await readIdCardImage(m.idCardFrontPath!))!.equals(expected!));
    writeFileSync(path.join(copy, m.idCardFrontPath!), readFileSync(path.join(copy, m.idCardBackPath!)));
    await assert.rejects(readIdCardImage(m.idCardFrontPath!));
  } finally {
    process.env.ID_CARD_DIR = original;
    rmSync(copy, { recursive: true, force: true });
  }
});

test("delete: file removed, audited, logged as 'changed'; the attachment box stays for staff to decide", async () => {
  const m = await row();
  await deleteIdCardImage(admin, id, "front");
  const now = await row();
  assert.deepEqual([now.idCardFrontPath, now.idCardBackPath, now.attIdCopy], [null, m.idCardBackPath, true]);
  assert.deepEqual(files(), [m.idCardBackPath!]);
  assert.deepEqual((await db.auditLog.findFirstOrThrow({ where: { action: "idCard.delete" } })).details, { side: "front", partyCode: "300001" });
  const log = await db.memberChangeLog.findFirstOrThrow({ where: { memberId: id, field: "idCardFront" }, orderBy: { changedAt: "desc" } });
  assert.deepEqual([log.oldValue, log.newValue], [null, null]);
  await assert.rejects(deleteIdCardImage(admin, id, "front"), UserFacingError);
  await assert.rejects(viewIdCardImage(admin, id, "front"), NotFoundError);
});

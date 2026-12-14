import { before, test } from "node:test";
import assert from "node:assert/strict";
import { normalizeArabic } from "../../src/lib/arabic";
import { addDaysUtc, todayInCairo } from "../../src/lib/dates";
import { hasPermission, type SessionUser } from "../../src/lib/permissions";
import type { ActivityData } from "../../src/lib/validation/activity";
import { activityCenterOptions, getActivity, listActivities, listAttendees } from "../../src/server/activities/queries";
import {
  addAttendee, confirmBulkAttendees, createActivity, deleteActivity, loadEditableActivity, previewBulkAttendees, removeAttendee,
  setActivityCancelled, setAttendeeRole, updateActivity,
} from "../../src/server/activities/service";
import { getMemberFile } from "../../src/server/members/queries";
import { quickSearch } from "../../src/server/members/query";
import { ForbiddenError, NotFoundError, UserFacingError } from "../../src/server/result";
import { db, makeOrigins, makeUser, resetDatabase } from "./helpers";

let admin: SessionUser, orgA: SessionUser, entryA: SessionUser, nobody: SessionUser;
let A: number, B: number;
let a1: string, a2: string, b1: string, gov: string, noCode: string;
let actA: string, actB: string, actGov: string;

const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const data = (over: Partial<ActivityData> = {}): ActivityData => ({ title: "عنوان سري للاختبار", type: "MEETING", date: day(2024, 3, 10), centerId: A, place: null, description: null, ...over });
const lastAudit = (action: string) => db.auditLog.findFirstOrThrow({ where: { action }, orderBy: { id: "desc" } });
const says = (re: RegExp) => (e: unknown) => e instanceof UserFacingError && re.test(e.message);

before(async () => {
  await resetDatabase();
  const origins = await makeOrigins();
  A = (await db.center.create({ data: { name: "ديروط", sortOrder: 1 } })).id;
  B = (await db.center.create({ data: { name: "منفلوط", sortOrder: 2 } })).id;
  const positionId = (await db.partyPosition.create({ data: { name: "عضو", sortOrder: 1 } })).id;
  admin = await makeUser("SUPER_ADMIN");
  orgA = await makeUser("ORG_ADMIN", { centerIds: [A] });
  entryA = await makeUser("DATA_ENTRY", { centerIds: [A] });
  nobody = await makeUser("READ_ONLY", { centerIds: [] });
  let n = 0;
  const member = async (fullName: string, partyCode: string | null, centerId: number | null, status: "ACTIVE" | "INACTIVE" = "ACTIVE") => {
    n++;
    return (
      await db.member.create({
        data: {
          fullName, nameNormalized: normalizeArabic(fullName), partyCode, centerId, status, positionId,
          nationalIdEncrypted: "v1:test", nationalIdHash: `hash-${n}`, nationalIdLast4: "9901", birthDate: day(1990, 1, 15), gender: "MALE",
          phone: `0101000000${n}`, originGovernorateId: origins.asyut, originDistrictId: origins.dairut,
          occupationStatus: "NOT_WORKING", joinDate: day(2020, 1, 1), formType: "FIRST_TIME",
        },
      })
    ).id;
  };
  a1 = await member("أحمد محمد علي", "048213", A);
  a2 = await member("سيد محمود حسن", "100002", A, "INACTIVE");
  b1 = await member("كمال يوسف سعد", "200001", B);
  gov = await member("منى سعيد كامل", "300001", null);
  noCode = await member("هاني فؤاد نبيل", null, A);
});

test("create: center scope, governorate-wide only for all-centers users, audited without the title", async () => {
  actA = await createActivity(orgA, data());
  actB = await createActivity(admin, data({ centerId: B, type: "CONFERENCE", date: day(2024, 6, 1) }));
  actGov = await createActivity(admin, data({ centerId: null, type: "EVENT", date: day(2025, 1, 5) }));
  await assert.rejects(createActivity(orgA, data({ centerId: B })), says(/خارج نطاقك/));
  await assert.rejects(createActivity(orgA, data({ centerId: null })), says(/كل المراكز/));
  await assert.rejects(createActivity(admin, data({ centerId: 9999 })), says(/المركز غير موجود/));
  const log = await lastAudit("activity.create");
  assert.equal(log.entityId, actGov);
  assert.ok(!JSON.stringify([log.summary, log.details]).includes("سري"));
  assert.equal((await activityCenterOptions(orgA)).allowGovernorate, false);
});

test("update: only changed field names audited; nothing changed → no row; scope on source and target", async () => {
  await updateActivity(orgA, actA, data({ place: "قاعة سرية" }));
  const log = await lastAudit("activity.update");
  assert.deepEqual(log.details, { fields: ["place"] });
  await updateActivity(orgA, actA, data({ place: "قاعة سرية" }));
  assert.equal(await db.auditLog.count({ where: { action: "activity.update" } }), 1);
  await assert.rejects(updateActivity(orgA, actA, data({ centerId: B })), says(/خارج نطاقك/));
  await assert.rejects(updateActivity(orgA, actB, data()), ForbiddenError);
  await assert.rejects(loadEditableActivity(orgA, actGov), ForbiddenError);
  await assert.rejects(updateActivity(admin, "missing", data()), NotFoundError);
});

test("attendance appears at once on the member file; once per activity; removal takes it away", async () => {
  await addAttendee(entryA, actA, a1, "SPEAKER");
  let file = await getMemberFile(entryA, a1);
  assert.deepEqual(file.activities.map((x) => [x.id, x.role, x.canOpen]), [[actA, "SPEAKER", true]]);
  assert.equal(file.activitySummary.total, 1);
  await assert.rejects(addAttendee(entryA, actA, a1, "ATTENDEE"), says(/مسجل بالفعل/));
  const added = await lastAudit("attendance.add");
  assert.deepEqual(added.details, { memberId: a1, partyCode: "048213", participationRole: "SPEAKER" });
  assert.equal(await db.auditLog.count({ where: { action: "attendance.add" } }), 1, "the refused double add is not audited");

  await removeAttendee(entryA, actA, a1);
  file = await getMemberFile(entryA, a1);
  assert.equal(file.activitySummary.total, 0);
  await assert.rejects(removeAttendee(entryA, actA, a1), says(/غير مسجل/));
  assert.equal(await db.auditLog.count({ where: { action: "attendance.remove" } }), 1);
});

test("two users adding the same member at once: one row only", async () => {
  const r = await Promise.allSettled([addAttendee(entryA, actA, noCode, "ATTENDEE"), addAttendee(admin, actA, noCode, "ORGANIZER")]);
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(await db.memberActivity.count({ where: { activityId: actA, memberId: noCode } }), 1);
  await removeAttendee(admin, actA, noCode);
});

test("attendance scope: members and activities outside the user's centers are refused", async () => {
  await assert.rejects(addAttendee(entryA, actGov, b1, "ATTENDEE"), ForbiddenError);
  await assert.rejects(addAttendee(entryA, actGov, gov, "ATTENDEE"), ForbiddenError);
  await assert.rejects(addAttendee(entryA, actB, a1, "ATTENDEE"), ForbiddenError);
  await addAttendee(admin, actGov, b1, "ATTENDEE");
  await assert.rejects(removeAttendee(entryA, actGov, b1), ForbiddenError);
  await assert.rejects(previewBulkAttendees(entryA, actB, "048213"), ForbiddenError);
});

test("bulk add: preview groups, confirm adds only the found ones, audited with counts", async () => {
  await addAttendee(entryA, actGov, a1, "ORGANIZER");
  const text = "٠٤٨٢١٣\n100002\n100002\n200001\n999999\n48213";
  const p = await previewBulkAttendees(entryA, actGov, text);
  assert.deepEqual(p, {
    found: [{ partyCode: "100002", fullName: "سيد محمود حسن", center: "ديروط", inactive: true }],
    already: ["048213"],
    notFound: ["200001", "999999"], // out of scope looks exactly like unknown, even though 200001 attends
    invalid: ["48213"],
    repeated: 1,
  });
  assert.equal(await db.memberActivity.count({ where: { activityId: actGov } }), 2, "preview writes nothing");
  assert.deepEqual(await confirmBulkAttendees(entryA, actGov, text, "ATTENDEE"), { created: 1, skipped: 4 });
  assert.deepEqual((await lastAudit("attendance.bulkAdd")).details, { created: 1, skipped: 4, participationRole: "ATTENDEE" });
  assert.equal((await getMemberFile(entryA, a2)).activitySummary.total, 1);
  assert.equal((await db.memberActivity.findFirstOrThrow({ where: { activityId: actGov, memberId: a1 } })).participationRole, "ORGANIZER", "existing role untouched");
  await assert.rejects(confirmBulkAttendees(entryA, actGov, text, "ATTENDEE"), says(/لا يوجد أعضاء جدد/));
  await assert.rejects(previewBulkAttendees(entryA, actGov, "  "), says(/الصق/));
  await assert.rejects(previewBulkAttendees(entryA, actGov, Array.from({ length: 1001 }, (_, i) => 400000 + i).join("\n")), says(/الحد الأقصى/));
});

test("list: filters, order, scope, and attendee counts limited to the user's members", async () => {
  const ids = async (u: SessionUser, f = {}) => (await listActivities(u, f, 1)).rows.map((r) => r.id);
  assert.deepEqual(await ids(admin), [actGov, actB, actA], "newest first");
  assert.deepEqual(await ids(entryA), [actGov, actA]);
  assert.deepEqual(await ids(nobody), []);
  assert.deepEqual(await ids(admin, { type: "CONFERENCE" }), [actB]);
  assert.deepEqual(await ids(admin, { centerId: "none" }), [actGov]);
  assert.deepEqual(await ids(entryA, { centerId: B }), [], "a filter never widens the scope");
  assert.deepEqual(await ids(admin, { from: day(2024, 3, 10), to: day(2024, 6, 1) }), [actB, actA], "both ends inclusive");
  const count = async (u: SessionUser) => (await listActivities(u, {}, 1)).rows.find((r) => r.id === actGov)!.attendees;
  assert.deepEqual([await count(admin), await count(entryA)], [3, 2]);
  assert.equal((await listActivities(admin, {}, 99)).page, 1);
});

test("activity page: scoped totals and attendees, filters, edit rights", async () => {
  const forAdmin = await getActivity(admin, actGov);
  assert.deepEqual([forAdmin.attendeeTotal, forAdmin.byRole, forAdmin.canEdit], [3, { ATTENDEE: 2, SPEAKER: 0, ORGANIZER: 1 }, true]);
  const forOrg = await getActivity(orgA, actGov);
  assert.deepEqual([forOrg.attendeeTotal, forOrg.canEdit, forOrg.canRecord], [2, false, true]);
  assert.equal((await getActivity(orgA, actA)).canEdit, true);
  assert.equal((await getActivity(entryA, actA)).canEdit, false, "Data Entry records attendance only");
  assert.deepEqual((await listAttendees(entryA, actGov, {}, 1)).rows.map((r) => r.memberId), [a1, a2]);
  assert.deepEqual((await listAttendees(admin, actGov, { q: "احمد" }, 1)).rows.map((r) => r.memberId), [a1]);
  assert.equal((await listAttendees(admin, actGov, { role: "ORGANIZER" }, 1)).total, 1);
  assert.deepEqual((await listAttendees(admin, actGov, { q: "س" }, 1)).rows.map((r) => r.memberId), [a2, b1], "first name first (سيد), then سعد");
  assert.deepEqual((await listAttendees(admin, actGov, { q: "احمد", role: "ORGANIZER" }, 1)).rows.map((r) => r.role), ["ORGANIZER"]);
  assert.equal((await listAttendees(admin, actGov, { q: "احمد", role: "SPEAKER" }, 1)).rows.length, 0);
  await assert.rejects(getActivity(entryA, actB), ForbiddenError);
  await assert.rejects(listAttendees(entryA, actB, {}, 1), ForbiddenError);
});

test("search for attendees marks who is already registered; member file links only to activities in scope", async () => {
  assert.equal((await quickSearch(entryA, "048213", actGov))[0]!.attending, true);
  assert.equal((await quickSearch(entryA, "048213", actA))[0]!.attending, false);
  await addAttendee(admin, actB, a1, "ATTENDEE");
  const file = await getMemberFile(entryA, a1);
  assert.deepEqual(file.activities.map((x) => [x.id, x.canOpen]), [[actGov, true], [actB, false]]);
});

// ------------------------------------------------------------------------------------------- cancel, delete, role, future date

const attendance = (activityId: string) => db.memberActivity.count({ where: { activityId } });
const tomorrow = () => addDaysUtc(todayInCairo(), 1);

test("future activity: can be created, but no attendance before its day", async () => {
  const id = await createActivity(orgA, data({ date: tomorrow() }));
  for (const u of [admin, entryA]) {
    await assert.rejects(addAttendee(u, id, a1, "ATTENDEE"), says(/لم يحن موعد الفعالية/));
    await assert.rejects(previewBulkAttendees(u, id, "048213"), says(/لم يحن موعد الفعالية/));
    await assert.rejects(confirmBulkAttendees(u, id, "048213", "ATTENDEE"), says(/لم يحن موعد الفعالية/));
  }
  assert.equal(await attendance(id), 0);
  assert.match((await getActivity(entryA, id)).attendanceBlock!, /لم يحن/);
  await updateActivity(orgA, id, data({ date: todayInCairo() }));
  await addAttendee(entryA, id, a1, "ATTENDEE"); // on the day itself
  await assert.rejects(updateActivity(orgA, id, data({ date: tomorrow() })), says(/يوجد حضور مسجل/));
  await updateActivity(orgA, id, data({ date: todayInCairo(), title: "عنوان آخر" }));
});

test("role change in place: audited with old and new role; scope applies; same role → nothing", async () => {
  const id = await createActivity(admin, data({ centerId: null }));
  await addAttendee(admin, id, a1, "ATTENDEE");
  await addAttendee(admin, id, b1, "ATTENDEE");
  await setAttendeeRole(entryA, id, a1, "SPEAKER");
  assert.equal((await getMemberFile(entryA, a1)).activities.find((x) => x.id === id)?.role, "SPEAKER");
  assert.deepEqual((await lastAudit("attendance.role")).details, { memberId: a1, partyCode: "048213", oldRole: "ATTENDEE", newRole: "SPEAKER" });
  await setAttendeeRole(entryA, id, a1, "SPEAKER");
  assert.equal(await db.auditLog.count({ where: { action: "attendance.role" } }), 1);
  await assert.rejects(setAttendeeRole(entryA, id, b1, "SPEAKER"), ForbiddenError);
  await assert.rejects(setAttendeeRole(entryA, actB, a1, "SPEAKER"), ForbiddenError);
  await assert.rejects(setAttendeeRole(entryA, id, a2, "SPEAKER"), says(/غير مسجل/));
});

test("cancel: history stays with the mark, no new attendance, corrections still possible, can be undone", async () => {
  const id = await createActivity(orgA, data());
  await addAttendee(entryA, id, a1, "ATTENDEE");
  await setActivityCancelled(orgA, id, true);
  assert.equal((await lastAudit("activity.cancel")).entityId, id);
  await assert.rejects(addAttendee(admin, id, a2, "ATTENDEE"), says(/ملغاة/));
  await assert.rejects(confirmBulkAttendees(admin, id, "100002", "ATTENDEE"), says(/ملغاة/));
  await assert.rejects(setActivityCancelled(orgA, id, true), says(/بالفعل/));
  const page = await getActivity(orgA, id);
  assert.deepEqual([page.cancelled, page.attendeeTotal, page.canDelete], [true, 1, false]);
  assert.equal((await getMemberFile(entryA, a1)).activities.find((x) => x.id === id)?.cancelled, true);
  assert.ok((await listActivities(orgA, {}, 1)).rows.find((r) => r.id === id)?.cancelledAt);
  await setAttendeeRole(entryA, id, a1, "ORGANIZER");
  await setActivityCancelled(orgA, id, false);
  assert.equal((await lastAudit("activity.restore")).entityId, id);
  await addAttendee(entryA, id, a2, "ATTENDEE");
  await assert.rejects(setActivityCancelled(orgA, actGov, true), ForbiddenError);
  await assert.rejects(setActivityCancelled(orgA, actB, true), ForbiddenError);
});

test("delete: only without any attendance (other centers count too), scoped, audited without the title", async () => {
  const id = await createActivity(orgA, data());
  await addAttendee(admin, id, b1, "ATTENDEE"); // orgA can't see this member
  const page = await getActivity(orgA, id);
  assert.deepEqual([page.attendeeTotal, page.canDelete], [0, false]);
  await assert.rejects(deleteActivity(orgA, id), says(/حضور مسجل/));
  await assert.rejects(db.activity.delete({ where: { id } }), "the database refuses too");
  assert.equal(await attendance(id), 1);
  await removeAttendee(admin, id, b1);
  assert.equal((await getActivity(orgA, id)).canDelete, true);
  assert.equal((await getActivity(entryA, id)).canDelete, false);
  await deleteActivity(orgA, id);
  assert.equal(await db.activity.count({ where: { id } }), 0);
  const log = await lastAudit("activity.delete");
  assert.deepEqual([log.entityId, log.details], [id, { type: "MEETING", centerId: A }]);
  await assert.rejects(deleteActivity(orgA, id), NotFoundError);
  await assert.rejects(deleteActivity(orgA, actB), ForbiddenError);
  assert.deepEqual([orgA, admin, entryA, nobody].map((u) => hasPermission(u, "activity.manage")), [true, true, false, false]);
});

test("at the same moment: delete or cancel against adding attendance never leaves a wrong state", async () => {
  for (let i = 0; i < 8; i++) {
    const id = await createActivity(admin, data());
    const [del, add] = await Promise.allSettled([deleteActivity(admin, id), addAttendee(entryA, id, a1, "ATTENDEE")]);
    assert.notEqual(del.status, add.status, "exactly one wins");
    assert.equal(await db.activity.count({ where: { id } }), add.status === "fulfilled" ? 1 : 0);
    assert.equal(await attendance(id), add.status === "fulfilled" ? 1 : 0);
  }
});

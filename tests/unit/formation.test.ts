import { test } from "node:test";
import assert from "node:assert/strict";
import { SECRETARIATS, SECRETARIAT_ROLES } from "../../prisma/data/party-lists";
import {
  FORMATION_NAMES,
  formationColumns,
  formationPlan,
  formationPrintOptions,
  formationSearchHref,
  formationSlotLabel,
  formationSlotPairs,
  formationTitle,
  headTitle,
  outOfScopeText,
  type FormationLevel,
} from "../../src/lib/formation";
import { memberOutOfScopeWhere } from "../../src/lib/permissions";

// The real lists, with ids in their order (as the settings pages keep them).
const committees = SECRETARIATS.map((s, i) => ({ id: i + 1, name: s.name, centerLevelName: s.centerLevelName ?? null }));
const roles = SECRETARIAT_ROLES.map((name, i) => ({ id: i + 1, name }));
const center: FormationLevel = { kind: "center", centerId: 2, centerName: "ديروط" };
const governorate: FormationLevel = { kind: "governorate" };

test("the names the formation needs are the party list's", () => {
  assert.equal(SECRETARIATS[0]!.name, FORMATION_NAMES.general);
  assert.ok(SECRETARIATS.some((s) => s.name === FORMATION_NAMES.organization));
  assert.deepEqual(SECRETARIAT_ROLES.slice(0, 3), [FORMATION_NAMES.head, FORMATION_NAMES.assistant, FORMATION_NAMES.office]);
});

test("leadership only: أمين + أمين مساعد + عضو هيئة مكتب of the general secretariat, the أمين of every other one", () => {
  const plan = formationPlan(center, committees, roles);
  assert.deepEqual(plan.missing, []);
  assert.equal(plan.secretariats.length, 45);
  const [general, organization, youth] = plan.secretariats;
  assert.equal(general!.name, "أمانة المركز");
  assert.deepEqual(general!.slots.map((s) => [s.label, s.single]), [["أمين المركز", true], ["أمين مساعد", false], ["عضو هيئة مكتب", false]]);
  assert.deepEqual(organization!.slots.map((s) => [s.label, s.single]), [["أمين التنظيم", true]]);
  assert.deepEqual(youth!.slots.map((s) => [s.label, s.single]), [["أمين أمانة الشباب", true]]);
  const all = plan.secretariats.flatMap((s) => s.slots);
  assert.equal(all.length, 3 + 1 + 43);
  const member = roles.find((r) => r.name === "عضو")!;
  assert.ok(all.every((s) => s.roleId !== member.id), "plain «عضو» is never in the formation");
  assert.ok(plan.secretariats.slice(2).every((s) => s.slots.length === 1 && s.slots[0]!.roleId === 1));
});

test("the governorate level: «أمين المحافظة»", () => {
  const plan = formationPlan(governorate, committees, roles);
  assert.equal(plan.secretariats[0]!.name, "أمانة المحافظة");
  assert.equal(plan.secretariats[0]!.slots[0]!.label, "أمين المحافظة");
  assert.equal(plan.secretariats[1]!.slots[0]!.label, "أمين التنظيم");
});

test("the query filter: the أمين of every secretariat, the two other roles of the general one only", () => {
  const pairs = formationSlotPairs(formationPlan(center, committees, roles));
  assert.deepEqual(pairs, [
    { roleId: 1, committeeIds: committees.map((c) => c.id) },
    { roleId: 2, committeeIds: [1] },
    { roleId: 3, committeeIds: [1] },
  ]);
});

test("names are matched after Arabic normalization; a renamed one is reported, never guessed", () => {
  const spelled = roles.map((r) => (r.id === 1 ? { ...r, name: "امين امانه" } : r));
  assert.deepEqual(formationPlan(center, committees, spelled).missing, []);

  const renamed = roles.map((r) => (r.id === 2 ? { ...r, name: "نائب الأمين" } : r));
  const plan = formationPlan(center, committees, renamed);
  assert.deepEqual(plan.missing, [FORMATION_NAMES.assistant]);
  assert.deepEqual(plan.secretariats[0]!.slots.map((s) => s.label), ["أمين المركز", "عضو هيئة مكتب"]);

  const noHead = formationPlan(center, committees, roles.filter((r) => r.id !== 1));
  assert.deepEqual(noHead.missing, [FORMATION_NAMES.head]);
  assert.equal(noHead.secretariats.flatMap((s) => s.slots).length, 2);
});

test("labels, title, placeholder text and the search link", () => {
  assert.equal(formationSlotLabel("أمين أمانة", "أمانة الشباب"), "أمين أمانة الشباب");
  assert.equal(formationSlotLabel("أمين مساعد", "أمانة الشباب"), "أمين مساعد أمانة الشباب");
  assert.equal(headTitle("أمانة المركز"), "أمين المركز");
  assert.equal(headTitle("أمانة التنظيم"), "أمين التنظيم");
  assert.equal(formationTitle(center), "تشكيل أمانة مركز ديروط");
  assert.equal(formationTitle(governorate), "تشكيل أمانة المحافظة");
  assert.equal(outOfScopeText("منفلوط"), "عضو من مركز منفلوط — خارج نطاق صلاحيتك");
  assert.equal(outOfScopeText(null), "عضو من أمانة المحافظة — خارج نطاق صلاحيتك");
  assert.equal(formationSearchHref(center), "/search?run=1&comlvl=2");
  assert.equal(formationSearchHref(governorate), "/search?run=1&comlvl=gov");
});

test("columns by role: Read Only gets neither national ID nor phone; reveal for Super / Org Admin", () => {
  const cols = (role: "SUPER_ADMIN" | "ORG_ADMIN" | "DATA_ENTRY" | "READ_ONLY") => formationColumns({ role, canExport: false });
  assert.deepEqual(cols("SUPER_ADMIN"), { nationalId: true, phone: true, reveal: true });
  assert.deepEqual(cols("ORG_ADMIN"), { nationalId: true, phone: true, reveal: true });
  assert.deepEqual(cols("DATA_ENTRY"), { nationalId: true, phone: true, reveal: false });
  assert.deepEqual(cols("READ_ONLY"), { nationalId: false, phone: false, reveal: false });
});

test("print options: only the value 1 turns a box on", () => {
  assert.deepEqual(formationPrintOptions({ fullId: "1", hideEmpty: ["1", "0"] }), { fullId: true, hideEmpty: true });
  assert.deepEqual(formationPrintOptions({ fullId: "true", hideEmpty: undefined }), { fullId: false, hideEmpty: false });
});

test("out of scope: NULL centers included, nothing for users who see all centers", () => {
  assert.equal(memberOutOfScopeWhere({ role: "SUPER_ADMIN", allCenters: false, centerIds: [] }), null);
  assert.equal(memberOutOfScopeWhere({ role: "ORG_ADMIN", allCenters: true, centerIds: [] }), null);
  assert.deepEqual(memberOutOfScopeWhere({ role: "DATA_ENTRY", allCenters: false, centerIds: [2, 4] }), {
    OR: [{ centerId: null }, { centerId: { notIn: [2, 4] } }],
  });
  assert.deepEqual(memberOutOfScopeWhere({ role: "READ_ONLY", allCenters: false, centerIds: [] }), {});
});

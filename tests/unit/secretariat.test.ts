import { test } from "node:test";
import assert from "node:assert/strict";
import { secretariatBothNames, secretariatLabel, secretariatName, secretariatWithRole } from "../../src/lib/secretariat";

const youth = { name: "أمانة الشباب", centerLevelName: null };
const general = { name: "أمانة المحافظة", centerLevelName: "أمانة المركز" };

test("secretariat names: one record, the right name for the level", () => {
  assert.equal(secretariatName(general, null), "أمانة المحافظة");
  assert.equal(secretariatName(general, "ديروط"), "أمانة المركز");
  assert.equal(secretariatName(youth, "ديروط"), "أمانة الشباب");
});

test("secretariat labels: name and level; no «— المحافظة» when the name already says it", () => {
  assert.equal(secretariatLabel(youth, null), "أمانة الشباب — المحافظة");
  assert.equal(secretariatLabel(youth, "ديروط"), "أمانة الشباب — ديروط");
  assert.equal(secretariatLabel(general, null), "أمانة المحافظة");
  assert.equal(secretariatLabel(general, "قسم أول"), "أمانة المركز — قسم أول");
  assert.equal(secretariatWithRole(youth, "ديروط", "أمين مساعد"), "أمانة الشباب — ديروط (أمين مساعد)");
  assert.equal(secretariatWithRole(youth, null, null), "أمانة الشباب — المحافظة");
  assert.equal(secretariatBothNames(general), "أمانة المحافظة / أمانة المركز");
  assert.equal(secretariatBothNames(youth), "أمانة الشباب");
});

test("the four starting roles: the migration inserts exactly the shared list, in order", async () => {
  const { readFileSync } = await import("node:fs");
  const { SECRETARIAT_ROLES } = await import("../../prisma/data/party-lists");
  const sql = readFileSync("prisma/migrations/20261212090000_secretariats/migration.sql", "utf8");
  const insert = sql.slice(sql.indexOf('INSERT INTO "CommitteeRole"'), sql.indexOf(";", sql.indexOf('INSERT INTO "CommitteeRole"')));
  const rows = [...insert.matchAll(/\('([^']+)', (\d+),/g)].map((m) => [m[1], Number(m[2])]);
  assert.deepEqual(rows, SECRETARIAT_ROLES.map((name, i) => [name, i + 1]));
  assert.deepEqual([...SECRETARIAT_ROLES], ["أمين أمانة", "أمين مساعد", "عضو هيئة مكتب", "عضو"]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { backupWarning, parseBackupLog } from "../../src/lib/backup-log";

const NOW = new Date("2026-12-10T08:00:00Z");
const ok = (day: string, external: string) => `2026-12-${day}T00:00:05Z | OK | external=${external} | bytes=5 | file=members-backup-2026-12-${day}_0200.7z\r\n`;
const failed = (day: string) => `2026-12-${day}T00:00:05Z | FAILED | step=pg_dump\r\n`;
const warning = (log: string) => backupWarning(parseBackupLog(log), NOW, (d) => d.toISOString().slice(8, 10));

test("backup warning: nothing when both copies are recent", () => {
  assert.equal(warning(ok("09", "NOT_CONNECTED") + ok("10", "OK")), null);
});

test("backup warning: no backup, failed, late, and not on the external drive", () => {
  assert.match(warning("")!, /لا توجد أي نسخة/);
  assert.match(warning(failed("10"))!, /فشل/);
  assert.match(warning(ok("09", "OK") + failed("10"))!, /فشل.*09/);
  assert.match(warning(ok("07", "OK"))!, /متأخر.*07/);
  assert.match(warning(ok("08", "OK") + ok("10", "NOT_CONNECTED"))!, /القرص الخارجي: 08/);
  assert.match(warning(ok("10", "NOT_SET"))!, /القرص الخارجي: لا توجد/);
});

test("backup log: damaged lines are ignored", () => {
  assert.equal(warning(`\uFEFFx\n2026-99-99T00:00:00Z | OK | external=OK\n${ok("10", "OK")}half a li`), null);
});

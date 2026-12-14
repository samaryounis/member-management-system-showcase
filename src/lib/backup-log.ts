/**
 * backup-log.txt, written by scripts/backup.ps1, one line per run:
 *   2026-12-10T00:00:05Z | OK | external=NOT_CONNECTED | bytes=123 | file=members-backup-2026-12-10_0200.7z
 *   2026-12-10T00:00:05Z | FAILED | step=pg_dump
 */
export interface BackupStatus {
  lastOk: Date | null;
  lastExternalOk: Date | null;
  /** the newest run failed */
  failed: boolean;
}

const LINE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z) \| (OK|FAILED) \| (.*)$/;

export function parseBackupLog(text: string): BackupStatus {
  const status: BackupStatus = { lastOk: null, lastExternalOk: null, failed: false };
  for (const line of text.split(/\r?\n/)) {
    const m = LINE.exec(line);
    const at = m && new Date(m[1]!);
    if (!at || Number.isNaN(at.getTime())) continue;
    status.failed = m[2] === "FAILED";
    if (status.failed) continue;
    status.lastOk = at;
    if (/(^| )external=OK( |$)/.test(m[3]!)) status.lastExternalOk = at;
  }
  return status;
}

/** A daily backup may be a day late (PC off); after two days it is a problem. */
const LATE_MS = 48 * 3_600_000;

/** The warning for the Super Admin, or null when both copies are recent. `ago` formats a date. */
export function backupWarning(s: BackupStatus, now: Date, ago: (d: Date) => string): string | null {
  if (!s.lastOk) return s.failed ? "فشل النسخ الاحتياطي، ولا توجد أي نسخة" : "لا توجد أي نسخة احتياطية بعد";
  if (s.failed) return `فشل آخر نسخ احتياطي. آخر نسخة ناجحة: ${ago(s.lastOk)}`;
  if (now.getTime() - s.lastOk.getTime() > LATE_MS) return `النسخ الاحتياطي متأخر. آخر نسخة: ${ago(s.lastOk)}`;
  // Every run should reach the drive: warn as soon as the newest one did not.
  if (s.lastExternalOk?.getTime() !== s.lastOk.getTime()) return `آخر نسخة احتياطية على القرص الخارجي: ${s.lastExternalOk ? ago(s.lastExternalOk) : "لا توجد"}`;
  return null;
}

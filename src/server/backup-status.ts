import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { backupWarning, parseBackupLog } from "@/lib/backup-log";
import { formatTimeAgo } from "@/lib/format";

/** The backup warning for the dashboard (SPEC §13A), or null. The caller shows it to the Super Admin only. */
export async function currentBackupWarning(now = new Date()): Promise<string | null> {
  let text = "";
  try {
    text = await readFile(path.join(path.resolve(process.env.BACKUP_DIR || "backups"), "backup-log.txt"), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") return "تعذرت قراءة سجل النسخ الاحتياطي";
  }
  return backupWarning(parseBackupLog(text), now, (d) => formatTimeAgo(d, now));
}

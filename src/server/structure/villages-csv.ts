import "server-only";
import { normalizeArabic } from "@/lib/arabic";
import type { SessionUser } from "@/lib/permissions";
import { structureNameSchema } from "@/lib/validation/structure";
import { logAudit } from "../audit";
import { readCsvUpload } from "../csv-upload";
import { db } from "../db";
import { UserFacingError } from "../result";

/**
 * Villages CSV import (SPEC §7A): columns `center,village` (header optional; Arabic المركز,القرية accepted) →
 * preview → confirm. A duplicate inside the same center (in the file or already saved) is rejected; the same name in
 * two centers is fine. Confirm re-reads the same file and re-validates (nothing is kept between the two steps).
 */

export const VILLAGES_CSV_MAX_BYTES = 1024 * 1024;
export const VILLAGES_CSV_MAX_ROWS = 3000;
const PREVIEW_ROWS = 20;

export interface VillageCsvRow {
  line: number;
  center: string;
  village: string;
}
export interface VillagesCsvPreview {
  total: number;
  valid: number;
  errors: { line: number; message: string }[];
  /** first rows that will be added */
  sample: VillageCsvRow[];
  /** valid rows per center name */
  perCenter: { center: string; count: number }[];
}

const HEADER_WORDS = new Set(["center", "village", "المركز", "القريه", "القريه / المنطقه", "القريه/الوحده"]);

async function analyze(file: File | null): Promise<{ valid: (VillageCsvRow & { centerId: number; name: string; norm: string })[]; preview: VillagesCsvPreview }> {
  let rows = await readCsvUpload(file, VILLAGES_CSV_MAX_BYTES);
  if (rows[0] && rows[0].cells.slice(0, 2).every((c) => HEADER_WORDS.has(normalizeArabic(c)))) rows = rows.slice(1);
  if (rows.length === 0) throw new UserFacingError("الملف لا يحتوي على صفوف");
  if (rows.length > VILLAGES_CSV_MAX_ROWS) throw new UserFacingError(`الحد الأقصى ${VILLAGES_CSV_MAX_ROWS.toLocaleString("ar-EG")} صف في الملف`);

  const [centers, existing] = await Promise.all([
    db.center.findMany({ select: { id: true, name: true } }),
    db.village.findMany({ select: { centerId: true, nameNormalized: true } }),
  ]);
  const centerByNorm = new Map(centers.map((c) => [normalizeArabic(c.name), c]));
  const taken = new Set(existing.map((v) => `${v.centerId}:${v.nameNormalized}`));
  const seen = new Map<string, number>();

  const errors: VillagesCsvPreview["errors"] = [];
  const valid: (VillageCsvRow & { centerId: number; name: string; norm: string })[] = [];
  rows.forEach(({ row: line, cells: r }) => {
    const [centerText = "", villageText = ""] = r;
    if (r.filter((c) => c !== "").length > 2) return void errors.push({ line, message: "عدد الأعمدة أكثر من عمودين (المركز، القرية)" });
    const center = centerByNorm.get(normalizeArabic(centerText));
    if (!centerText) return void errors.push({ line, message: "اسم المركز فارغ" });
    if (!center) return void errors.push({ line, message: `المركز «${centerText.slice(0, 40)}» غير موجود في قائمة المراكز` });
    const name = structureNameSchema.safeParse(villageText);
    if (!name.success) return void errors.push({ line, message: name.error.issues[0]?.message ?? "اسم القرية غير صحيح" });
    const norm = normalizeArabic(name.data);
    const key = `${center.id}:${norm}`;
    if (taken.has(key)) return void errors.push({ line, message: `القرية «${name.data}» موجودة بالفعل في مركز ${center.name}` });
    const dupOf = seen.get(key);
    if (dupOf !== undefined) return void errors.push({ line, message: `مكررة في الملف (نفس الصف ${dupOf.toLocaleString("ar-EG")})` });
    seen.set(key, line);
    valid.push({ line, center: center.name, village: name.data, centerId: center.id, name: name.data, norm });
  });

  const perCenter = new Map<string, number>();
  for (const v of valid) perCenter.set(v.center, (perCenter.get(v.center) ?? 0) + 1);
  return {
    valid,
    preview: {
      total: rows.length,
      valid: valid.length,
      errors,
      sample: valid.slice(0, PREVIEW_ROWS).map(({ line, center, village }) => ({ line, center, village })),
      perCenter: [...perCenter].map(([center, count]) => ({ center, count })),
    },
  };
}

export async function previewVillagesCsv(file: File | null): Promise<VillagesCsvPreview> {
  return (await analyze(file)).preview;
}

/** Adds the valid rows in one transaction; rows with errors are skipped (shown in the preview). */
export async function importVillagesCsv(actor: SessionUser, file: File | null): Promise<{ created: number; skipped: number }> {
  const { valid, preview } = await analyze(file);
  if (valid.length === 0) throw new UserFacingError("لا توجد صفوف صالحة للاستيراد");
  const created = await db.$transaction(async (tx) => {
    const r = await tx.village.createMany({
      data: valid.map((v) => ({ name: v.name, nameNormalized: v.norm, centerId: v.centerId })),
      skipDuplicates: true, // a village added by someone else in between is simply not added twice
    });
    await logAudit(
      {
        actorId: actor.id,
        action: "village.import",
        entityType: "Village",
        summary: `استيراد ${r.count} قرية من ملف CSV`,
        details: { created: r.count, skipped: preview.total - r.count },
      },
      tx,
    );
    return r.count;
  });
  return { created, skipped: preview.total - created };
}

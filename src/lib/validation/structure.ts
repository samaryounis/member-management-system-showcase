/**
 * Settings lists (SPEC §11): centers, villages / party units, positions, committees, and the personal-origin lists
 * (governorates and their markaz / qism / city units).
 */
import { z } from "zod";
import { cleanLine } from "../arabic";
import { ORIGIN_DISTRICT_TYPES } from "../member-labels";

export const STRUCTURE_KINDS = ["center", "village", "position", "committee", "committeeRole", "originGov", "originDistrict"] as const;
export type StructureKind = (typeof STRUCTURE_KINDS)[number];

export const STRUCTURE_LABELS: Readonly<Record<StructureKind, { one: string; many: string }>> = {
  center: { one: "المركز", many: "المراكز" },
  village: { one: "القرية / الوحدة الحزبية", many: "القرى / الوحدات الحزبية" },
  position: { one: "المنصب", many: "المناصب الحزبية" },
  committee: { one: "الأمانة", many: "الأمانات النوعية" },
  committeeRole: { one: "الدور", many: "الأدوار في الأمانات" },
  originGov: { one: "المحافظة", many: "محافظات الإقامة" },
  originDistrict: { one: "المركز / القسم", many: "مراكز وأقسام الإقامة" },
};

/** Letters (Arabic/Latin), digits, spaces and a few separators; 2–60 characters after tidying spaces. */
export const structureNameSchema = z
  .string()
  .transform(cleanLine)
  .pipe(
    z
      .string()
      .min(2, "الاسم قصير جدًا")
      .max(60, "الاسم طويل جدًا (٦٠ حرفًا كحد أقصى)")
      .regex(/^[\p{L}\p{M}\p{N} ()\-/.،]+$/u, "الاسم يحتوي على رموز غير مسموحة"),
  );

const kind = z.enum(STRUCTURE_KINDS);
const id = z.number().int().positive();
const districtType = z.enum(ORIGIN_DISTRICT_TYPES);

export const createStructureSchema = z
  .object({ kind, name: structureNameSchema, parentId: id.optional(), districtType: districtType.optional() })
  .refine((v) => !hasParent(v.kind) || v.parentId !== undefined, { path: ["parentId"], message: "اختر القائمة الأم" })
  .refine((v) => v.kind !== "originDistrict" || v.districtType !== undefined, { path: ["districtType"], message: "اختر النوع" });

/**
 * districtType: origin districts only (change مركز / قسم / مدينة).
 * centerLevelName: secretariats only — the name at center level when it differs ("" = the same name).
 */
export const renameStructureSchema = z
  .object({
    kind,
    id,
    name: structureNameSchema,
    districtType: districtType.optional(),
    centerLevelName: z.union([z.literal(""), structureNameSchema]).optional(),
  })
  .refine((v) => v.centerLevelName === undefined || v.kind === "committee", { path: ["centerLevelName"], message: "للأمانات فقط" });
export const moveStructureSchema = z.object({ kind, id, direction: z.enum(["up", "down"]) });
export const deleteStructureSchema = z.object({ kind, id });

/** Villages belong to a party center; origin districts to a governorate (names unique per parent). */
export function hasParent(k: StructureKind): boolean {
  return k === "village" || k === "originDistrict";
}

/** Label of the parent list ("المركز" / "المحافظة"). */
export function parentLabel(k: StructureKind): string {
  return k === "originDistrict" ? "المحافظة" : "المركز";
}

/** Lists with a parent are listed by name (districts: by type, then name); the others have a manual order. */
export function isReorderable(k: StructureKind): boolean {
  return !hasParent(k);
}

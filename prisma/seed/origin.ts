/**
 * Synthetic personal origin (محل الإقامة) for test members (SPEC §5, §15). SYNTHETIC DATA ONLY.
 * Shared by the seed (prisma/seed/index.ts) and the dev script scripts/seed-origin.ts.
 *
 * The reference lists (OriginGovernorate / OriginDistrict) are NOT seeded here: the migration
 * 20261210090000_origin_places inserts them, so they exist in every database.
 *
 * Mix: ~85% أسيوط (district = the party center's markaz, sometimes another Asyut unit), ~15% another governorate;
 * ~3% «أخرى» with free text instead of a listed district; ~60% with a village text.
 */
import type { PrismaClient } from "@prisma/client";
import type { Rng } from "./random";

/** Party center name → its Asyut markaz/qism code (same mapping as the migration's backfill). */
export const CENTER_ORIGIN_CODE: Readonly<Record<string, string>> = {
  أسيوط: "EGY.018.003",
  ديروط: "EGY.018.010",
  القوصية: "EGY.018.009",
  منفلوط: "EGY.018.008",
  أبنوب: "EGY.018.011",
  الفتح: "EGY.018.012",
  أبوتيج: "EGY.018.005",
  "أبو تيج": "EGY.018.005",
  الغنايم: "EGY.018.006",
  "ساحل سليم": "EGY.018.013",
  البداري: "EGY.018.014",
  صدفا: "EGY.018.007",
  "قسم أول": "EGY.018.001",
  "قسم ثان": "EGY.018.002",
};
export const ASYUT_CODE = "EGY.018";

const VILLAGE_TEXTS = ["قرية تجريبية أ", "قرية تجريبية ب", "قرية تجريبية ج", "نجع تجريبي", "عزبة تجريبية", "قرية تجريبية د"] as const;
const OTHER_DISTRICT_TEXTS = ["مركز تجريبي غير مدرج", "حي تجريبي جديد", "مدينة تجريبية جديدة"] as const;

export interface OriginRef {
  asyutId: number;
  governorates: { id: number; districtIds: number[] }[];
  districtIdByCode: Map<string, number>;
}

export async function loadOriginRef(prisma: PrismaClient): Promise<OriginRef> {
  const govs = await prisma.originGovernorate.findMany({ select: { id: true, code: true, districts: { select: { id: true, code: true } } } });
  const asyut = govs.find((g) => g.code === ASYUT_CODE);
  if (!asyut || govs.length < 2) throw new Error("Origin lists are missing — run the migrations first (npx prisma migrate deploy).");
  const districtIdByCode = new Map<string, number>();
  for (const g of govs) for (const d of g.districts) if (d.code) districtIdByCode.set(d.code, d.id);
  return {
    asyutId: asyut.id,
    governorates: govs.map((g) => ({ id: g.id, districtIds: g.districts.map((d) => d.id) })),
    districtIdByCode,
  };
}

export interface SyntheticOrigin {
  originGovernorateId: number;
  originDistrictId: number | null;
  originDistrictOther: string | null;
  originVillage: string | null;
}

/** `otherGovernorateShare` = share of members from outside أسيوط (default 15%). */
export function syntheticOrigin(rng: Rng, ref: OriginRef, centerName: string | null, otherGovernorateShare = 0.15): SyntheticOrigin {
  const village = rng.chance(0.6) ? rng.pick(VILLAGE_TEXTS) : null;
  const pickGov = rng.chance(otherGovernorateShare)
    ? rng.pick(ref.governorates.filter((g) => g.id !== ref.asyutId && g.districtIds.length))
    : ref.governorates.find((g) => g.id === ref.asyutId)!;

  if (rng.chance(0.03)) {
    return { originGovernorateId: pickGov.id, originDistrictId: null, originDistrictOther: rng.pick(OTHER_DISTRICT_TEXTS), originVillage: village };
  }
  let districtId: number;
  if (pickGov.id === ref.asyutId) {
    const own = centerName ? ref.districtIdByCode.get(CENTER_ORIGIN_CODE[centerName] ?? "") : undefined;
    districtId = own && rng.chance(0.85) ? own : rng.pick(pickGov.districtIds);
  } else {
    districtId = rng.pick(pickGov.districtIds);
  }
  return { originGovernorateId: pickGov.id, originDistrictId: districtId, originDistrictOther: null, originVillage: village };
}

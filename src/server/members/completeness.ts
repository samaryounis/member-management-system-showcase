import "server-only";
import type { Prisma } from "@prisma/client";
import { MISSING_ITEMS, type MissingFilter, type MissingItem } from "@/lib/missing-data";

/**
 * What "missing" means (SPEC §9) — the ONE definition. The dashboard percentages, the missing-data list, its chips and the
 * /search?missing= filter all use it, so they can't disagree.
 */
const MISSING_WHERE: Readonly<Record<MissingItem, Prisma.MemberWhereInput>> = {
  photo: { photoPath: null },
  phone2: { phone2: null },
  // أمانة المحافظة members (no party center) can't have a party unit, so nothing is missing there.
  unit: { partyUnitId: null, centerId: { not: null } },
  // EMPLOYED / RETIRED → job title; STUDENT → university, faculty and year; GRADUATE → year or qualification.
  occupation: {
    OR: [
      { occupationStatus: { in: ["EMPLOYED", "RETIRED"] }, jobTitle: null },
      { occupationStatus: "STUDENT", OR: [{ university: null }, { faculty: null }, { academicYear: null }] },
      { occupationStatus: "GRADUATE", graduationYear: null, qualification: null },
    ],
  },
  consent: { consentDate: null },
};

export function missingWhere(item: MissingFilter): Prisma.MemberWhereInput {
  return item === "any" ? { OR: MISSING_ITEMS.map((i) => MISSING_WHERE[i]) } : MISSING_WHERE[item];
}

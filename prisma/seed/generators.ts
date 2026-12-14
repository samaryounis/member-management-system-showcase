/**
 * Synthetic person data (SPEC §13): format-valid but clearly fake.
 * - National IDs: serial digits 10–11 are always "99" (the fake marker), so they can be recognized and filtered.
 * - Party codes: random unique digits matching PARTY_CODE_PATTERN.
 */
import { PARTY_CODE_EXAMPLE, PARTY_CODE_PATTERN } from "../../src/lib/constants";
import { parseNationalId, type Gender } from "../../src/lib/national-id";
import { SECRETARIAT_ROLES } from "../data/party-lists";
import type { Rng } from "./random";

export const FAKE_ID_MARKER = "99";

/** Governorate of birth: mostly Asyut, some neighbours, a few elsewhere. */
const BIRTH_GOVERNORATES: readonly (readonly [string, number])[] = [
  ["25", 82],
  ["26", 5],
  ["24", 4],
  ["01", 3],
  ["21", 2],
  ["27", 2],
  ["02", 1],
  ["88", 1],
];

/** C YYMMDD GG 99 S G X — where G (13th digit) encodes gender. Validated with the real parser. */
export function syntheticNationalId(rng: Rng, birthDate: Date, gender: Gender, today: Date): string {
  const y = birthDate.getUTCFullYear();
  const century = y >= 2000 ? "3" : "2";
  const yymmdd =
    String(y % 100).padStart(2, "0") +
    String(birthDate.getUTCMonth() + 1).padStart(2, "0") +
    String(birthDate.getUTCDate()).padStart(2, "0");
  const gov = rng.weighted(BIRTH_GOVERNORATES);
  const genderDigit = gender === "MALE" ? rng.pick([1, 3, 5, 7, 9]) : rng.pick([0, 2, 4, 6, 8]);
  const id = century + yymmdd + gov + FAKE_ID_MARKER + rng.digits(1) + genderDigit + rng.digits(1);

  const check = parseNationalId(id, today);
  if (!check.ok || check.id.gender !== gender) throw new Error(`seed generated an invalid national ID (${check.ok ? "gender" : check.error})`);
  return id;
}

export function isSyntheticNationalId(id: string): boolean {
  return id.length === 14 && id.slice(9, 11) === FAKE_ID_MARKER;
}

/** Unique random party codes with the same length as the configured example (currently 6 digits). */
export function partyCodeFactory(rng: Rng) {
  const length = PARTY_CODE_EXAMPLE.length;
  const used = new Set<string>();
  return (): string => {
    for (let attempt = 0; attempt < 1000; attempt++) {
      const code = rng.digits(length);
      if (!used.has(code) && PARTY_CODE_PATTERN.test(code)) {
        used.add(code);
        return code;
      }
    }
    throw new Error("could not generate a unique party code — has PARTY_CODE_PATTERN changed? Update the seed.");
  };
}

/** Egyptian mobile: 01[0125] + 8 digits. */
export function syntheticPhone(rng: Rng): string {
  return "01" + rng.pick(["0", "1", "2", "5"]) + rng.digits(8);
}

/**
 * A synthetic secretariat link (SPEC §5): ~30% of members; level mostly the member's own center, sometimes the
 * governorate or another center (allowed: information only); roles mostly «عضو». Ids of rows that already exist.
 */
export function syntheticSecretariat(
  rng: Rng,
  ref: { committeeIds: readonly number[]; centerIds: readonly number[]; roles: SecretariatRoleIds },
  memberCenterId: number | null,
): { committeeId: number; committeeCenterId: number | null; committeeRoleId: number } | null {
  if (!rng.chance(0.3) || !ref.committeeIds.length) return null;
  const r = rng.next();
  const committeeCenterId =
    memberCenterId !== null && r < 0.6 ? memberCenterId : r < 0.9 || !ref.centerIds.length ? null : rng.pick(ref.centerIds);
  const role = rng.next();
  return {
    committeeId: rng.pick(ref.committeeIds),
    committeeCenterId,
    committeeRoleId: role < 0.7 ? ref.roles.member : role < 0.85 ? ref.roles.office : role < 0.95 ? ref.roles.deputy : ref.roles.head,
  };
}

/** Ids of the four starting roles (SECRETARIAT_ROLES): أمين أمانة، أمين مساعد، عضو هيئة مكتب، عضو. */
export interface SecretariatRoleIds {
  head: number;
  deputy: number;
  office: number;
  member: number;
}

/** Looks the four starting roles up by name (they come from the secretariats migration). */
export async function secretariatRoleIds(find: (name: string) => Promise<number>): Promise<SecretariatRoleIds> {
  const [head, deputy, office, member] = SECRETARIAT_ROLES;
  return { head: await find(head), deputy: await find(deputy), office: await find(office), member: await find(member) };
}

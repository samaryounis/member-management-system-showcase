/**
 * Development only: vary the personal origin (محل الإقامة) of members that existed BEFORE the origin_places
 * migration. The migration set every one of them to the Asyut markaz matching the party center; this gives the
 * dev data a realistic mix (~15% other governorates, ~3% «أخرى» text, ~60% village text). SYNTHETIC values from
 * prisma/seed/origin.ts.
 *
 *   npx tsx --env-file=.env scripts/seed-origin.ts
 *
 * - Refuses in production.
 * - Party centers, party units and party codes are NOT changed.
 * - Touches only members still at the migration default (governorate أسيوط, no village text, no «أخرى» text).
 * - Deterministic per member (random seed = member id), so running it twice changes nothing more.
 * - Writes no change log or audit rows (seed data). Prints counts only.
 */
import { PrismaClient } from "@prisma/client";
import { loadOriginRef, syntheticOrigin } from "../prisma/seed/origin";
import { Rng } from "../prisma/seed/random";

const prisma = new PrismaClient({ log: [], errorFormat: "minimal" });

/** FNV-1a: a stable number from the member id. */
function seedOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("never runs in production");
  const ref = await loadOriginRef(prisma);
  const members = await prisma.member.findMany({
    where: { originGovernorateId: ref.asyutId, originVillage: null, originDistrictOther: null },
    orderBy: { createdAt: "asc" },
    select: { id: true, originDistrictId: true, center: { select: { name: true } } },
  });

  let changed = 0;
  let outside = 0;
  for (let i = 0; i < members.length; i += 250) {
    const batch = members.slice(i, i + 250);
    const updates = batch.flatMap((m) => {
      const o = syntheticOrigin(new Rng(seedOf(m.id)), ref, m.center?.name ?? null);
      // Same as now (Asyut, same district, no texts): leave the row alone.
      if (o.originGovernorateId === ref.asyutId && o.originDistrictId === m.originDistrictId && o.originVillage === null && o.originDistrictOther === null) return [];
      if (o.originGovernorateId !== ref.asyutId) outside++;
      changed++;
      return [prisma.member.update({ where: { id: m.id }, data: o })];
    });
    if (updates.length) await prisma.$transaction(updates);
  }
  console.log(`members checked:            ${members.length}`);
  console.log(`members changed:            ${changed}`);
  console.log(`  of them outside أسيوط:    ${outside}`);
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : "failed");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

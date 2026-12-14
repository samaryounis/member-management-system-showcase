/**
 * Development only: bring an existing dev database to the real secretariats (الأمانات النوعية) without resetting it.
 *
 *   npx tsx --conditions=react-server --env-file=.env scripts/seed-secretariats.ts
 *
 * - Refuses in production, and refuses when any member's national ID is not a synthetic one (SPEC §13: dev data only).
 * - Adds the real secretariats in the party's order; members linked to an old made-up one get a synthetic real one
 *   (level and role at random); the made-up ones are then deleted.
 * - The secretariat roles become the four starting roles, in order (the first draft's «أمين الأمانة» is renamed).
 * - Members with a removed position title (أمين شباب …) get «عضو»; those titles are then deleted.
 * - Writes no change log or audit rows (it is seed data, like the original seed). Running it twice changes nothing.
 *   Prints counts only.
 */
import { PrismaClient } from "@prisma/client";
import { decryptNationalId } from "../src/lib/crypto";
import { REMOVED_POSITIONS, SECRETARIATS } from "../prisma/seed/data";
import { SECRETARIAT_ROLES } from "../prisma/data/party-lists";
import { isSyntheticNationalId, secretariatRoleIds, syntheticSecretariat } from "../prisma/seed/generators";
import { Rng } from "../prisma/seed/random";

/** The head role's name in the first draft of the secretariats migration (never committed). */
const OLD_HEAD_ROLE = "أمين الأمانة";

const prisma = new PrismaClient({ log: [], errorFormat: "minimal" });

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("never runs in production");
  const ids = await prisma.member.findMany({ select: { nationalIdEncrypted: true } });
  if (ids.some((m) => !isSyntheticNationalId(decryptNationalId(m.nationalIdEncrypted)))) {
    throw new Error("this database holds a member who is not synthetic: refusing");
  }
  const rng = new Rng(Number(process.env.SEED_RANDOM_SEED ?? 20261209) + 3);

  // 1. The real secretariats, in order (existing names keep their id and members).
  const real = new Set(SECRETARIATS.map((s) => s.name));
  for (const [i, s] of SECRETARIATS.entries()) {
    const data = { centerLevelName: s.centerLevelName ?? null, sortOrder: i + 1 };
    await prisma.committee.upsert({ where: { name: s.name }, update: data, create: { name: s.name, ...data } });
  }
  const committees = await prisma.committee.findMany({ select: { id: true, name: true } });
  const realIds = committees.filter((c) => real.has(c.name)).map((c) => c.id);
  const madeUp = committees.filter((c) => !real.has(c.name)).map((c) => c.id);

  // 1b. The four starting roles, in order. A database migrated with the first draft has «أمين الأمانة» and no
  //     «عضو هيئة مكتب»: renamed / added (the rename keeps its members).
  const renamedRoles = (await prisma.committeeRole.updateMany({ where: { name: OLD_HEAD_ROLE }, data: { name: SECRETARIAT_ROLES[0] } })).count;
  for (const [i, name] of SECRETARIAT_ROLES.entries()) {
    await prisma.committeeRole.upsert({ where: { name }, update: { sortOrder: i + 1 }, create: { name, sortOrder: i + 1 } });
  }

  // 2. Members of made-up secretariats → a synthetic real one; 3. then the made-up ones go.
  const role = async (name: string) => (await prisma.committeeRole.findUniqueOrThrow({ where: { name }, select: { id: true } })).id;
  const ref = {
    committeeIds: realIds,
    centerIds: (await prisma.center.findMany({ select: { id: true } })).map((c) => c.id),
    roles: await secretariatRoleIds(role),
  };
  const moved = await prisma.member.findMany({ where: { committeeId: { in: madeUp } }, select: { id: true, centerId: true } });
  for (let i = 0; i < moved.length; i += 250) {
    await prisma.$transaction(
      moved.slice(i, i + 250).map((m) => {
        let link = syntheticSecretariat(rng, ref, m.centerId);
        while (!link) link = syntheticSecretariat(rng, ref, m.centerId); // they had one: keep one
        return prisma.member.update({ where: { id: m.id }, data: link });
      }),
    );
  }
  const deletedCommittees = (await prisma.committee.deleteMany({ where: { id: { in: madeUp } } })).count;

  // 4. Removed position titles → «عضو».
  const memberPosition = await prisma.partyPosition.findUniqueOrThrow({ where: { name: "عضو" }, select: { id: true } });
  const removed = await prisma.partyPosition.findMany({ where: { name: { in: [...REMOVED_POSITIONS] } }, select: { id: true } });
  const repositioned = (
    await prisma.member.updateMany({ where: { positionId: { in: removed.map((p) => p.id) } }, data: { positionId: memberPosition.id } })
  ).count;
  const deletedPositions = (await prisma.partyPosition.deleteMany({ where: { id: { in: removed.map((p) => p.id) } } })).count;
  const positions = await prisma.partyPosition.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true } });
  await prisma.$transaction(positions.map((p, i) => prisma.partyPosition.update({ where: { id: p.id }, data: { sortOrder: i + 1 } })));

  console.log(
    JSON.stringify({
      secretariats: await prisma.committee.count(),
      rolesRenamed: renamedRoles,
      roles: (await prisma.committeeRole.findMany({ orderBy: { sortOrder: "asc" }, select: { name: true } })).length,
      membersMovedToRealSecretariat: moved.length,
      madeUpSecretariatsDeleted: deletedCommittees,
      membersWithSecretariat: await prisma.member.count({ where: { committeeId: { not: null } } }),
      membersMovedToPositionMember: repositioned,
      positionsDeleted: deletedPositions,
    }),
  );
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : "failed");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

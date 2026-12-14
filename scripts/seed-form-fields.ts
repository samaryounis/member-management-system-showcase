/**
 * Development only: fill the official membership form fields (SPEC §5) for members that were seeded BEFORE the
 * official_form migration, without resetting the database. SYNTHETIC values from prisma/seed/form-fields.ts.
 *
 *   npx tsx --env-file=.env scripts/seed-form-fields.ts
 *
 * - Refuses in production.
 * - Touches only members whose new fields are all still at their defaults and who have no syndicates,
 *   so anything typed in the app since the migration is left alone. Running it twice changes nothing.
 * - Writes no change log or audit rows (it is seed data, like the original seed). Prints counts only.
 */
import { PrismaClient, type Prisma } from "@prisma/client";
import { todayInCairo } from "../src/lib/dates";
import { syntheticFormFields } from "../prisma/seed/form-fields";
import { Rng } from "../prisma/seed/random";

const prisma = new PrismaClient({ log: [], errorFormat: "minimal" });

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("never runs in production");
  const rng = new Rng(Number(process.env.SEED_RANDOM_SEED ?? 20261209) + 1);
  const today = todayInCairo();

  const untouched: Prisma.MemberWhereInput = {
    formType: "FIRST_TIME",
    email: null,
    idIssueDate: null,
    maritalStatus: null,
    militaryStatus: null,
    higherDegrees: null,
    employerAddress: null,
    hasPreviousParty: false,
    wasParliamentMember: false,
    hasAwards: false,
    feeAmount: null,
    attReceiptCopy: false,
    attIdCopy: false,
    attCouncilCardCopy: false,
    syndicates: { none: {} },
  };
  const members = await prisma.member.findMany({
    where: untouched,
    orderBy: { createdAt: "asc" },
    select: { id: true, gender: true, birthDate: true, joinDate: true, occupationStatus: true, educationLevel: true },
  });

  let syndicates = 0;
  for (let i = 0; i < members.length; i += 250) {
    const batch = members.slice(i, i + 250);
    await prisma.$transaction(
      batch.flatMap((m, j) => {
        const f = syntheticFormFields(rng, {
          gender: m.gender,
          birthDate: m.birthDate,
          joinDate: m.joinDate,
          occupationStatus: m.occupationStatus,
          educationLevel: m.educationLevel,
          today,
          serial: 100_000 + i + j,
        });
        syndicates += f.syndicates.length;
        const ops: Prisma.PrismaPromise<unknown>[] = [
          prisma.member.update({ where: { id: m.id }, data: f.columns as Prisma.MemberUncheckedUpdateInput }),
        ];
        if (f.syndicates.length) ops.push(prisma.memberSyndicate.createMany({ data: f.syndicates.map((s) => ({ ...s, memberId: m.id })) }));
        return ops;
      }),
    );
  }
  console.log(`members filled:      ${members.length}`);
  console.log(`syndicate rows:      ${syndicates}`);
}

main()
  .catch((e: unknown) => {
    console.error(`backfill failed: ${e instanceof Error ? e.message.replace(/:\/\/[^@]+@/g, "://***@") : String(e)}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

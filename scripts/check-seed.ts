/**
 * Integrity check of a seeded DEVELOPMENT database (Phase 3). Prints counts and PASS/FAIL only — never personal data.
 *   npx tsx --conditions=react-server --env-file=.env scripts/check-seed.ts
 * Decrypts every national ID in memory to prove the keys, format and derived columns agree.
 */
import { PrismaClient } from "@prisma/client";
import { normalizeArabic } from "../src/lib/arabic";
import { PARTY_CODE_PATTERN } from "../src/lib/constants";
import { decryptNationalId, hashNationalId } from "../src/lib/crypto";
import { isOldEnoughAt, parseNationalId } from "../src/lib/national-id";
import { isValidEgyptianMobile } from "../src/lib/phone";
import { isSyntheticNationalId } from "../prisma/seed/generators";

const prisma = new PrismaClient({ log: [], errorFormat: "minimal" });
let failures = 0;

function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function main() {
  const members = await prisma.member.findMany({
    include: {
      partyUnit: { select: { centerId: true } },
      originDistrict: { select: { governorateId: true } },
      originGovernorate: { select: { code: true } },
    },
  });
  check("members exist", members.length > 0, `${members.length}`);

  let idProblems = 0;
  let synthetic = 0;
  for (const m of members) {
    const id = decryptNationalId(m.nationalIdEncrypted);
    const p = parseNationalId(id);
    if (isSyntheticNationalId(id)) synthetic++;
    if (
      !p.ok ||
      hashNationalId(id) !== m.nationalIdHash ||
      id.slice(-4) !== m.nationalIdLast4 ||
      p.id.birthDate.getTime() !== m.birthDate.getTime() ||
      p.id.gender !== m.gender ||
      !isOldEnoughAt(m.birthDate, m.joinDate)
    ) idProblems++;
  }
  check("every national ID decrypts, validates and matches hash/last4/birthDate/gender/age≥18", idProblems === 0, `${idProblems} problems`);
  check("every national ID carries the fake marker 99", synthetic === members.length, `${synthetic}/${members.length}`);

  const withCode = members.flatMap((m) => (m.partyCode === null ? [] : [m.partyCode]));
  check("party codes unique (when filled)", new Set(withCode).size === withCode.length);
  check("party codes match PARTY_CODE_PATTERN", withCode.every((c) => PARTY_CODE_PATTERN.test(c)));
  check("some codes keep a leading zero", withCode.some((c) => c.startsWith("0")));
  const noCode = members.length - withCode.length;
  check("some members without a party code (~5%)", noCode > 0 && noCode < members.length * 0.1, `${noCode}`);
  const noCenter = members.filter((m) => m.centerId === null).length;
  check("some members at أمانة المحافظة (no center, ~5%)", noCenter > 0 && noCenter < members.length * 0.1, `${noCenter}`);
  check("phones valid", members.every((m) => isValidEgyptianMobile(m.phone) && (m.phone2 === null || isValidEgyptianMobile(m.phone2))));
  check("nameNormalized = normalizeArabic(fullName)", members.every((m) => m.nameNormalized === normalizeArabic(m.fullName)));
  check("full names have ≥3 words", members.every((m) => m.fullName.trim().split(/\s+/).length >= 3));
  check("party unit belongs to the member's center", members.every((m) => !m.partyUnit || m.partyUnit.centerId === m.centerId));
  check(
    "origin: exactly one of listed district / «أخرى» text, district in the governorate",
    members.every((m) => (m.originDistrictId === null) !== (m.originDistrictOther === null) && (!m.originDistrict || m.originDistrict.governorateId === m.originGovernorateId)),
  );
  const outside = members.filter((m) => m.originGovernorate.code !== "EGY.018").length / members.length;
  check("origin outside أسيوط for ~15%", outside > 0.1 && outside < 0.2, `${(outside * 100).toFixed(1)}%`);
  check(
    "occupation fields match status",
    members.every((m) => {
      switch (m.occupationStatus) {
        case "EMPLOYED":
        case "RETIRED": return !!m.jobTitle && m.university === null && m.academicYear === null;
        case "STUDENT": return !!m.university && !!m.faculty && m.academicYear !== null && m.jobTitle === null;
        case "GRADUATE": return (m.graduationYear !== null || !!m.qualification) && m.jobTitle === null && m.academicYear === null;
        case "NOT_WORKING": return m.jobTitle === null && m.university === null;
      }
    }),
  );
  check("join date not in the future", members.every((m) => m.joinDate.getTime() <= Date.now()));
  const consentPct = (members.filter((m) => m.consentDate).length / members.length) * 100;
  check("consent recorded for ~90%", consentPct > 85 && consentPct < 95, `${consentPct.toFixed(1)}%`);
  check("no photos in seed", members.every((m) => m.photoPath === null));

  const attendance = await prisma.memberActivity.count();
  check("attendance ≈ 25,000", attendance > 22_000 && attendance < 28_000, `${attendance}`);
  const early = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM "MemberActivity" ma
    JOIN "Member" m ON m.id = ma."memberId" JOIN "Activity" a ON a.id = ma."activityId"
    WHERE m."joinDate" > a.date`;
  check("nobody attended before joining", Number(early[0]!.n) === 0);
  const wrongCenter = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM "MemberActivity" ma
    JOIN "Member" m ON m.id = ma."memberId" JOIN "Activity" a ON a.id = ma."activityId"
    WHERE a."centerId" IS NOT NULL AND a."centerId" IS DISTINCT FROM m."centerId"`;
  check("center activities only have that center's members", Number(wrongCenter[0]!.n) === 0);

  const moves = await prisma.memberCenterHistory.findMany({ include: { member: { select: { centerId: true, partyUnitId: true } } } });
  check("moves end at the member's current center/unit", moves.every((mv) => mv.toCenterId === mv.member.centerId && mv.toPartyUnitId === mv.member.partyUnitId));
  check("center moves have a reason", moves.every((mv) => mv.fromCenterId === mv.toCenterId || !!mv.reason));
  const sensitiveWithValues = await prisma.memberChangeLog.count({
    where: { field: { in: ["fullName", "phone", "phone2", "address", "notes", "photoPath", "nationalIdEncrypted"] }, OR: [{ oldValue: { not: null } }, { newValue: { not: null } }] },
  });
  check("sensitive change-log rows carry no values", sensitiveWithValues === 0);
  const corr = await prisma.dataCorrectionRequest.groupBy({ by: ["status"], _count: true });
  check("correction requests in all three statuses", corr.length === 3, corr.map((c) => `${c.status}=${c._count}`).join(" "));

  const t0 = performance.now();
  const tokens = ["احمد", "محمد"];
  const hits = await prisma.member.findMany({
    where: { AND: tokens.map((t) => ({ nameNormalized: { contains: t } })) },
    take: 25,
    orderBy: { fullName: "asc" },
    select: { id: true },
  });
  const ms = performance.now() - t0;
  check("name search 'أحمد محمد' answers < 300 ms", ms < 300, `${hits.length} rows, ${ms.toFixed(0)} ms`);
  const alef = await prisma.member.count({ where: { nameNormalized: { contains: normalizeArabic("أحمد") } } });
  const plain = await prisma.member.count({ where: { nameNormalized: { contains: normalizeArabic("احمد") } } });
  check("'أحمد' and 'احمد' find the same members", alef === plain && alef > 0, `${alef}`);

  console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main()
  .catch((e: unknown) => {
    console.error(`check failed to run: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

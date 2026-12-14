/**
 * Development seed (IMPLEMENTATION_PLAN Phase 3, SPEC §15, ARCHITECTURE §6). SYNTHETIC DATA ONLY.
 *
 *   npx prisma db seed            (Prisma loads .env and runs this with tsx)
 *
 * Safety: refuses to run in production or on a database that already has users or members.
 * To start over in development:  npx prisma migrate reset   (drops everything, re-applies migrations, re-seeds)
 * Output: counts only — never names, IDs, phones or passwords.
 */
import bcrypt from "bcryptjs";
import { PrismaClient, type Prisma } from "@prisma/client";
import { normalizeArabic } from "../../src/lib/arabic";
import { encryptNationalId, getNationalIdKeys, hashNationalId, nationalIdLast4 } from "../../src/lib/crypto";
import { makeDate, todayInCairo } from "../../src/lib/dates";
import type { Gender } from "../../src/lib/national-id";
import {
  ACTIVITY_TEMPLATES,
  CENTERS,
  SECRETARIATS,
  CORRECTION_DESCRIPTIONS,
  EMPLOYERS,
  FAMILY_NAMES,
  FEMALE_FIRST_NAMES,
  JOB_TITLES,
  MALE_FIRST_NAMES,
  MOVE_REASONS,
  PLACES,
  POSITIONS,
  QUALIFICATIONS,
  STREETS,
  UNIVERSITIES,
} from "./data";
import { syntheticFormFields, type FormFields } from "./form-fields";
import { partyCodeFactory, secretariatRoleIds, syntheticNationalId, syntheticPhone, syntheticSecretariat } from "./generators";
import { loadOriginRef, syntheticOrigin } from "./origin";
import { Rng } from "./random";
import { NO_CENTER_LABEL } from "../../src/lib/member-labels";
import { storeKeyChecks } from "../../src/server/key-check";

const prisma = new PrismaClient({ log: [], errorFormat: "minimal" });
const rng = new Rng(Number(process.env.SEED_RANDOM_SEED ?? 20261209));
const TODAY = todayInCairo();
const MEMBER_COUNT = Number(process.env.SEED_MEMBER_COUNT ?? 5000);
const ACTIVITY_COUNT = 60;
const BCRYPT_COST = 12;
const DAY = 86_400_000;

class SeedError extends Error {}

// ---------------------------------------------------------------------------- helpers

function addYears(d: Date, years: number): Date {
  const y = d.getUTCFullYear() + years;
  return makeDate(y, d.getUTCMonth() + 1, d.getUTCDate()) ?? makeDate(y, d.getUTCMonth() + 1, 28)!;
}
function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * DAY);
}
function maxDate(a: Date, b: Date): Date {
  return a.getTime() > b.getTime() ? a : b;
}
/** A timestamp during office hours on a calendar date (for createdAt / movedAt values). */
function atOfficeHour(d: Date): Date {
  return new Date(d.getTime() + rng.int(7, 13) * 3_600_000 + rng.int(0, 59) * 60_000);
}
function arabicNumber(n: number): string {
  return n.toLocaleString("ar-EG");
}

/** SPEC §13 password rule: at least 10 characters with letters and digits. */
function seedPassword(name: string): string {
  const value = process.env[name];
  if (!value) throw new SeedError(`${name} is empty in .env — set it before seeding.`);
  if (value.length < 10 || !/\p{L}/u.test(value) || !/\d/.test(value)) {
    throw new SeedError(`${name} must be at least 10 characters and contain letters and digits.`);
  }
  return value;
}

async function inBatches<T>(rows: T[], size: number, insert: (batch: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += size) await insert(rows.slice(i, i + size));
}

// ---------------------------------------------------------------------------- main

async function main() {
  if (process.env.NODE_ENV === "production") throw new SeedError("The seed never runs in production.");
  getNationalIdKeys(); // fail fast if the encryption keys are missing or invalid

  const existing = (await prisma.user.count()) + (await prisma.member.count());
  if (existing > 0) {
    throw new SeedError(
      "The database already has users or members; the seed only runs on an empty database.\n" +
        "To start over in development: npx prisma migrate reset",
    );
  }

  const adminUsername = (process.env.SEED_ADMIN_USERNAME || "admin").toLowerCase();
  const adminPassword = seedPassword("SEED_ADMIN_PASSWORD");
  const demoPassword = seedPassword("SEED_DEMO_PASSWORD");

  // -- structure ------------------------------------------------------------------------------
  const centers = await prisma.center.createManyAndReturn({
    data: CENTERS.map((name, i) => ({ name, sortOrder: i + 1 })),
    select: { id: true, name: true },
  });
  const centerByName = new Map(centers.map((c) => [c.name, c]));
  const centerName = new Map(centers.map((c) => [c.id, c.name]));

  const villageRows: Prisma.VillageCreateManyInput[] = [];
  for (const c of centers) {
    const count = rng.int(3, 6);
    for (let n = 1; n <= count; n++) {
      const name = `قرية تجريبية ${arabicNumber(n)}`;
      villageRows.push({ name, nameNormalized: normalizeArabic(name), centerId: c.id });
    }
  }
  const villages = await prisma.village.createManyAndReturn({
    data: villageRows,
    select: { id: true, name: true, centerId: true },
  });
  const villagesByCenter = new Map<number, typeof villages>();
  for (const v of villages) villagesByCenter.set(v.centerId, [...(villagesByCenter.get(v.centerId) ?? []), v]);
  const villageName = new Map(villages.map((v) => [v.id, v.name]));

  // Personal origin lists come from the migration (all governorates and their units).
  const originRef = await loadOriginRef(prisma);

  const positions = await prisma.partyPosition.createManyAndReturn({
    data: POSITIONS.map(([name], i) => ({ name, sortOrder: i + 1 })),
    select: { id: true, name: true },
  });
  const positionWeights = positions.map((p, i) => [p, POSITIONS[i]![1]] as const);
  const positionName = new Map(positions.map((p) => [p.id, p.name]));
  const memberPosition = positions.find((p) => p.name === "عضو")!;

  // The real secretariats; their roles come from the migration.
  const committees = await prisma.committee.createManyAndReturn({
    data: SECRETARIATS.map((s, i) => ({ name: s.name, centerLevelName: s.centerLevelName ?? null, sortOrder: i + 1 })),
    select: { id: true },
  });
  const roleId = async (name: string) => (await prisma.committeeRole.findUniqueOrThrow({ where: { name }, select: { id: true } })).id;
  const secretariatRef = {
    committeeIds: committees.map((c) => c.id),
    centerIds: centers.map((c) => c.id),
    roles: await secretariatRoleIds(roleId),
  };

  // -- users (one per role; ARCHITECTURE §6) -----------------------------------------------------
  const adminHash = await bcrypt.hash(adminPassword, BCRYPT_COST);
  const demoHash = await bcrypt.hash(demoPassword, BCRYPT_COST);
  // Seeded accounts skip the forced first-login password change (development convenience only).
  const base = { mustChangePassword: false, isActive: true } as const;
  const admin = await prisma.user.create({
    data: { ...base, username: adminUsername, fullName: "مدير النظام (تجريبي)", passwordHash: adminHash, role: "SUPER_ADMIN", canExport: true, allCenters: true },
  });
  const org = await prisma.user.create({
    data: { ...base, username: "org", fullName: "مسؤول التنظيم (تجريبي)", passwordHash: demoHash, role: "ORG_ADMIN", canExport: true, allCenters: true },
  });
  const dairut = centerByName.get("ديروط")!;
  const manfalut = centerByName.get("منفلوط")!;
  const entry = await prisma.user.create({
    data: { ...base, username: "entry", fullName: "مدخل بيانات ديروط (تجريبي)", passwordHash: demoHash, role: "DATA_ENTRY", centers: { create: [{ centerId: dairut.id }] } },
  });
  await prisma.user.create({
    data: { ...base, username: "viewer", fullName: "مستخدم قراءة منفلوط (تجريبي)", passwordHash: demoHash, role: "READ_ONLY", centers: { create: [{ centerId: manfalut.id }] } },
  });
  const staff = [admin.id, org.id];

  // -- members -----------------------------------------------------------------------------------
  const nextPartyCode = partyCodeFactory(rng);
  const usedIds = new Set<string>();
  const centerWeights = centers.map((c) => [c, c.name === "أسيوط" ? 1.6 : c.name === "ديروط" ? 1.3 : 1] as const);
  const earliestJoin = makeDate(2012, 1, 1)!;
  const memberRows: Prisma.MemberCreateManyInput[] = [];
  const syndicatesByHash = new Map<string, FormFields["syndicates"]>();

  for (let i = 0; i < MEMBER_COUNT; i++) {
    const gender: Gender = rng.chance(0.58) ? "MALE" : "FEMALE";
    const first = gender === "MALE" ? rng.pick(MALE_FIRST_NAMES) : rng.pick(FEMALE_FIRST_NAMES);
    const fullName = [first, rng.pick(MALE_FIRST_NAMES), rng.pick(MALE_FIRST_NAMES), rng.pick(FAMILY_NAMES)].join(" ");

    const age = rng.weighted([[rng.int(18, 25), 25], [rng.int(26, 35), 30], [rng.int(36, 50), 28], [rng.int(51, 75), 17]] as const);
    const birthDate = rng.dateBetween(addDays(addYears(TODAY, -(age + 1)), 1), addYears(TODAY, -age));

    let nationalId: string;
    do nationalId = syntheticNationalId(rng, birthDate, gender, TODAY);
    while (usedIds.has(nationalId));
    usedIds.add(nationalId);

    const adultFrom = maxDate(addYears(birthDate, 18), earliestJoin);
    const recentFrom = maxDate(adultFrom, addYears(TODAY, -3));
    const joinDate = rng.chance(0.45) ? rng.dateBetween(recentFrom, TODAY) : rng.dateBetween(adultFrom, TODAY);

    // Party affiliation: ~5% at governorate level (أمانة المحافظة, no center); the party unit is a village of the center.
    const center = rng.chance(0.05) ? null : rng.weighted(centerWeights);
    const centerVillages = center ? (villagesByCenter.get(center.id) ?? []) : [];
    const partyUnit = rng.chance(0.85) && centerVillages.length ? rng.pick(centerVillages) : null;
    const origin = syntheticOrigin(rng, originRef, center?.name ?? null);
    const position = rng.weighted(positionWeights);

    const occupationStatus = rng.weighted([
      ["EMPLOYED", 40],
      ["STUDENT", age <= 24 ? 45 : 0],
      ["GRADUATE", age <= 35 ? 20 : 5],
      ["NOT_WORKING", 15],
      ["RETIRED", age >= 60 ? 60 : 0],
    ] as const);
    const occ: Partial<Prisma.MemberCreateManyInput> = {};
    if (occupationStatus === "EMPLOYED" || occupationStatus === "RETIRED") {
      occ.jobTitle = rng.pick(JOB_TITLES);
      occ.employer = rng.pick(EMPLOYERS);
      if (rng.chance(0.4)) occ.qualification = rng.pick(QUALIFICATIONS);
    } else if (occupationStatus === "STUDENT") {
      const [university, faculties] = rng.pick(UNIVERSITIES);
      occ.university = university;
      occ.faculty = rng.pick(faculties);
      occ.academicYear = rng.int(1, 4);
    } else if (occupationStatus === "GRADUATE") {
      const [university, faculties] = rng.pick(UNIVERSITIES);
      occ.university = university;
      occ.faculty = rng.pick(faculties);
      occ.graduationYear = Math.min(TODAY.getUTCFullYear(), birthDate.getUTCFullYear() + rng.int(21, 26));
      occ.qualification = rng.pick(QUALIFICATIONS);
    }

    const educationLevel = rng.chance(0.8)
      ? rng.weighted([["NONE", 5], ["INTERMEDIATE", 30], ["ABOVE_INTERMEDIATE", 15], ["HIGHER", 45], ["POSTGRADUATE", 5]] as const)
      : null;
    const form = syntheticFormFields(rng, {
      gender, birthDate, joinDate, occupationStatus, educationLevel, today: TODAY,
      serial: i + 1,
    });
    const partyCode = rng.chance(0.05) ? null : nextPartyCode(); // some members have no party code yet
    const nationalIdHash = hashNationalId(nationalId);
    if (form.syndicates.length) syndicatesByHash.set(nationalIdHash, form.syndicates);

    const hasConsent = rng.chance(0.9);
    const createdById = center?.id === dairut.id && rng.chance(0.7) ? entry.id : rng.pick(staff);

    memberRows.push({
      partyCode,
      fullName,
      nameNormalized: normalizeArabic(fullName),
      nationalIdEncrypted: encryptNationalId(nationalId),
      nationalIdHash,
      nationalIdLast4: nationalIdLast4(nationalId),
      birthDate,
      gender,
      phone: syntheticPhone(rng),
      phone2: rng.chance(0.6) ? syntheticPhone(rng) : null,
      ...origin,
      address: rng.chance(0.7) ? `${rng.pick(STREETS)}، ${origin.originVillage ?? "المدينة"}` : null,
      centerId: center?.id ?? null,
      partyUnitId: partyUnit?.id ?? null,
      positionId: position.id,
      ...syntheticSecretariat(rng, secretariatRef, center?.id ?? null),
      occupationStatus,
      ...occ,
      educationLevel,
      ...form.columns,
      formType: form.columns.formType ?? "FIRST_TIME",
      joinDate,
      status: rng.chance(0.9) ? "ACTIVE" : "INACTIVE",
      notes: rng.chance(0.08) ? rng.pick(["عضو نشط في الأنشطة الشبابية", "يفضل التواصل مساءً", "شارك في تنظيم القوافل"]) : null,
      consentDate: hasConsent ? joinDate : null,
      consentMethod: hasConsent ? (rng.chance(0.92) ? "PAPER_FORM" : "OTHER") : null,
      consentRecordedById: hasConsent ? createdById : null,
      createdById,
      updatedById: createdById,
      createdAt: atOfficeHour(joinDate),
    });
  }

  const members: { id: string; nationalIdHash: string; centerId: number | null; partyUnitId: number | null; positionId: number; joinDate: Date }[] = [];
  await inBatches(memberRows, 1000, async (batch) => {
    members.push(
      ...(await prisma.member.createManyAndReturn({
        data: batch,
        select: { id: true, nationalIdHash: true, centerId: true, partyUnitId: true, positionId: true, joinDate: true },
      })),
    );
  });
  const syndicateRows = members.flatMap((m) => (syndicatesByHash.get(m.nationalIdHash) ?? []).map((s) => ({ ...s, memberId: m.id })));
  await inBatches(syndicateRows, 4000, (batch) => prisma.memberSyndicate.createMany({ data: batch }));

  // -- activities and attendance ----------------------------------------------------------------
  const activityRows: Prisma.ActivityCreateManyInput[] = [];
  for (let i = 0; i < ACTIVITY_COUNT; i++) {
    const [type, title] = rng.pick(ACTIVITY_TEMPLATES);
    const center = rng.chance(0.7) ? rng.pick(centers) : null;
    const date = rng.dateBetween(addDays(TODAY, -730), TODAY);
    activityRows.push({
      title: `${title} — ${center ? `مركز ${center.name}` : "المحافظة"}`,
      type: type as Prisma.ActivityCreateManyInput["type"],
      date,
      centerId: center?.id ?? null,
      place: `${rng.pick(PLACES)}${center ? ` — ${center.name}` : ""}`,
      description: "فعالية تجريبية (بيانات اختبار).",
      createdById: rng.pick(staff),
      createdAt: atOfficeHour(date),
    });
  }
  const activities = await prisma.activity.createManyAndReturn({
    data: activityRows,
    select: { id: true, date: true, centerId: true },
  });

  const attendanceRows: Prisma.MemberActivityCreateManyInput[] = [];
  for (const a of activities) {
    const eligible = members.filter((m) => m.joinDate <= a.date && (a.centerId === null || m.centerId === a.centerId));
    // Tuned for ~25,000 attendance rows in total with 5,000 members and 60 activities (SPEC §15).
    const k = a.centerId === null ? Math.min(eligible.length, rng.int(800, 1250)) : Math.round((eligible.length * rng.int(50, 80)) / 100);
    for (const m of rng.sample(eligible, k)) {
      attendanceRows.push({
        memberId: m.id,
        activityId: a.id,
        participationRole: rng.weighted([["ATTENDEE", 90], ["SPEAKER", 4], ["ORGANIZER", 6]] as const),
        addedById: a.centerId === dairut.id && rng.chance(0.5) ? entry.id : rng.pick(staff),
        createdAt: atOfficeHour(a.date),
      });
    }
  }
  await inBatches(attendanceRows, 4000, (batch) => prisma.memberActivity.createMany({ data: batch }));

  // -- member history: moves + change log (SPEC §6A) ---------------------------------------------
  const moveRows: Prisma.MemberCenterHistoryCreateManyInput[] = [];
  const changeRows: Prisma.MemberChangeLogCreateManyInput[] = [];

  for (const m of rng.sample(members, 300)) {
    const movedAt = atOfficeHour(rng.dateBetween(m.joinDate, TODAY));
    const movedById = rng.pick(staff);
    const ownUnits = m.centerId ? (villagesByCenter.get(m.centerId) ?? []) : [];
    let fromCenterId: number | null = m.centerId;
    let fromPartyUnitId: number | null;
    let reason: string | null;

    // Members of أمانة المحافظة (no center) always came from a center; others moved center (60%) or unit only.
    if (m.centerId === null || rng.chance(0.6)) {
      fromCenterId = rng.chance(0.05) && m.centerId !== null ? null : rng.pick(centers.filter((c) => c.id !== m.centerId)).id;
      const fromUnits = fromCenterId ? (villagesByCenter.get(fromCenterId) ?? []) : [];
      fromPartyUnitId = rng.chance(0.8) && fromUnits.length ? rng.pick(fromUnits).id : null;
      reason = rng.pick(MOVE_REASONS);
    } else {
      const options = [null, ...ownUnits.map((v) => v.id)].filter((id) => id !== m.partyUnitId);
      fromPartyUnitId = rng.pick(options);
      reason = rng.chance(0.5) ? rng.pick(MOVE_REASONS) : null;
    }

    moveRows.push({
      memberId: m.id, fromCenterId, toCenterId: m.centerId, fromPartyUnitId, toPartyUnitId: m.partyUnitId,
      movedAt, movedById, reason, createdAt: movedAt,
    });
    const log = (field: string, oldValue: string | null, newValue: string | null) =>
      changeRows.push({ memberId: m.id, changedById: movedById, changedAt: movedAt, field, oldValue, newValue, createdAt: movedAt });
    const centerText = (id: number | null) => (id === null ? NO_CENTER_LABEL : centerName.get(id)!);
    if (fromCenterId !== m.centerId) log("centerId", centerText(fromCenterId), centerText(m.centerId));
    if (fromPartyUnitId !== m.partyUnitId) {
      log("partyUnitId", fromPartyUnitId ? villageName.get(fromPartyUnitId)! : null, m.partyUnitId ? villageName.get(m.partyUnitId)! : null);
    }
  }

  // Sensitive field edits: the log records only that the field changed — no values.
  for (const m of rng.sample(members, 150)) {
    const at = atOfficeHour(rng.dateBetween(m.joinDate, TODAY));
    changeRows.push({ memberId: m.id, changedById: rng.pick(staff), changedAt: at, field: "phone", oldValue: null, newValue: null, createdAt: at });
  }
  // Non-sensitive edits: promotions from "عضو" to the member's current position.
  for (const m of rng.sample(members.filter((x) => x.positionId !== memberPosition.id), 100)) {
    const at = atOfficeHour(rng.dateBetween(m.joinDate, TODAY));
    changeRows.push({
      memberId: m.id, changedById: rng.pick(staff), changedAt: at, field: "positionId",
      oldValue: memberPosition.name, newValue: positionName.get(m.positionId)!, createdAt: at,
    });
  }
  await prisma.memberCenterHistory.createMany({ data: moveRows });
  await inBatches(changeRows, 4000, (batch) => prisma.memberChangeLog.createMany({ data: batch }));

  // -- data correction requests (SPEC §6B) --------------------------------------------------------
  const correctionRows: Prisma.DataCorrectionRequestCreateManyInput[] = [];
  const statuses = ["OPEN", "OPEN", "OPEN", "OPEN", "OPEN", "OPEN", "OPEN", "OPEN", "OPEN", "OPEN",
    "DONE", "DONE", "DONE", "DONE", "DONE", "DONE", "DONE", "REJECTED", "REJECTED", "REJECTED"] as const;
  const now = new Date();
  for (const [i, m] of rng.sample(members, statuses.length).entries()) {
    const status = statuses[i]!;
    const requestedAt = atOfficeHour(rng.dateBetween(addDays(TODAY, -120), addDays(TODAY, -1)));
    const handledAt = status === "OPEN" ? null : new Date(Math.min(requestedAt.getTime() + rng.int(1, 20) * DAY, now.getTime()));
    correctionRows.push({
      memberId: m.id,
      requestedAt,
      requestedById: m.centerId === dairut.id ? entry.id : org.id,
      description: rng.pick(CORRECTION_DESCRIPTIONS),
      status,
      handledById: status === "OPEN" ? null : rng.pick(staff),
      handledAt,
      handlingNote:
        status === "DONE" ? "تم التصحيح من شاشة تعديل العضو" : status === "REJECTED" ? "البيانات المسجلة مطابقة للاستمارة الورقية" : null,
      createdAt: requestedAt,
    });
  }
  await prisma.dataCorrectionRequest.createMany({ data: correctionRows });

  await prisma.auditLog.create({
    data: {
      actorId: admin.id,
      action: "system.seed",
      entityType: "System",
      summary: "تهيئة قاعدة البيانات ببيانات تجريبية",
      details: { members: members.length, activities: activities.length, attendance: attendanceRows.length },
    },
  });

  // The key check, as setup:production stores it (Phase 12 B): the app checks it at every start.
  await storeKeyChecks(prisma);

  // -- summary: counts only -----------------------------------------------------------------------
  const counts = {
    centers: await prisma.center.count(),
    villages: await prisma.village.count(),
    originGovernorates: await prisma.originGovernorate.count(),
    originDistricts: await prisma.originDistrict.count(),
    membersWithoutCenter: await prisma.member.count({ where: { centerId: null } }),
    membersWithoutPartyCode: await prisma.member.count({ where: { partyCode: null } }),
    membersOutsideAsyut: await prisma.member.count({ where: { originGovernorateId: { not: originRef.asyutId } } }),
    positions: await prisma.partyPosition.count(),
    committees: await prisma.committee.count(),
    users: await prisma.user.count(),
    members: await prisma.member.count(),
    syndicateMemberships: await prisma.memberSyndicate.count(),
    activities: await prisma.activity.count(),
    attendance: await prisma.memberActivity.count(),
    centerMoves: await prisma.memberCenterHistory.count(),
    changeLogRows: await prisma.memberChangeLog.count(),
    correctionRequests: await prisma.dataCorrectionRequest.count(),
  };
  console.log("Seed finished (synthetic data):");
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k.padEnd(20)} ${v}`);
  console.log(`  demo logins: ${adminUsername}, org, entry (ديروط), viewer (منفلوط) — passwords from .env`);
}

main()
  .catch((e: unknown) => {
    // No stack or data dump: messages here never contain personal data.
    console.error(e instanceof SeedError ? `Seed stopped: ${e.message}` : `Seed failed: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

/**
 * Synthetic values for the official membership form fields (SPEC §5, §15). SYNTHETIC DATA ONLY.
 * Shared by the seed (prisma/seed/index.ts) and the dev backfill (scripts/seed-form-fields.ts).
 *
 * Mix: ~25% renewal forms, ~30% previous party (≈70% none), ~5% parliament, ~20% with 1–2 syndicates,
 * ~4% awards, military service for males only, ID card dates for ~85%, fee for ~70%.
 */
import type { Prisma } from "@prisma/client";
import { makeDate } from "../../src/lib/dates";
import type { Gender } from "../../src/lib/national-id";
import type { Rng } from "./random";

const PREVIOUS_PARTIES = ["حزب سابق (تجريبي) أ", "حزب سابق (تجريبي) ب", "حزب سابق (تجريبي) ج"] as const;
const PREVIOUS_POSITIONS = ["عضو", "عضو أمانة", "أمين قرية", "أمين شباب", null] as const;
const PARLIAMENT_TERMS = ["الفصل التشريعي الأول", "الفصل التشريعي الثاني", "الفصل التشريعي الثالث"] as const;
const SYNDICATES = [
  "نقابة المعلمين",
  "نقابة المهندسين",
  "نقابة الأطباء",
  "نقابة المحامين",
  "نقابة التجاريين",
  "نقابة الزراعيين",
  "نقابة التمريض",
  "نقابة الصيادلة",
] as const;
const AWARD_BODIES = ["محافظة أسيوط", "جامعة أسيوط", "وزارة الشباب والرياضة", "مديرية التربية والتعليم"] as const;
const HIGHER_DEGREES = ["ماجستير", "دكتوراه", "دبلوم دراسات عليا", "دبلوم مهني"] as const;
const FEES = ["50.00", "100.00", "100.00", "200.00"] as const;

export interface FormFieldsInput {
  gender: Gender;
  birthDate: Date;
  joinDate: Date;
  occupationStatus: string;
  educationLevel: string | null;
  today: Date;
  /** Unique number used for the synthetic email and receipt number. */
  serial: number;
}

export interface FormFields {
  columns: Partial<Prisma.MemberCreateManyInput>;
  syndicates: { institutionName: string; membershipNumber: string | null }[];
}

function addYears(d: Date, years: number): Date {
  const y = d.getUTCFullYear() + years;
  return makeDate(y, d.getUTCMonth() + 1, d.getUTCDate()) ?? makeDate(y, d.getUTCMonth() + 1, 28)!;
}
const later = (a: Date, b: Date) => (a.getTime() > b.getTime() ? a : b);
const earlier = (a: Date, b: Date) => (a.getTime() < b.getTime() ? a : b);

export function syntheticFormFields(rng: Rng, m: FormFieldsInput): FormFields {
  const age = m.today.getUTCFullYear() - m.birthDate.getUTCFullYear();
  const c: Partial<Prisma.MemberCreateManyInput> = {};

  c.formType = rng.chance(0.25) ? "RENEWAL" : "FIRST_TIME";
  // example.com is reserved for examples: these addresses can never reach a real person.
  if (rng.chance(0.35)) c.email = `member${m.serial}@example.com`;

  // National ID card: issued after age 16, valid 7 years (some already expired).
  if (rng.chance(0.85)) {
    const from = later(addYears(m.birthDate, 16), addYears(m.today, -9));
    const issue = rng.dateBetween(from, m.today);
    c.idIssueDate = issue;
    c.idExpiryDate = addYears(issue, 7);
  }

  c.maritalStatus = rng.chance(0.9)
    ? rng.weighted([
        ["SINGLE", age < 25 ? 70 : age < 35 ? 30 : 8],
        ["MARRIED", age < 25 ? 28 : 65],
        ["DIVORCED", 4],
        ["WIDOWED", age > 55 ? 15 : 1],
      ] as const)
    : null;

  if (m.gender === "MALE" && rng.chance(0.9)) {
    c.militaryStatus =
      m.occupationStatus === "STUDENT"
        ? "POSTPONED"
        : rng.weighted([
            ["COMPLETED", 60],
            ["EXEMPT", 30],
            ["IN_SERVICE", age < 30 ? 6 : 0],
            ["POSTPONED", age < 30 ? 6 : 0],
          ] as const);
  }

  if ((m.educationLevel === "HIGHER" || m.educationLevel === "POSTGRADUATE") && rng.chance(m.educationLevel === "POSTGRADUATE" ? 0.8 : 0.05)) {
    c.higherDegrees = rng.pick(HIGHER_DEGREES);
  }
  if ((m.occupationStatus === "EMPLOYED" || m.occupationStatus === "RETIRED") && rng.chance(0.5)) {
    c.employerAddress = `${rng.pick(["شارع الجمهورية", "شارع الثورة", "ميدان المحطة", "شارع النيل"])}، أسيوط`;
  }

  // Political background (each "no" leaves its fields empty — matches the DB CHECK constraints).
  const adult = addYears(m.birthDate, 18);
  if (rng.chance(0.3) && adult < m.joinDate) {
    c.hasPreviousParty = true;
    c.prevPartyName = rng.pick(PREVIOUS_PARTIES);
    c.prevPartyPosition = rng.pick(PREVIOUS_POSITIONS);
    if (rng.chance(0.7)) {
      const join = rng.dateBetween(adult, m.joinDate);
      c.prevPartyJoinDate = join;
      if (rng.chance(0.8)) c.prevPartyEndDate = rng.dateBetween(join, earlier(m.joinDate, m.today));
    }
  }
  if (age >= 30 && rng.chance(0.075)) { // ~2/3 of members are 30+, so ≈5% overall
    c.wasParliamentMember = true;
    c.parliamentDistrict = `الدائرة ${rng.int(1, 12).toLocaleString("ar-EG")} — أسيوط`;
    c.parliamentTerm = rng.chance(0.8) ? rng.pick(PARLIAMENT_TERMS) : null;
  }
  if (rng.chance(0.04)) {
    c.hasAwards = true;
    c.awardBody = rng.pick(AWARD_BODIES);
    c.awardDate = rng.chance(0.8) ? rng.dateBetween(adult, m.today) : null;
  }

  const syndicates: FormFields["syndicates"] = [];
  if (rng.chance(0.2)) {
    for (const name of rng.sample(SYNDICATES, rng.chance(0.75) ? 1 : 2)) {
      syndicates.push({ institutionName: name, membershipNumber: rng.chance(0.85) ? rng.digits(rng.int(4, 7)) : null });
    }
  }

  // Membership fee + attachments received on paper.
  if (rng.chance(0.7)) {
    c.feeAmount = rng.pick(FEES);
    c.feePaidDate = m.joinDate;
    c.feeReceiptNumber = `R-${String(m.serial).padStart(6, "0")}`;
    c.attReceiptCopy = rng.chance(0.9);
  }
  c.attIdCopy = rng.chance(0.8);
  c.attCouncilCardCopy = syndicates.length > 0 && rng.chance(0.5);

  return { columns: c, syndicates };
}

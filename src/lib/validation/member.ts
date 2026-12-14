/**
 * Member form validation (SPEC §5). Shared by the form (client) and the actions (server).
 * The server always re-validates; rules that need the database (duplicates, center-move reason,
 * age when only the join date changes, scope) live in src/server/members/service.ts.
 */
import { z } from "zod";
import { cleanLine, cleanLines, cleanName, countWords, toLatinDigits } from "../arabic";
import { PARTY_CODE_HINT, PARTY_CODE_PATTERN } from "../constants";
import { parsePersonalDate, todayInCairo } from "../dates";
import {
  ATTACHMENT_FIELDS,
  CONSENT_METHODS,
  EDUCATION_LEVELS,
  FORM_TYPES,
  MARITAL_STATUSES,
  MILITARY_STATUSES,
  OCCUPATION_FIELDS,
  OCCUPATION_STATUSES,
  type AttachmentField,
  type ConsentMethod,
  type EducationLevel,
  type FormType,
  type MaritalStatus,
  type MilitaryStatus,
  type OccupationStatus,
} from "../member-labels";
import { isOldEnoughAt, MIN_MEMBER_AGE, NATIONAL_ID_ERROR_MESSAGES, parseNationalId, type Gender } from "../national-id";
import { EGYPT_MOBILE_PATTERN, normalizePhone } from "../phone";
import { SECRETARIAT_GOVERNORATE } from "../secretariat";

export type MemberFormMode = "create" | "edit";

/** The fields of the member form, as strings (what FormData gives). */
export const MEMBER_FORM_FIELDS = [
  "fullName",
  "nationalId",
  "partyCode",
  "phone",
  "phone2",
  // Personal origin (محل الإقامة)
  "originGovernorateId",
  "originDistrictId", // a district id, or ORIGIN_DISTRICT_OTHER
  "originDistrictOther",
  "originVillage",
  "address",
  // Party affiliation: empty center = أمانة المحافظة
  "centerId",
  "positionId",
  // Secretariat (الأمانة): the secretariat, its level (SECRETARIAT_GOVERNORATE or a center id) and the role
  "committeeId",
  "committeeLevel",
  "committeeRoleId",
  "occupationStatus",
  "jobTitle",
  "employer",
  "university",
  "faculty",
  "academicYear",
  "graduationYear",
  "qualification",
  "educationLevel",
  "joinDate",
  "notes",
  "consentDate",
  "consentMethod",
  "moveReason",
  // Official membership form (SPEC §5)
  "formType",
  "partyUnitId",
  "email",
  "idIssueDate",
  "idExpiryDate",
  "maritalStatus",
  "militaryStatus",
  "higherDegrees",
  "employerAddress",
  "hasPreviousParty", // "yes" | "no"
  "prevPartyName",
  "prevPartyJoinDate",
  "prevPartyPosition",
  "prevPartyEndDate",
  "wasParliamentMember", // "yes" | "no"
  "parliamentDistrict",
  "parliamentTerm",
  "hasAwards", // "yes" | "no"
  "awardBody",
  "awardDate",
  "feeAmount",
  "feePaidDate",
  "feeReceiptNumber",
  "attReceiptCopy", // checkbox: "on" when ticked
  "attIdCopy",
  "attCouncilCardCopy",
] as const;
export type MemberFormField = (typeof MEMBER_FORM_FIELDS)[number];

/** One row of the syndicates list as typed (FormData: repeated syndicateName / syndicateNumber). */
export interface SyndicateInput {
  institutionName?: string;
  membershipNumber?: string;
}
export type MemberFormInput = Partial<Record<MemberFormField, string>> & {
  confirmDuplicateName?: boolean;
  syndicates?: SyndicateInput[];
};

export const MAX_SYNDICATES = 10;
export const MAX_FEE_AMOUNT = 100_000;

export interface SyndicateData {
  institutionName: string;
  membershipNumber: string | null;
}

export interface FeeData {
  /** Decimal as text with 2 places ("150.00"), or null. */
  amount: string | null;
  paidDate: Date | null;
  receiptNumber: string | null;
}

/** Context the form alone doesn't carry. */
export interface MemberParseOptions {
  /** May this user see / enter the membership fee? When false the fee is not read at all (= keep the stored one). */
  canFee?: boolean;
  /** Edit with an empty national ID field: the stored gender (for the males-only military service rule). */
  currentGender?: Gender | null;
  /** Scoped users (not all centers): the party center is required — they can't add أمانة المحافظة members. */
  requireCenter?: boolean;
  /** CSV import only: consent may be empty (both or neither) — SPEC §12. */
  consentOptional?: boolean;
}

/** Validated, cleaned member data. Fields that don't apply to the occupation status are null. */
export interface MemberData {
  fullName: string;
  /** null on edit when the national ID was left empty (= keep the stored one) */
  nationalId: string | null;
  birthDate: Date | null;
  gender: Gender | null;
  /** null = no party code yet */
  partyCode: string | null;
  phone: string;
  phone2: string | null;
  originGovernorateId: number;
  /** exactly one of originDistrictId / originDistrictOther is set */
  originDistrictId: number | null;
  originDistrictOther: string | null;
  originVillage: string | null;
  /** null = أمانة المحافظة (governorate level) */
  centerId: number | null;
  address: string | null;
  positionId: number;
  /** Secretariat: all three null, or committeeId + committeeRoleId; committeeCenterId null = the governorate level. */
  committeeId: number | null;
  committeeCenterId: number | null;
  committeeRoleId: number | null;
  occupationStatus: OccupationStatus;
  jobTitle: string | null;
  employer: string | null;
  university: string | null;
  faculty: string | null;
  academicYear: number | null;
  graduationYear: number | null;
  qualification: string | null;
  educationLevel: EducationLevel | null;
  joinDate: Date;
  notes: string | null;
  consentDate: Date | null;
  consentMethod: ConsentMethod | null;
  moveReason: string | null;
  confirmDuplicateName: boolean;
  formType: FormType;
  partyUnitId: number | null;
  email: string | null;
  idIssueDate: Date | null;
  idExpiryDate: Date | null;
  maritalStatus: MaritalStatus | null;
  /** Always null for females. */
  militaryStatus: MilitaryStatus | null;
  higherDegrees: string | null;
  employerAddress: string | null;
  hasPreviousParty: boolean;
  prevPartyName: string | null;
  prevPartyJoinDate: Date | null;
  prevPartyPosition: string | null;
  prevPartyEndDate: Date | null;
  wasParliamentMember: boolean;
  parliamentDistrict: string | null;
  parliamentTerm: string | null;
  hasAwards: boolean;
  awardBody: string | null;
  awardDate: Date | null;
  syndicates: SyndicateData[];
  /** undefined = this user may not touch the fee (keep the stored values). */
  fee: FeeData | undefined;
  attachments: Record<AttachmentField, boolean>;
}

export type MemberFieldErrors = Partial<Record<MemberFormField | "form" | "syndicates", string>>;
export type MemberParseResult = { ok: true; data: MemberData } | { ok: false; errors: MemberFieldErrors };

const tidy = (v: string | undefined) => cleanLine(v ?? "");
const optional = (v: string | undefined) => tidy(v) || null;
/** Also checked on the server with the stored birth date, when an edit leaves the national ID empty. */
export const CONSENT_BEFORE_BIRTH = "تاريخ الموافقة لا يمكن أن يكون قبل تاريخ ميلاد العضو";
/** Text boxes where people write several lines. */
const MULTILINE: ReadonlySet<MemberFormField> = new Set(["notes", "higherDegrees"]);
const NAME_CHARS = /^[\p{Script=Arabic}\p{Script=Latin}\p{M} ]+$/u;
const NOT_LETTERS = /[\p{N}\p{P}\p{S}]/u;
const TEXT_LIMITS: Partial<Record<MemberFormField, number>> = {
  address: 200,
  originDistrictOther: 100,
  originVillage: 100,
  jobTitle: 120,
  employer: 120,
  university: 120,
  faculty: 120,
  qualification: 120,
  notes: 500,
  moveReason: 300,
  email: 120,
  higherDegrees: 500,
  employerAddress: 200,
  prevPartyName: 120,
  prevPartyPosition: 120,
  parliamentDistrict: 120,
  parliamentTerm: 60,
  awardBody: 200,
  feeReceiptNumber: 40,
};
/** Value of the origin district select for «أخرى» (then originDistrictOther is required). */
export const ORIGIN_DISTRICT_OTHER = "other";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function positiveInt(v: string | undefined): number | null {
  const s = toLatinDigits(tidy(v));
  if (!/^\d{1,9}$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

/**
 * Validate the member form. Returns Arabic messages per field. `today` is injectable for tests.
 * mode "create": national ID and consent are required. mode "edit": an empty national ID keeps the stored one,
 * and consent may stay empty only if it was empty before (checked on the server).
 */
export function parseMemberForm(
  input: MemberFormInput,
  mode: MemberFormMode,
  today: Date = todayInCairo(),
  opts: MemberParseOptions = {},
): MemberParseResult {
  const e: MemberFieldErrors = {};
  const val = (f: MemberFormField) => input[f];
  /** Optional date field: null when empty; error when invalid (or in the future, unless allowFuture). */
  const date = (f: MemberFormField, label: string, allowFuture = false): Date | null => {
    const raw = tidy(val(f));
    if (!raw) return null;
    const d = parsePersonalDate(raw);
    if (!d) e[f] ??= "تاريخ غير صحيح";
    else if (!allowFuture && d > today) e[f] ??= `${label} لا يمكن أن يكون في المستقبل`;
    return d;
  };
  const yes = (f: MemberFormField) => tidy(val(f)) === "yes";

  // Text length limits
  for (const [f, max] of Object.entries(TEXT_LIMITS) as [MemberFormField, number][]) {
    if ((MULTILINE.has(f) ? cleanLines(val(f) ?? "") : tidy(val(f))).length > max) e[f] = `النص طويل جدًا (${max.toLocaleString("ar-EG")} حرف كحد أقصى)`;
  }

  // Full name: at least 3 words, Arabic or Latin letters only
  const fullName = cleanName(val("fullName") ?? "");
  if (!fullName) e.fullName = "الاسم مطلوب";
  else if (!NAME_CHARS.test(fullName) || NOT_LETTERS.test(fullName)) e.fullName = "الاسم يجب أن يحتوي على حروف عربية أو لاتينية فقط";
  else if (countWords(fullName) < 3) e.fullName = "اكتب الاسم ثلاثيًا على الأقل (يفضل رباعي)";
  else if (fullName.length > 120) e.fullName = "الاسم طويل جدًا";

  // National ID → birth date + gender
  const rawId = tidy(val("nationalId"));
  let nationalId: string | null = null;
  let birthDate: Date | null = null;
  let gender: Gender | null = null;
  if (!rawId) {
    if (mode === "create") e.nationalId = "الرقم القومي مطلوب";
  } else {
    const parsed = parseNationalId(rawId, today);
    if (!parsed.ok) e.nationalId = NATIONAL_ID_ERROR_MESSAGES[parsed.error];
    else ({ value: nationalId, birthDate, gender } = parsed.id);
  }

  const partyCode = toLatinDigits(tidy(val("partyCode"))).replace(/\s/g, "");
  if (partyCode && !PARTY_CODE_PATTERN.test(partyCode)) e.partyCode = PARTY_CODE_HINT;

  const phone = normalizePhone(tidy(val("phone")));
  if (!phone) e.phone = "رقم الموبايل مطلوب";
  else if (!EGYPT_MOBILE_PATTERN.test(phone)) e.phone = "رقم موبايل مصري غير صحيح (١١ رقمًا يبدأ بـ 010 أو 011 أو 012 أو 015)";
  const phone2Raw = tidy(val("phone2"));
  const phone2 = phone2Raw ? normalizePhone(phone2Raw) : null;
  if (phone2 && !EGYPT_MOBILE_PATTERN.test(phone2)) e.phone2 = "رقم موبايل مصري غير صحيح";

  // Personal origin: governorate + (listed district | «أخرى» text)
  const originGovernorateId = positiveInt(val("originGovernorateId"));
  if (!originGovernorateId) e.originGovernorateId = "اختر محافظة الإقامة";
  const districtRaw = tidy(val("originDistrictId"));
  const isOtherDistrict = districtRaw === ORIGIN_DISTRICT_OTHER;
  const originDistrictId = isOtherDistrict ? null : positiveInt(districtRaw);
  if (!isOtherDistrict && !originDistrictId) e.originDistrictId = "اختر المركز / القسم";
  const originDistrictOther = isOtherDistrict ? optional(val("originDistrictOther")) : null;
  if (isOtherDistrict && !originDistrictOther) e.originDistrictOther ??= "اكتب اسم المركز / القسم";

  // Party affiliation: empty center = أمانة المحافظة
  const centerRaw = tidy(val("centerId"));
  const centerId = centerRaw ? positiveInt(centerRaw) : null;
  if (centerRaw && !centerId) e.centerId = "اختر مركزًا صحيحًا";
  else if (!centerId && opts.requireCenter) e.centerId = "اختر المركز الحزبي (أعضاء أمانة المحافظة يسجلهم مسؤولو كل المراكز فقط)";
  const positionId = positiveInt(val("positionId"));
  if (!positionId) e.positionId = "اختر المنصب الحزبي";
  // Secretariat: level and role only with a secretariat (the form hides them; a file may still send them).
  const committeeId = tidy(val("committeeId")) ? positiveInt(val("committeeId")) : null;
  if (tidy(val("committeeId")) && !committeeId) e.committeeId = "اختر أمانة صحيحة";
  const levelRaw = tidy(val("committeeLevel"));
  const roleRaw = tidy(val("committeeRoleId"));
  let committeeCenterId: number | null = null;
  let committeeRoleId: number | null = null;
  if (tidy(val("committeeId"))) {
    if (!levelRaw) e.committeeLevel = "اختر مستوى الأمانة: المحافظة أو أحد المراكز";
    else if (levelRaw !== SECRETARIAT_GOVERNORATE) {
      committeeCenterId = positiveInt(levelRaw);
      if (!committeeCenterId) e.committeeLevel = "اختر مستوى صحيحًا للأمانة";
    }
    committeeRoleId = roleRaw ? positiveInt(roleRaw) : null;
    if (!committeeRoleId) e.committeeRoleId = roleRaw ? "اختر دورًا صحيحًا" : "اختر الدور في الأمانة";
  } else if (levelRaw || roleRaw) {
    e.committeeId = "اختر الأمانة، أو اترك المستوى والدور فارغين";
  }

  // Occupation
  const occ = tidy(val("occupationStatus")) as OccupationStatus;
  const occupationStatus = (OCCUPATION_STATUSES as readonly string[]).includes(occ) ? occ : null;
  if (!occupationStatus) e.occupationStatus = "اختر الحالة المهنية";
  const applies = (f: string) => !!occupationStatus && OCCUPATION_FIELDS[occupationStatus].includes(f);
  const text = (f: MemberFormField) => (applies(f) ? optional(val(f)) : null);

  const jobTitle = text("jobTitle");
  if ((occupationStatus === "EMPLOYED" || occupationStatus === "RETIRED") && !jobTitle) e.jobTitle = "الوظيفة مطلوبة";

  let academicYear: number | null = null;
  if (applies("academicYear")) {
    academicYear = positiveInt(val("academicYear"));
    if (!academicYear || academicYear > 7) e.academicYear = "اختر الفرقة الدراسية (١ إلى ٧)";
  }
  let graduationYear: number | null = null;
  if (applies("graduationYear") && tidy(val("graduationYear"))) {
    graduationYear = positiveInt(val("graduationYear"));
    if (!graduationYear || graduationYear < 1950 || graduationYear > today.getUTCFullYear()) {
      e.graduationYear = `سنة تخرج غير صحيحة (من ١٩٥٠ إلى ${today.getUTCFullYear().toLocaleString("ar-EG", { useGrouping: false })})`;
    }
  }

  const edu = tidy(val("educationLevel"));
  const educationLevel = edu ? ((EDUCATION_LEVELS as readonly string[]).includes(edu) ? (edu as EducationLevel) : null) : null;
  if (edu && !educationLevel) e.educationLevel = "اختر المؤهل من القائمة";

  // Dates
  const joinDate = parsePersonalDate(tidy(val("joinDate")));
  if (!tidy(val("joinDate"))) e.joinDate = "تاريخ الانضمام مطلوب";
  else if (!joinDate) e.joinDate = "تاريخ غير صحيح";
  else if (joinDate > today) e.joinDate = "تاريخ الانضمام لا يمكن أن يكون في المستقبل";
  else if (birthDate && !isOldEnoughAt(birthDate, joinDate)) {
    e.joinDate = `يجب أن يكون عمر العضو ${MIN_MEMBER_AGE.toLocaleString("ar-EG")} سنة على الأقل في تاريخ الانضمام`;
  }

  // Consent: both or neither; required on create
  const consentRaw = tidy(val("consentDate"));
  const consentDate = consentRaw ? parsePersonalDate(consentRaw) : null;
  if (consentRaw && !consentDate) e.consentDate = "تاريخ غير صحيح";
  else if (consentDate && consentDate > today) e.consentDate = "تاريخ الموافقة لا يمكن أن يكون في المستقبل";
  else if (consentDate && birthDate && consentDate < birthDate) e.consentDate = CONSENT_BEFORE_BIRTH;
  const cm = tidy(val("consentMethod"));
  const consentMethod = cm && (CONSENT_METHODS as readonly string[]).includes(cm) ? (cm as ConsentMethod) : null;
  if (cm && !consentMethod) e.consentMethod = "اختر طريقة الموافقة";
  if ((mode === "create" && !opts.consentOptional) || consentRaw || cm) {
    if (!consentRaw && !e.consentDate) e.consentDate = "تاريخ موافقة العضو مطلوب";
    if (!cm && !e.consentMethod) e.consentMethod = "اختر طريقة الموافقة";
  }

  // ---- Official membership form (SPEC §5) ----
  const ft = tidy(val("formType"));
  const formType = (FORM_TYPES as readonly string[]).includes(ft) ? (ft as FormType) : null;
  if (!formType) e.formType = "اختر نوع الاستمارة (أول مرة / تجديد)";

  const partyUnitId = tidy(val("partyUnitId")) ? positiveInt(val("partyUnitId")) : null;
  if (tidy(val("partyUnitId")) && !partyUnitId) e.partyUnitId = "اختر وحدة حزبية صحيحة";
  else if (partyUnitId && !centerRaw) e.partyUnitId = "اختر المركز الحزبي أولًا";

  const emailRaw = tidy(val("email")).toLowerCase();
  const email = emailRaw || null;
  if (email && !e.email && !EMAIL_PATTERN.test(email)) e.email = "بريد إلكتروني غير صحيح";

  const idIssueDate = date("idIssueDate", "تاريخ الصدور");
  const idExpiryDate = date("idExpiryDate", "", true);
  if (idIssueDate && idExpiryDate && idExpiryDate <= idIssueDate) e.idExpiryDate ??= "تاريخ الانتهاء يجب أن يكون بعد تاريخ الصدور";

  const ms = tidy(val("maritalStatus"));
  const maritalStatus = ms ? ((MARITAL_STATUSES as readonly string[]).includes(ms) ? (ms as MaritalStatus) : null) : null;
  if (ms && !maritalStatus) e.maritalStatus = "اختر الحالة الاجتماعية من القائمة";

  // Military service: males only. Gender = from the typed national ID, else (edit) the stored one.
  const effectiveGender = gender ?? opts.currentGender ?? null;
  const mil = tidy(val("militaryStatus"));
  let militaryStatus: MilitaryStatus | null = null;
  if (mil) {
    if (!(MILITARY_STATUSES as readonly string[]).includes(mil)) e.militaryStatus = "اختر موقف الخدمة العسكرية من القائمة";
    else if (effectiveGender === "FEMALE") e.militaryStatus = "الخدمة العسكرية تُسجل للذكور فقط";
    else militaryStatus = mil as MilitaryStatus;
  }

  // Political background: fields count only when the question is answered "yes".
  const hasPreviousParty = yes("hasPreviousParty");
  const prevPartyName = hasPreviousParty ? optional(val("prevPartyName")) : null;
  const prevPartyPosition = hasPreviousParty ? optional(val("prevPartyPosition")) : null;
  const prevPartyJoinDate = hasPreviousParty ? date("prevPartyJoinDate", "تاريخ الانضمام") : null;
  const prevPartyEndDate = hasPreviousParty ? date("prevPartyEndDate", "تاريخ انتهاء العضوية") : null;
  if (hasPreviousParty && !prevPartyName) e.prevPartyName ??= "اكتب اسم الحزب السابق";
  if (prevPartyJoinDate && prevPartyEndDate && prevPartyEndDate < prevPartyJoinDate) {
    e.prevPartyEndDate ??= "تاريخ انتهاء العضوية لا يمكن أن يكون قبل تاريخ الانضمام";
  }

  const wasParliamentMember = yes("wasParliamentMember");
  const parliamentDistrict = wasParliamentMember ? optional(val("parliamentDistrict")) : null;
  const parliamentTerm = wasParliamentMember ? optional(val("parliamentTerm")) : null;
  if (wasParliamentMember && !parliamentDistrict) e.parliamentDistrict ??= "اكتب الدائرة الانتخابية";

  const hasAwards = yes("hasAwards");
  const awardBody = hasAwards ? optional(val("awardBody")) : null;
  const awardDate = hasAwards ? date("awardDate", "تاريخ المنح") : null;
  if (hasAwards && !awardBody) e.awardBody ??= "اكتب جهة المنح";

  // Syndicates: empty rows are dropped; a number without an institution is an error.
  const syndicates: SyndicateData[] = [];
  (input.syndicates ?? []).forEach((row, i) => {
    const institutionName = tidy(row.institutionName);
    const membershipNumber = toLatinDigits(tidy(row.membershipNumber)) || null;
    if (!institutionName && !membershipNumber) return;
    const n = (i + 1).toLocaleString("ar-EG");
    if (!institutionName) e.syndicates ??= `النقابة رقم ${n}: اكتب اسم الجهة`;
    else if (institutionName.length > 120) e.syndicates ??= `النقابة رقم ${n}: الاسم طويل جدًا (١٢٠ حرفًا كحد أقصى)`;
    else if (membershipNumber && membershipNumber.length > 40) e.syndicates ??= `النقابة رقم ${n}: رقم العضوية طويل جدًا`;
    else syndicates.push({ institutionName, membershipNumber });
  });
  if (syndicates.length > MAX_SYNDICATES) e.syndicates ??= `${MAX_SYNDICATES.toLocaleString("ar-EG")} نقابات كحد أقصى`;

  // Membership fee: only read for users allowed to see it (otherwise undefined = keep).
  let fee: FeeData | undefined;
  if (opts.canFee) {
    const amountRaw = toLatinDigits(tidy(val("feeAmount"))).replace(/[,٬]/g, "").replace("٫", ".");
    let amount: string | null = null;
    if (amountRaw) {
      if (!/^\d{1,6}(\.\d{1,2})?$/.test(amountRaw) || Number(amountRaw) > MAX_FEE_AMOUNT) {
        e.feeAmount = `مبلغ غير صحيح (رقم موجب حتى ${MAX_FEE_AMOUNT.toLocaleString("ar-EG")} جنيه، بحد أقصى رقمين عشريين)`;
      } else amount = Number(amountRaw).toFixed(2);
    }
    fee = { amount, paidDate: date("feePaidDate", "تاريخ السداد"), receiptNumber: toLatinDigits(tidy(val("feeReceiptNumber"))) || null };
  }

  const attachments = Object.fromEntries(ATTACHMENT_FIELDS.map((f) => [f, tidy(val(f)) === "on"])) as Record<AttachmentField, boolean>;

  if (Object.keys(e).length) return { ok: false, errors: e };
  return {
    ok: true,
    data: {
      fullName,
      nationalId,
      birthDate,
      gender,
      partyCode: partyCode || null,
      phone,
      phone2,
      originGovernorateId: originGovernorateId!,
      originDistrictId,
      originDistrictOther,
      originVillage: optional(val("originVillage")),
      centerId,
      address: optional(val("address")),
      positionId: positionId!,
      committeeId,
      committeeCenterId,
      committeeRoleId,
      occupationStatus: occupationStatus!,
      jobTitle,
      employer: text("employer"),
      university: text("university"),
      faculty: text("faculty"),
      academicYear,
      graduationYear,
      qualification: text("qualification"),
      educationLevel,
      joinDate: joinDate!,
      notes: cleanLines(val("notes") ?? "") || null,
      consentDate,
      consentMethod,
      moveReason: optional(val("moveReason")),
      confirmDuplicateName: input.confirmDuplicateName === true,
      formType: formType!,
      partyUnitId,
      email,
      idIssueDate,
      idExpiryDate,
      maritalStatus,
      militaryStatus,
      higherDegrees: cleanLines(val("higherDegrees") ?? "") || null,
      employerAddress: text("employerAddress"),
      hasPreviousParty,
      prevPartyName,
      prevPartyJoinDate,
      prevPartyPosition,
      prevPartyEndDate,
      wasParliamentMember,
      parliamentDistrict,
      parliamentTerm,
      hasAwards,
      awardBody,
      awardDate,
      syndicates,
      fee,
      attachments,
    },
  };
}

/** FormData → MemberFormInput (only known fields; files and other keys are ignored). */
export function memberFormToInput(fd: FormData): MemberFormInput {
  const out: MemberFormInput = {};
  for (const f of MEMBER_FORM_FIELDS) {
    const v = fd.get(f);
    if (typeof v === "string") out[f] = v;
  }
  out.confirmDuplicateName = fd.get("confirmDuplicateName") === "on";
  const names = fd.getAll("syndicateName");
  const numbers = fd.getAll("syndicateNumber");
  out.syndicates = names.slice(0, 50).map((n, i) => ({
    institutionName: typeof n === "string" ? n : "",
    membershipNumber: typeof numbers[i] === "string" ? (numbers[i] as string) : "",
  }));
  return out;
}

export const correctionDescriptionSchema = z
  .string()
  .transform((v) => v.trim())
  .pipe(z.string().min(5, "اكتب وصفًا واضحًا للتصحيح المطلوب").max(1000, "الوصف طويل جدًا (١٠٠٠ حرف كحد أقصى)"));

export const handleCorrectionSchema = z.object({
  id: z.string().min(1).max(40),
  status: z.enum(["DONE", "REJECTED"]),
  note: z
    .string()
    .optional()
    .transform((v) => (v ?? "").trim() || null)
    .pipe(z.string().max(500, "الملاحظة طويلة جدًا (٥٠٠ حرف كحد أقصى)").nullable()),
});

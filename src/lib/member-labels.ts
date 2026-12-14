/**
 * Arabic labels for member enums and fields (SPEC §5, §6A, §6B, §8). Pure: client and server.
 */

export const GENDER_LABELS = { MALE: "ذكر", FEMALE: "أنثى" } as const;

/** Activities without a center. */
export const GOVERNORATE_WIDE_LABEL = "على مستوى المحافظة";
/** Shown wherever a member has no party center (governorate-level members). */
export const NO_CENTER_LABEL = "أمانة المحافظة";
/** The party side is fixed to one governorate; the member's own (origin) governorate is chosen from all 27. */
export const PARTY_GOVERNORATE_LABEL = "محافظة الحزب";

/** Personal origin units (OriginDistrict.type), in display order. */
export const ORIGIN_DISTRICT_TYPES = ["MARKAZ", "QISM", "CITY"] as const;
export type OriginDistrictType = (typeof ORIGIN_DISTRICT_TYPES)[number];
export const ORIGIN_DISTRICT_TYPE_LABELS: Readonly<Record<OriginDistrictType, string>> = { MARKAZ: "مركز", QISM: "قسم", CITY: "مدينة" };
/** "مركز أسيوط", "قسم أول أسيوط", "مدينة أسيوط الجديدة". */
export function originDistrictLabel(d: { type: OriginDistrictType; name: string }): string {
  return `${ORIGIN_DISTRICT_TYPE_LABELS[d.type]} ${d.name}`;
}
/** Districts ordered by type (مركز ← قسم ← مدينة), then Arabic name. */
export function sortOriginDistricts<T extends { type: OriginDistrictType; name: string }>(list: T[]): T[] {
  const coll = new Intl.Collator("ar");
  return [...list].sort((a, b) => ORIGIN_DISTRICT_TYPES.indexOf(a.type) - ORIGIN_DISTRICT_TYPES.indexOf(b.type) || coll.compare(a.name, b.name));
}

export const OCCUPATION_STATUSES = ["EMPLOYED", "STUDENT", "GRADUATE", "NOT_WORKING", "RETIRED"] as const;
export type OccupationStatus = (typeof OCCUPATION_STATUSES)[number];
export const OCCUPATION_LABELS: Readonly<Record<OccupationStatus, string>> = {
  EMPLOYED: "يعمل",
  STUDENT: "طالب",
  GRADUATE: "خريج",
  NOT_WORKING: "لا يعمل",
  RETIRED: "على المعاش",
};

export const EDUCATION_LEVELS = ["NONE", "INTERMEDIATE", "ABOVE_INTERMEDIATE", "HIGHER", "POSTGRADUATE"] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];
export const EDUCATION_LABELS: Readonly<Record<EducationLevel, string>> = {
  NONE: "بدون",
  INTERMEDIATE: "متوسط",
  ABOVE_INTERMEDIATE: "فوق متوسط",
  HIGHER: "عالي",
  POSTGRADUATE: "دراسات عليا",
};

export const MEMBERSHIP_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];
export const STATUS_LABELS: Readonly<Record<MembershipStatus, string>> = { ACTIVE: "نشط", INACTIVE: "غير نشط" };

export const CONSENT_METHODS = ["PAPER_FORM", "OTHER"] as const;
export type ConsentMethod = (typeof CONSENT_METHODS)[number];
/** PAPER_FORM = the member signed the إقرار on the official paper form. */
export const CONSENT_METHOD_LABELS: Readonly<Record<ConsentMethod, string>> = {
  PAPER_FORM: "إقرار موقّع على الاستمارة الورقية",
  OTHER: "أخرى",
};

// Official membership form (استمارة عضوية) — SPEC §5.
export const FORM_TYPES = ["FIRST_TIME", "RENEWAL"] as const;
export type FormType = (typeof FORM_TYPES)[number];
export const FORM_TYPE_LABELS: Readonly<Record<FormType, string>> = { FIRST_TIME: "أول مرة", RENEWAL: "تجديد" };

export const MARITAL_STATUSES = ["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"] as const;
export type MaritalStatus = (typeof MARITAL_STATUSES)[number];
export const MARITAL_LABELS: Readonly<Record<MaritalStatus, string>> = {
  SINGLE: "أعزب",
  MARRIED: "متزوج",
  DIVORCED: "مطلق",
  WIDOWED: "أرمل",
};

/** Males only (gender comes from the national ID). */
export const MILITARY_STATUSES = ["IN_SERVICE", "COMPLETED", "EXEMPT", "POSTPONED"] as const;
export type MilitaryStatus = (typeof MILITARY_STATUSES)[number];
export const MILITARY_LABELS: Readonly<Record<MilitaryStatus, string>> = {
  IN_SERVICE: "في الخدمة",
  COMPLETED: "أنهى الخدمة",
  EXEMPT: "معافى",
  POSTPONED: "مؤجل",
};

/** Attachments received on paper (no images are uploaded). */
export const ATTACHMENT_FIELDS = ["attReceiptCopy", "attIdCopy", "attCouncilCardCopy"] as const;
export type AttachmentField = (typeof ATTACHMENT_FIELDS)[number];
export const ATTACHMENT_LABELS: Readonly<Record<AttachmentField, string>> = {
  attReceiptCopy: "صورة إيصال السداد",
  attIdCopy: "صورة بطاقة الرقم القومي / جواز السفر",
  attCouncilCardCopy: "صورة كارنيه المجلس أو النقابة",
};

/** National ID card images (SPEC §5). The field names are used by the form, the change log and the audit. */
export const ID_CARD_SIDES = ["front", "back"] as const;
export type IdCardSide = (typeof ID_CARD_SIDES)[number];
export const isIdCardSide = (v: unknown): v is IdCardSide => v === "front" || v === "back";
export const ID_CARD_FIELDS = { front: "idCardFront", back: "idCardBack" } as const;
export const ID_CARD_SIDE_LABELS: Readonly<Record<IdCardSide, string>> = { front: "وش", back: "ضهر" };

/** The yes/no political-background questions and the fields each one opens. */
export const POLITICAL_FLAGS = {
  hasPreviousParty: ["prevPartyName", "prevPartyJoinDate", "prevPartyPosition", "prevPartyEndDate"],
  wasParliamentMember: ["parliamentDistrict", "parliamentTerm"],
  hasAwards: ["awardBody", "awardDate"],
} as const;
export type PoliticalFlag = keyof typeof POLITICAL_FLAGS;

const YES_NO: Readonly<Record<string, string>> = { true: "نعم", false: "لا" };

export const ACTIVITY_TYPE_LABELS: Readonly<Record<string, string>> = {
  CONFERENCE: "مؤتمر",
  EVENT: "فعالية",
  MEETING: "اجتماع",
  TRAINING: "تدريب / ورشة",
  SEMINAR: "ندوة",
  CAMPAIGN: "حملة / قافلة",
  OTHER: "أخرى",
};

export const PARTICIPATION_LABELS: Readonly<Record<string, string>> = {
  ATTENDEE: "حضور",
  SPEAKER: "متحدث",
  ORGANIZER: "منظم",
};

export const CORRECTION_STATUSES = ["OPEN", "DONE", "REJECTED"] as const;
export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];
export const CORRECTION_STATUS_LABELS: Readonly<Record<CorrectionStatus, string>> = {
  OPEN: "مفتوح",
  DONE: "تم التنفيذ",
  REJECTED: "مرفوض",
};

/** Field names as shown in the change log (§6A). Unknown fields fall back to the code. */
export const MEMBER_FIELD_LABELS: Readonly<Record<string, string>> = {
  fullName: "الاسم",
  nationalId: "الرقم القومي",
  birthDate: "تاريخ الميلاد",
  gender: "النوع",
  partyCode: "كود الحزب",
  phone: "رقم الموبايل",
  phone2: "رقم آخر / واتساب",
  originGovernorateId: "محافظة الإقامة",
  originDistrictId: "المركز / القسم (الإقامة)",
  originDistrictOther: "المركز / القسم (أخرى)",
  originVillage: "القرية (الإقامة)",
  address: "العنوان",
  centerId: "المركز الحزبي",
  positionId: "المنصب الحزبي",
  committeeId: "الأمانة",
  committeeLevel: "مستوى الأمانة",
  committeeRoleId: "الدور في الأمانة",
  occupationStatus: "الحالة المهنية",
  jobTitle: "الوظيفة",
  employer: "جهة العمل",
  university: "الجامعة",
  faculty: "الكلية",
  academicYear: "الفرقة الدراسية",
  graduationYear: "سنة التخرج",
  qualification: "المؤهل",
  educationLevel: "المؤهل الدراسي",
  joinDate: "تاريخ الانضمام",
  status: "حالة العضوية",
  photo: "الصورة الشخصية",
  notes: "ملاحظات",
  consentDate: "تاريخ الإقرار / الموافقة",
  consentMethod: "طريقة الإقرار / الموافقة",
  formType: "نوع الاستمارة",
  partyUnitId: "الوحدة الحزبية",
  email: "البريد الإلكتروني",
  idIssueDate: "تاريخ صدور البطاقة",
  idExpiryDate: "تاريخ انتهاء البطاقة",
  idCardFront: "صورة البطاقة (وش)",
  idCardBack: "صورة البطاقة (ضهر)",
  maritalStatus: "الحالة الاجتماعية",
  militaryStatus: "الخدمة العسكرية",
  higherDegrees: "الدرجات العلمية الأعلى",
  employerAddress: "عنوان جهة العمل",
  hasPreviousParty: "عضوية حزب سابق",
  prevPartyName: "اسم الحزب السابق",
  prevPartyJoinDate: "تاريخ الانضمام للحزب السابق",
  prevPartyPosition: "الموقع التنظيمي في الحزب السابق",
  prevPartyEndDate: "تاريخ انتهاء العضوية السابقة",
  wasParliamentMember: "عضوية البرلمان",
  parliamentDistrict: "الدائرة الانتخابية",
  parliamentTerm: "الفصل التشريعي",
  syndicates: "عضوية النقابات",
  syndicateNumbers: "أرقام العضوية في النقابات",
  hasAwards: "أوسمة أو جوائز",
  awardBody: "جهة منح الوسام / الجائزة",
  awardDate: "تاريخ منح الوسام / الجائزة",
  feeAmount: "قيمة رسوم العضوية",
  feePaidDate: "تاريخ سداد الرسوم",
  feeReceiptNumber: "رقم إيصال السداد",
  attReceiptCopy: "مرفق: صورة إيصال السداد",
  attIdCopy: "مرفق: صورة البطاقة / جواز السفر",
  attCouncilCardCopy: "مرفق: صورة كارنيه المجلس / النقابة",
};

const ENUM_VALUE_LABELS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  occupationStatus: OCCUPATION_LABELS,
  educationLevel: EDUCATION_LABELS,
  status: STATUS_LABELS,
  consentMethod: CONSENT_METHOD_LABELS,
  formType: FORM_TYPE_LABELS,
  maritalStatus: MARITAL_LABELS,
  militaryStatus: MILITARY_LABELS,
  hasPreviousParty: YES_NO,
  wasParliamentMember: YES_NO,
  hasAwards: YES_NO,
};

/** A stored change-log value for display: enum codes → Arabic, everything else as stored. */
export function changeValueLabel(field: string, value: string | null): string {
  if (value === null || value === "") return "—";
  return ENUM_VALUE_LABELS[field]?.[value] ?? value;
}

/** Fields shown per occupation status (SPEC §5). */
export const OCCUPATION_FIELDS: Readonly<Record<OccupationStatus, readonly string[]>> = {
  EMPLOYED: ["jobTitle", "employer", "employerAddress", "graduationYear", "qualification"],
  STUDENT: ["university", "faculty", "academicYear"],
  GRADUATE: ["university", "faculty", "graduationYear", "qualification"],
  NOT_WORKING: [],
  RETIRED: ["jobTitle", "employer", "employerAddress"],
};

/**
 * Fixed lists for the seed. Everything person-related here is SYNTHETIC (SPEC §13):
 * common first/family names combined at random, so no generated person is real.
 */

import { PARTY_POSITIONS } from "../data/party-lists";

/** The real centers and secretariats (one list for the seed and the production setup). */
export { CENTERS, SECRETARIATS } from "../data/party-lists";

/** How common each position is among seeded members (the list and its order: PARTY_POSITIONS). */
const POSITION_WEIGHTS: Record<(typeof PARTY_POSITIONS)[number], number> = {
  "عضو": 80,
  "أمين قرية": 4,
  "أمين مساعد مركز": 2,
  "أمين مركز": 0.5,
  "أمين صندوق": 1,
};

/** Party positions with display order and seed weight. */
export const POSITIONS: readonly (readonly [name: string, weight: number])[] = PARTY_POSITIONS.map((name) => [name, POSITION_WEIGHTS[name]] as const);

/** The position titles that were removed (scripts/seed-secretariats.ts moves their dev members to «عضو»). */
export const REMOVED_POSITIONS = ["عضو أمانة", "أمين شباب", "أمين مرأة", "أمين تنظيم"] as const;

export const MALE_FIRST_NAMES = [
  "أحمد", "محمد", "محمود", "مصطفى", "علي", "حسن", "حسين", "إبراهيم", "يوسف", "عمر",
  "خالد", "طارق", "عادل", "سامي", "ناصر", "جمال", "صلاح", "كريم", "هشام", "وليد",
  "عبدالله", "عبدالرحمن", "عبدالرحيم", "عبدالحميد", "رمضان", "شعبان", "سيد", "فتحي", "مجدي", "أشرف",
  "إسلام", "أسامة", "ياسر", "حمدي", "ممدوح", "رضا", "عماد", "بهاء", "مؤمن", "هاني",
] as const;

export const FEMALE_FIRST_NAMES = [
  "فاطمة", "مريم", "آمنة", "زينب", "نورا", "سارة", "هدى", "منى", "إيمان", "أسماء",
  "دعاء", "رحاب", "سمر", "هبة", "ولاء", "شيماء", "رانيا", "نجلاء", "سعاد", "عفاف",
  "إسراء", "آية", "ياسمين", "رضوى", "نهى", "مروة", "أميرة", "سلمى", "رشا", "هالة",
] as const;

export const FAMILY_NAMES = [
  "عبدالعال", "الصعيدي", "عبدالمجيد", "عثمان", "حسانين", "أبوزيد", "عبدالباقي", "الطحاوي", "عبدالنبي", "شحاتة",
  "عبدالمنعم", "القاضي", "سليمان", "حماد", "الشريف", "عبدالحكيم", "رشوان", "عطية", "خليفة", "بدوي",
  "عبدالوهاب", "النجار", "مرسي", "عبدالجواد", "الأسيوطي", "حنفي", "قناوي", "عبدالسلام", "منصور", "درويش",
] as const;

export const STREETS = ["شارع الجمهورية", "شارع النيل", "شارع المحطة", "شارع الجيش", "شارع المدارس", "شارع الجامع", "شارع السوق"] as const;

export const JOB_TITLES = [
  "مدرس", "محاسب", "مهندس", "طبيب", "ممرض", "موظف إداري", "صيدلي", "محامٍ", "سائق", "فني كهرباء",
  "مزارع", "تاجر", "عامل", "أخصائي اجتماعي", "مبرمج",
] as const;

export const EMPLOYERS = [
  "مديرية التربية والتعليم", "مستشفى أسيوط العام", "الوحدة المحلية", "قطاع خاص", "أعمال حرة", "جامعة أسيوط",
  "مديرية الزراعة", "شركة كهرباء مصر الوسطى", "البريد المصري", "مديرية الصحة",
] as const;

export const UNIVERSITIES: readonly (readonly [university: string, faculties: readonly string[]])[] = [
  ["جامعة أسيوط", ["التجارة", "الحقوق", "الهندسة", "الطب", "الآداب", "التربية", "العلوم", "الزراعة"]],
  ["جامعة الأزهر — فرع أسيوط", ["الشريعة والقانون", "أصول الدين", "التجارة", "الطب"]],
  ["جامعة أسيوط الأهلية", ["الحاسبات والمعلومات", "إدارة الأعمال", "الهندسة"]],
];

export const QUALIFICATIONS = ["بكالوريوس تجارة", "ليسانس حقوق", "بكالوريوس هندسة", "ليسانس آداب", "بكالوريوس تربية", "دبلوم صنايع", "دبلوم تجارة"] as const;

export const ACTIVITY_TEMPLATES: readonly (readonly [type: string, title: string])[] = [
  ["CONFERENCE", "المؤتمر الجماهيري"],
  ["CONFERENCE", "مؤتمر الشباب"],
  ["EVENT", "احتفالية العيد القومي"],
  ["EVENT", "يوم رياضي للشباب"],
  ["MEETING", "اجتماع أمانة المركز"],
  ["MEETING", "اجتماع أمناء القرى"],
  ["TRAINING", "ورشة إعداد الكوادر"],
  ["TRAINING", "دورة التحول الرقمي"],
  ["SEMINAR", "ندوة المشاركة السياسية"],
  ["SEMINAR", "ندوة توعية المرأة"],
  ["CAMPAIGN", "قافلة طبية"],
  ["CAMPAIGN", "حملة تشجير"],
  ["OTHER", "لقاء مفتوح مع الأعضاء"],
];

export const PLACES = ["مقر الحزب", "قاعة المؤتمرات", "مركز الشباب", "الوحدة المحلية", "قاعة الجمعية", "الساحة الرئيسية"] as const;

export const MOVE_REASONS = [
  "تغيير محل الإقامة",
  "انتقال للعمل في مركز آخر",
  "بناءً على طلب العضو",
  "تصحيح بيانات التسجيل",
  "الزواج والانتقال",
] as const;

export const CORRECTION_DESCRIPTIONS = [
  "العضو يطلب تصحيح رقم الموبايل المسجل",
  "خطأ في كتابة الاسم الرابع",
  "العضو انتقل إلى قرية أخرى داخل نفس المركز",
  "تحديث بيانات جهة العمل",
  "تصحيح تاريخ الانضمام للحزب حسب الاستمارة الورقية",
  "إضافة رقم واتساب",
  "تصحيح الحالة المهنية: العضو تخرج",
] as const;

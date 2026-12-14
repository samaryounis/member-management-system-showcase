/**
 * The party's REAL lists, used by the development seed and by the production setup. Names of party units, not personal data.
 * All of them stay editable in the settings pages afterwards.
 */

/** SPEC §11: exactly these 13 centers, in this order (confirmed by the party office). */
export const CENTERS = [
  "أسيوط",
  "ديروط",
  "القوصية",
  "منفلوط",
  "أبنوب",
  "الفتح",
  "أبوتيج",
  "الغنايم",
  "ساحل سليم",
  "البداري",
  "صدفا",
  "قسم أول",
  "قسم ثان",
] as const;

/**
 * الأمانات النوعية: the 45, in the party's order (owner, 2026-12-12). Each exists at the governorate and at every center.
 * centerLevelName: the name at center level when it differs.
 */
export const SECRETARIATS: readonly { name: string; centerLevelName?: string }[] = [
  { name: "أمانة المحافظة", centerLevelName: "أمانة المركز" },
  { name: "أمانة التنظيم" },
  { name: "أمانة الشباب" },
  { name: "أمانة المرأة" },
  { name: "أمانة العضوية" },
  { name: "أمانة الإعلام" },
  { name: "أمانة الشؤون الدينية" },
  { name: "أمانة التواصل السياسي" },
  { name: "أمانة الذكاء الاصطناعي" },
  { name: "أمانة السياحة والآثار" },
  { name: "أمانة القبائل العربية" },
  { name: "أمانة الخطة والموازنة" },
  { name: "أمانة الاستثمار والشؤون الاقتصادية" },
  { name: "أمانة البحث العلمي والابتكار" },
  { name: "أمانة الاتصالات وتكنولوجيا المعلومات" },
  { name: "أمانة العلاقات الخارجية" },
  { name: "أمانة الفلاحين" },
  { name: "أمانة التواصل الجماهيري" },
  { name: "أمانة المواطنة" },
  { name: "أمانة التعليم الفني" },
  { name: "أمانة العلاقات الحكومية" },
  { name: "أمانة الإسكان والتنمية العمرانية" },
  { name: "أمانة التجارة والصناعة" },
  { name: "أمانة الزراعة والري" },
  { name: "أمانة الطاقة والثروة المعدنية" },
  { name: "أمانة الرياضة" },
  { name: "أمانة الثقافة والتراث والفنون" },
  { name: "أمانة الحماية الاجتماعية" },
  { name: "أمانة البيئة والتنمية المستدامة" },
  { name: "أمانة ريادة الأعمال" },
  { name: "أمانة الدفاع والأمن القومي" },
  { name: "أمانة التعليم" },
  { name: "أمانة الصحة والسكان" },
  { name: "أمانة حقوق الإنسان" },
  { name: "أمانة إدارة الأزمات والتدخلات العاجلة" },
  { name: "أمانة النقابة المهنية" },
  { name: "أمانة شؤون المجالس المحلية" },
  { name: "أمانة الشؤون البرلمانية" },
  { name: "أمانة الشؤون الدستورية والتشريعية" },
  { name: "أمانة المشروعات الصغيرة" },
  { name: "أمانة العمال" },
  { name: "أمانة الأشخاص ذوي الإعاقة" },
  { name: "أمانة شؤون المصريين بالخارج" },
  { name: "أمانة الطيران المدني" },
  { name: "أمانة شؤون الأسرة والطفل" },
];

/** The starting roles inside a secretariat. The secretariats migration inserts them into every database. */
export const SECRETARIAT_ROLES = ["أمين أمانة", "أمين مساعد", "عضو هيئة مكتب", "عضو"] as const;

/**
 * المناصب الحزبية, in display order. Titles that repeat a secretariat (أمين شباب، عضو أمانة…) are not positions (owner,
 * 2026-12-12): they are the secretariat and its role. «عضو» must stay: it is the default position.
 */
export const PARTY_POSITIONS = ["عضو", "أمين قرية", "أمين مساعد مركز", "أمين مركز", "أمين صندوق"] as const;

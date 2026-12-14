/** Data completeness items (SPEC §9). Pure: labels for the dashboard, the chips and the /search filter. */
export const MISSING_ITEMS = ["photo", "phone2", "unit", "occupation", "consent"] as const;
export type MissingItem = (typeof MISSING_ITEMS)[number];
export const MISSING_LABELS: Readonly<Record<MissingItem, string>> = {
  photo: "الصورة الشخصية",
  phone2: "رقم الهاتف الثاني",
  unit: "الوحدة الحزبية",
  occupation: "بيانات العمل / الدراسة",
  consent: "الموافقة (الإقرار)",
};
/** /search?missing= — one item, or "any" = at least one of them. */
export const MISSING_FILTERS = ["any", ...MISSING_ITEMS] as const;
export type MissingFilter = (typeof MISSING_FILTERS)[number];

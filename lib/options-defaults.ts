/** خيارات القوائم المنسدلة (آمنة للاستيراد من المتصفح: بلا اتصال بقاعدة البيانات) */
export type OptionKind = "door_type" | "door_size" | "location" | "elevator_type";
export type FieldOptions = Record<OptionKind, string[]>;

export const DEFAULT_OPTIONS: FieldOptions = {
  door_type: ["أوبن سنتر", "تلسكوبيك", "بانوراما", "طعام"],
  door_size: ["80 سم", "100 سم", "120 سم", "150 سم", "200 سم"],
  // موقع المبنى (الحي) ونوع المصعد: بحث + «إضافة» من نموذج العقد (ترحيل 048). المواقع تبدأ فارغة: يضيفها كل مستخدم لمدينته
  location: [],
  elevator_type: ["ركاب", "أوتوماتيك", "نصف أوتوماتيك", "بانوراما", "مطبخ", "بضائع"],
};

/** الحمولة: قائمة ثابتة */
export const CAPACITY_OPTIONS = [
  "630 كجم - 8 أشخاص",
  "750 كجم - 8 أشخاص",
  "1000 كجم - 10 أشخاص",
  "1200 كجم - 12 شخص",
  "1500 كجم - 15 شخص",
];

export const OPTION_KINDS: OptionKind[] = ["door_type", "door_size", "location", "elevator_type"];
export const normalizeOption = (v: string) => v.replace(/\s+/g, " ").trim();
export const OPTION_MAX_LEN = 40;

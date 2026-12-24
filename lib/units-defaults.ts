/** وحدات القياس (آمنة للمتصفح) */
export type Unit = { id: string; name: string };
export const DEFAULT_UNITS = ["عدد", "مقطوعية", "سنة", "عام", "شهر", "م.ط", "م²", "م³", "كجم", "طن", "لتر", "يوم", "ساعة", "زيارة"];
export const UNIT_MAX_LEN = 40;
export const normalizeUnit = (v: string) => v.replace(/\s+/g, " ").trim();

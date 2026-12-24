// خانات ملفات هوية المنشأة (بلا اتصال بالقاعدة: تستعملها واجهة الإدارة والخادم). ترحيلا 061 و062.
export const BRAND_SLOTS = ["logo", "logo_header", "letterhead", "signature", "stamp", "tech_signature", "icon"] as const;
export type BrandSlot = (typeof BRAND_SLOTS)[number];
export const isBrandSlot = (s: string): s is BrandSlot => (BRAND_SLOTS as readonly string[]).includes(s);

const MB = 1024 * 1024;
export type SlotSpec = {
  label: string; hint: string; column: string;
  /** يُعرض بلا دخول: صفحة الدخول وأيقونة التبويب ولوحة التلفاز */
  public: boolean;
  /** توقيع أو ختم يعتمد الوثائق: استبداله أو حذفه يتطلب كلمة مرور المدير */
  sensitive: boolean;
  mimes: ("image/jpeg" | "image/png" | "image/webp")[];
  maxBytes: number; maxSide: number; maxPixels: number; minSide: number;
  shape?: "portrait" | "square";
};
const IMG = ["image/jpeg", "image/png", "image/webp"] as SlotSpec["mimes"];
const base = { mimes: IMG, maxBytes: MB, maxSide: 4000, maxPixels: 16_000_000, minSide: 16 };

export const SLOT: Record<BrandSlot, SlotSpec> = {
  logo: { ...base, label: "الشعار", hint: "شريط التطبيق والستيكر ولوحة التلفاز. PNG شفاف يُفضَّل.", column: "logo_url", public: true, sensitive: false },
  logo_header: { ...base, label: "شعار صفحة الدخول", hint: "يظهر أعلى صفحة تسجيل الدخول.", column: "logo_header_url", public: true, sensitive: false },
  letterhead: { ...base, label: "الورق الرسمي", hint: "صفحة A4 عمودية كاملة (JPEG أو PNG، حتى 3 م.ب).", column: "letterhead_url", public: false, sensitive: false,
    mimes: ["image/jpeg", "image/png"], maxBytes: 3 * MB, maxSide: 5000, maxPixels: 25_000_000, minSide: 500, shape: "portrait" },
  signature: { ...base, label: "توقيع المفوض بالتوقيع", hint: "PNG شفاف. يُطبع في العقود وعروض الأسعار والمرفقات.", column: "signature_url", public: false, sensitive: true },
  stamp: { ...base, label: "الختم", hint: "PNG شفاف. يُطبع مع التوقيع.", column: "stamp_url", public: false, sensitive: true },
  tech_signature: { ...base, label: "توقيع المدير الفني", hint: "PNG شفاف. يُطبع في كل المرفقات الفنية.", column: "tech_signature_url", public: false, sensitive: true },
  icon: { ...base, label: "أيقونة التبويب", hint: "صورة مربعة (512×512 مثلاً). بدونها يظهر رمز محايد.", column: "icon_url", public: true, sensitive: false,
    maxSide: 1024, minSide: 32, shape: "square" },
};

/** مصدر الخانة: مرفوع (التخزين) أو غير مضبوط. لا روابط سواها (ترحيل 063 يمحو غيرها) */
export type SlotSource = "uploaded" | "none";
export const slotSource = (url: string | null | undefined): SlotSource => (url?.startsWith("/api/brand/") ? "uploaded" : "none");
export type SlotStatus = { slot: BrandSlot; url: string | null; source: SlotSource; size: number | null };

import { z } from "zod";

/** مكتبة التركيبات (آمنة للمتصفح): التركيبة ← المراحل ← البنود، كما في فواتير تركيب مصعد كامل */
export const INSTALLATION_TYPES = ["عادي", "اتوماتيك"];
export const INSTALLATION_UNITS = ["حبة", "متر", "كيلو"];

const text = (label: string, max: number) => z.string().trim().min(1, `${label} مطلوب`).max(max, `${label} ${max} حرفاً كحد أقصى`);
const num = (label: string) => z.number({ invalid_type_error: `${label} مطلوب`, required_error: `${label} مطلوب` }).finite(`${label} غير صالح`);
// المنازل العشرية كأعمدة القاعدة (الكمية 3، والأسعار 2): فلا تقريب خفي، والحساب بالهللات يطابق القاعدة تماماً
const places = (n: number) => (v: number) => Number.isInteger(Math.round(v * 10 ** n * 1e6) / 1e6);
const price = (label: string) => num(label).min(0, `${label} لا يكون سالباً`).max(10_000_000, `${label} كبير جداً`)
  .refine(places(2), `${label} بمنزلتين عشريتين كحد أقصى`);

export const installationItemSchema = z.object({
  // nullish: النموذج يرسل الناتج بعد التحقق (الرمز الفارغ صار null) فيُتحقق منه ثانية في الخادم
  itemCode: z.string().trim().max(40, "رمز الصنف 40 حرفاً كحد أقصى").nullish().transform((v) => v || null),
  name: text("اسم الصنف", 300),
  unit: text("الوحدة", 40),
  quantity: num("الكمية").positive("الكمية أكبر من صفر").max(100_000, "الكمية كبيرة جداً").refine(places(3), "الكمية بثلاث منازل عشرية كحد أقصى"),
  unitCost: price("سعر التكلفة"),
  unitPrice: price("سعر البيع"),
});
export const installationStageSchema = z.object({
  name: text("اسم المرحلة", 120),
  items: z.array(installationItemSchema).min(1, "أضف بنداً واحداً على الأقل في كل مرحلة").max(300, "300 بند كحد أقصى في المرحلة"),
});
export const installationSchema = z.object({
  name: text("اسم التركيبة", 120),
  type: text("النوع", 40),
  stops: z.number({ invalid_type_error: "عدد الوقفات مطلوب" }).int("عدد الوقفات رقم صحيح").min(2, "وقفتان على الأقل").max(100, "100 وقفة كحد أقصى"),
  // مورد التركيبة (فاتورتها من مورد واحد): اختياري، والفارغ null
  supplierName: z.string().trim().max(255, "اسم المورد 255 حرفاً كحد أقصى").nullish().transform((v) => v || null),
  stages: z.array(installationStageSchema).min(1, "أضف مرحلة واحدة على الأقل").max(50, "50 مرحلة كحد أقصى"),
});
export type InstallationInput = z.input<typeof installationSchema>;
export type InstallationData = z.output<typeof installationSchema>;

/** التكلفة والربح والمورد null لمن لا يرى التكلفة: تُحذف في الخادم قبل الإرسال (withoutCosts) فلا تصل إلى المتصفح أصلاً */
export type InstallationSummary = { id: string; name: string; type: string; stops: number; supplierName: string | null; stages: number; items: number;
  totalCost: number | null; totalPrice: number; profit: number | null; updatedAt: string };
export type InstallationItem = { itemCode: string | null; name: string; unit: string; quantity: number;
  unitCost: number | null; totalCost: number | null; unitPrice: number; totalPrice: number };
export type Installation = { id: string; name: string; type: string; stops: number; supplierName: string | null; updatedAt: string; stages: { name: string; items: InstallationItem[] }[] };

/**
 * إجمالي البند بالهللات كما تحسبه القاعدة (round(quantity × price, 2)): حساب صحيح بلا كسور عائمة.
 * الكمية بالأجزاء من الألف والسعر بالهللات (BigInt لأن حاصل ضربهما قد يتجاوز دقة Number)، والتقريب نصف لأعلى كـ round في PostgreSQL.
 */
export function lineCents(quantity: number, price: number): number {
  if (!Number.isFinite(quantity) || !Number.isFinite(price) || quantity <= 0 || price <= 0) return 0;
  const milli = BigInt(Math.round(quantity * 1000)), cents = BigInt(Math.round(price * 100));
  return Number((milli * cents + BigInt(500)) / BigInt(1000));
}
/** هللات ← ريالات للعرض */
export const riyals = (cents: number) => cents / 100;

/** الاسم المقترح من الوقفات والنوع: «مصعد 7 وقفات اتوماتيك» */
export const suggestedName = (stops: number, type: string) => `مصعد ${stops} ${stops >= 3 && stops <= 10 ? "وقفات" : "وقفة"}${type.trim() ? ` ${type.trim()}` : ""}`;

import type { Attachments } from "./schemas";
import type { DocumentData } from "./types";

/** أجزاء الوثيقة القابلة للعرض والتصدير */
export type AttachmentPart = "commitment" | "fire" | "tech";
/**
 * internal = النسخة الداخلية لعرض السعر (بالتكلفة والربح) لا تُرسل للعميل.
 * bundle = العقد ثم مرفقاته المفعّلة، وreports = المرفقات المفعّلة وحدها (المشاهد والتقرير) — كلاهما ملف واحد برسم واحد.
 */
export type Part = "contract" | AttachmentPart | "bundle" | "reports" | "internal";
/** الأجزاء المجمّعة (عدة وثائق في ملف واحد) */
export type CombinedPart = "bundle" | "reports";
export const PART_LABEL: Record<Exclude<Part, CombinedPart>, string> = {
  contract: "العقد",
  internal: "النسخة الداخلية (التكلفة والربح)",
  commitment: "مشهد والتزام",
  fire: "شهادة إنزال مصعد",
  tech: "تقرير فني بسلامة المصاعد",
};

/** المرفقات المفعّلة في عقد (العقد نفسه غير محسوب) */
export function enabledAttachments(d: Pick<DocumentData, "docType" | "meta">): AttachmentPart[] {
  if (d.docType !== "contract") return [];
  const a = d.meta.attachments;
  if (!a) return [];
  const out: AttachmentPart[] = [];
  if (a.commitment) out.push("commitment");
  if (a.fireCert) out.push("fire");
  if (a.techReport) out.push("tech");
  return out;
}

export const isPart = (v: string): v is Part => ["contract", "commitment", "fire", "tech", "bundle", "reports", "internal"].includes(v);

/** يحذف التكلفة من البنود: لكل ما يُعرض أو يُصدَّر للعميل (التكلفة داخلية) */
export function stripCosts<T extends { items: { unitCost?: number | null }[] }>(d: T): T {
  return { ...d, items: d.items.map(({ unitCost: _c, ...rest }) => rest) } as T;
}

/**
 * يحذف الحقول الداخلية للعقد (الاسم الداخلي) من البيانات قبل أي عرض بشكل الوثيقة: صفحة الطباعة (مصدر PDF)
 * ومعاينة الوثيقة والمنشئ. الحذف من البيانات نفسها لا من المكوّن، فلا يصل الاسم إلى صفحة الطباعة أصلاً مهما تغيّر القالب.
 */
/** حقول داخلية لا تُطبع: بيانات حارس المبنى، واسم المبنى إلا إن اختير إظهاره في العقد (meta.showBuildingName) */
const INTERNAL_META = ["guardName", "guardPhone"] as const;
export function stripInternal<T extends { internalName?: string; meta?: object }>(d: T): T {
  const show = !!(d.meta as { showBuildingName?: boolean } | undefined)?.showBuildingName && !!d.internalName?.trim();
  const { internalName: _n, ...rest } = d;
  if (show) (rest as { internalName?: string }).internalName = d.internalName!.trim();
  if (!rest.meta) return rest as T;
  const meta: Record<string, unknown> = { ...rest.meta };
  for (const k of INTERNAL_META) delete meta[k];
  return { ...rest, meta } as T;
}

export const DEFAULT_ATTACHMENTS: Attachments = {
  commitment: true, fireCert: true, techReport: true,
  hajjPermit: "", activity: "", buildingName: "", techSkip: [],
};

/** بنود الكشف الثمانية والعشرون في «التقرير الفني بسلامة المصاعد» (نص ملفكم المرفق) */
export const TECH_CHECKS: string[] = [
  "التأكد من نوعيه الماكينة وقوتها وتركيبها بشكل صحيح",
  "التأكد من منسوب الزيت وعدم وجود تهريب",
  "علامات الحبال",
  "الحبال الرئيسيه جيده",
  "واقيه الحبال موجوده ومثبته بشكل جيد",
  "زياده حموله التيار الكهربائى او ثرموستات الموتور الرئيسى",
  "الكشف على الكاوتش اسفل الكابينه",
  "الكشف على جهاز الايماتك عند انقطاع التيار",
  "دائره انقلاب اوجه التيار الكهربى",
  "فيوزات الكنترول",
  "اختبار فرامل الماكينه",
  "ربط لوحه التحكم بلوحه انذار الحريق",
  "اتجاه دوران منظم السرعه بالاتجاه الصحيح",
  "منظم السرعه مثبت بشكل جيد ويعمل ميكانيكيا وكهربيا",
  "أختبار الرفزيون صعودا وهبوطا والتوقف",
  "أختبار سيفتى البراشوط الكهربائيه على فريم الكابينه",
  "الكشف على مروحه الشفط",
  "الكشف على الكابل المرن",
  "الفيش بليت مشدوده وعليها كامل البراغى والصواميل",
  "فحص الابواب الخارجيه كهربياء وميكانيكيا وفيش الأبواب",
  "التأكد من حسابات ثقل الموازنه ونوعيتها ومحبس الثقل",
  "كوسينات او شوز الثقل مثبتا ويوجد بها واقى للشوز",
  "الكشف على مخفف الصدمات",
  "الكشف على زحلقه الكابينه",
  "اختبار ميزان الحموله",
  "اختبار اداء الانتركام والجرس ولمبه الطوارئ عند انقطاع التيار",
  "اختبار مستوى الوقوف",
  "اختبار جميع الطلبات الداخليه والخارجيه",
];

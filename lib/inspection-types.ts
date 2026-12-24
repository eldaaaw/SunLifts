import { z } from "zod";

// ثوابت وأنواع ومخطط تحقق المعاينات: بلا اعتماد على قاعدة البيانات (تُستورد من مكونات المتصفح أيضاً)
export const INSPECTION_STATUSES = ["scheduled", "done", "accepted", "rejected"] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];
export const INSPECTION_LABEL: Record<InspectionStatus, string> = {
  scheduled: "مجدولة", done: "مكتملة", accepted: "مقبولة", rejected: "مرفوضة",
};
export const INSPECTION_STYLE: Record<InspectionStatus, string> = {
  scheduled: "bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] ring-[var(--status-warning-border)]",
  done: "bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] ring-[var(--status-warning-border)]",
  accepted: "bg-[var(--status-success-bg)] text-[var(--status-success-fg)] ring-[var(--status-success-border)]",
  rejected: "bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] ring-[var(--status-danger-border)]",
};
export const isInspectionStatus = (v: unknown): v is InspectionStatus => INSPECTION_STATUSES.includes(v as InspectionStatus);

export const MAX_PHOTOS = 30;
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
export const PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"];

/** قائمة الفحص الميداني: كل بند حالته سليم / ملاحظة / لا ينطبق + ملاحظة نصية */
export const INSPECTION_CHECKS = [
  "حالة المصعد الحالي (جديد / قديم / غير مركّب)",
  "غرفة الماكينة: موجودة وسليمة ومهوّاة",
  "بئر المصعد: المقاسات (العرض × العمق)",
  "عمق الحفرة (Pit)",
  "ارتفاع الدور الأخير (Overhead)",
  "التيار الكهربائي ولوحة التغذية",
  "الأبواب في الأدوار وقفل الأمان",
  "كابينة المصعد والإنارة والمراوح",
  "الإنذار والهاتف الداخلي",
  "الوصول إلى الموقع وموقف مناسب",
  "جاهزية المبنى لتصريح الدفاع المدني",
] as const;
export type CheckItem = { id: string; label: string };
/** القالب الافتراضي: معرّف كل بند هو رقمه القديم "0".."10" فتبقى المعاينات السابقة سليمة */
export const DEFAULT_CHECK_ITEMS: CheckItem[] = INSPECTION_CHECKS.map((label, i) => ({ id: String(i), label }));
export type CheckState = "ok" | "issue" | "na";
export const CHECK_LABEL: Record<CheckState, string> = { ok: "سليم", issue: "ملاحظة", na: "لا ينطبق" };

const str = (n = 300) => z.string().trim().max(n).optional();
export const inspectionDataSchema = z.object({
  hasOwner: z.boolean().optional(),
  ownerName: str(200),
  partyIsCompany: z.boolean().optional(),
  crNumber: str(60),
  elevatorsCount: z.number().int().min(0).max(1000).optional(),
  elevatorType: str(), stops: str(60), doorType: str(), doorSize: str(), capacity: str(),
  startDate: z.string().optional(), endDate: z.string().optional(),
  pricePerElevator: z.number().min(0).optional(),
  hajjPermit: str(), floors: str(60), activity: str(), buildingName: str(),
  checks: z.record(z.string(), z.object({ s: z.enum(["ok", "issue", "na"]), note: str(500), label: str(200) })).optional(),
  rejectReason: str(500),
  notes: str(5000),
});
export type InspectionData = z.infer<typeof inspectionDataSchema>;

const LOCAL_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const httpUrl = (v: string) => /^https?:\/\//i.test(v);

/** المرحلة الأولى (الجدولة): العميل والجوال والموقع والموعد (مطلوبة) والمندوب (اختياري). التفاصيل الفنية تُعبّأ في الموقع */
export const inspectionScheduleSchema = z.object({
  clientId: z.string().uuid().optional().or(z.literal("")),
  clientName: z.string().trim().min(1, "اسم العميل مطلوب").max(200),
  phone: z.string().trim().max(60).refine((v) => v.replace(/[^\d٠-٩]/g, "").length >= 7, "رقم الجوال غير صالح"),
  mapUrl: z.string().trim().max(1000).refine(httpUrl, "رابط الموقع يجب أن يبدأ بـ http أو https"),
  scheduledAt: z.string().regex(LOCAL_AT, "اختر موعد المعاينة"),
  agentId: z.string().uuid().optional().or(z.literal("")),
});
export type InspectionSchedule = z.infer<typeof inspectionScheduleSchema>;

/**
 * المرحلة الثانية (التنفيذ في الموقع): بيانات فنية فقط، بلا حقول العميل أو التسعير أو المندوب.
 * mapUrl يُرسل فقط بعد «تحديث الموقع» من الجهاز (لا يُكتب يدوياً).
 * الحفظ مسموح بقائمة ناقصة، وتصبح المعاينة مكتملة حين تكتمل (isExecutionComplete).
 */
export const inspectionExecutionSchema = z.object({
  mapUrl: z.string().trim().max(1000).refine(httpUrl, "رابط الموقع يجب أن يبدأ بـ http أو https").optional(),
  buildingName: str(), floors: str(60),
  elevatorsCount: z.number().int().min(1).max(1000).optional(),
  stops: str(60), capacity: str(), doorType: str(), doorSize: str(),
  checks: z.record(z.string(), z.object({ s: z.enum(["ok", "issue", "na"]), note: str(500), label: str(200) })),
  notes: str(5000),
});
export type InspectionExecution = z.infer<typeof inspectionExecutionSchema>;

/** المكتملة: كل بنود القالب مقيّمة، وكل «ملاحظة» لها نص */
export const isExecutionComplete = (items: CheckItem[], checks: InspectionExecution["checks"]) =>
  items.every((it) => checks[it.id] && (checks[it.id].s !== "issue" || !!checks[it.id].note?.trim()));

export type InspectionFull = {
  id: string; serial: string; status: InspectionStatus; clientId: string;
  client: { name: string; phone: string; address: string; vatNumber: string; contactPerson: string; email: string };
  projectLocation: string; mapUrl: string; scheduledAt: string; inspector: string;
  agentId: string; agentName: string; commissionPercent: number | null;
  data: InspectionData;
  contract: { rootId: string; docId: string; serial: string | null; status: string } | null;
  quote: { rootId: string; docId: string; serial: string | null; status: string } | null;
  photos: { id: string; caption: string }[]; createdAt: string; updatedAt: string;
};

export type InspectionRow = {
  id: string; serial: string; status: InspectionStatus; clientName: string; projectLocation: string;
  scheduledAt: string; inspector: string; agentName: string; elevatorsCount: number | null; expectedTotal: number;
  contractRootId: string | null; photoCount: number; rejectReason: string;
};

export type InspectionPrefill = {
  id: string; serial: string;
  client: { id?: string; name: string; vatNumber: string; address: string; contactPerson: string; phone: string; email: string };
  projectLocation: string;
  data: InspectionData;
  agentId: string; percent: number | null;
};

export const templateSchema = z.object({
  items: z.array(z.object({ id: z.string().regex(/^\d{1,6}$/).optional(), label: z.string().trim().min(1, "نص البند مطلوب").max(200) })).min(1, "أضف بنداً واحداً على الأقل").max(40, "الحد الأقصى 40 بنداً"),
});

export const PHOTO_CAPTION_HINTS = ["غرفة الماكينة", "بئر المصعد", "الحفرة", "الباب", "واجهة المبنى", "لوحة الكهرباء", "الكابينة", "المدخل"];

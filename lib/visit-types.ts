import { z } from "zod";

export const VISIT_LABEL = {
  scheduled: "مجدولة",
  completed_clear: "مكتملة — دون ملاحظات",
  completed_notes: "مكتملة — توجد ملاحظات",
  not_completed: "غير مكتملة",
} as const;
export type VisitStatus = keyof typeof VISIT_LABEL;
export const HISTORY_LABEL: Record<string, string> = {
  generated: "إنشاء الزيارة الشهرية",
  rescheduled: "تغيير الموعد",
  checklist_saved: "حفظ قائمة الفحص",
  quote_linked: "تحديث ارتباط عرض السعر",
  ...VISIT_LABEL,
};
export const DEFAULT_VISIT_CHECKS = [
  "فحص الأبواب وأقفال الأمان",
  "فحص حركة المصعد والتوقف في الأدوار",
  "فحص الكابينة والإنارة والتهوية",
  "فحص الإنذار والاتصال والطوارئ",
  "فحص الماكينة والفرامل والتزييت",
  "فحص البئر والحفرة والنظافة",
];
export const checkSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().trim().min(1).max(200),
  state: z.enum(["pending", "ok", "issue", "na"]),
  note: z.string().trim().max(500),
});
/** بند مصعد في قائمة الفحص: elevatorId = المصعد نفسه (ترحيل 059)، number = موضعه في الزيارة. القديمة بلا elevatorId تبقى بالموضع */
export const elevatorSchema = z.object({
  number: z.number().int().min(1).max(1000),
  elevatorId: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(100),
  checks: z.array(checkSchema).min(1).max(60),
});
export type ElevatorChecklist = z.infer<typeof elevatorSchema>;
export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(v + "T12:00:00Z");
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "التاريخ غير صالح");
export function skipFriday(date: string) {
  const d = new Date(date + "T12:00:00Z");
  if (d.getUTCDay() === 5) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
export const visitUpdateSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reschedule"),
    version: z.number().int().positive(),
    date: dateSchema,
  }),
  z.object({
    action: z.literal("save"),
    version: z.number().int().positive(),
    checklist: z.array(elevatorSchema).min(1).max(1000),
    saveTemplate: z.boolean().default(false),
    notes: z.string().trim().max(5000).default(""),
  }),
  z.object({
    action: z.literal("finish"),
    version: z.number().int().positive(),
    status: z.enum(["completed_clear", "completed_notes", "not_completed"]),
    checklist: z.array(elevatorSchema).max(1000),
    notes: z.string().trim().max(5000).default(""),
    reason: z.string().trim().max(1000).default(""),
  }),
]);
export type VisitUpdate = z.infer<typeof visitUpdateSchema>;
export type Visit = {
  id: string;
  rootId: string;
  contractId: string;
  serial: string | null;
  /** الاسم الداخلي للعقد، وإلا لعرض السعر المرتبط. يُفضَّل عنواناً في التقويم. */
  internalName: string | null;
  clientName: string;
  serviceMonth: string;
  originalDate: string;
  date: string;
  status: VisitStatus;
  siteName: string;
  floors: string;
  elevatorsCount: number;
  /** مصاعد الزيارة لحظة توليدها بترتيبها (فارغة للزيارات القديمة غير المحوَّلة) */
  elevatorIds: string[];
  checklist: ElevatorChecklist[];
  notes: string;
  reason: string;
  completedAt: string | null;
  version: number;
  quoteRootId: string | null;
  quoteId: string | null;
  quoteSerial: string | null;
  quoteState: string | null;
  quoteDocumentStatus: string | null;
  executedAt: string | null;
  contractActive: boolean;
  startDate: string;
  endDate: string;
};
export type VisitHistory = {
  id: string;
  action: string;
  actor: string;
  at: string;
  beforeDate: string | null;
  afterDate: string;
  reason: string;
  notes: string;
};
/** elevatorSerials[n-1] = الرقم التسلسلي لمصعد العقد رقم n في قائمة الفحص (من سجلات المصاعد المرتبطة؛ ناقصة إن قلّت عن عدد الزيارة) */
/** mapUrl: رابط موقع العقد (المحفوظ له، وإلا رابط المعاينة التي تحوّلت إليه)، أو "" */
/** بطاقة الفني: بيانات المبنى وجهات الاتصال من أحدث مراجعة للعقد (داخلية، لا تُطبع) */
export type VisitContacts = {
  hotelName: string;      // اسم الفندق / الاسم الداخلي، وإلا اسم العميل
  companyName: string;    // اسم العميل (الطرف الثاني) إن اختلف عن اسم الفندق
  location: string;       // موقع المبنى (الحي)
  elevatorType: string;
  ownerName: string;      // المالك إن أُضيف، وإلا الشخص المسؤول أو العميل
  ownerPhone: string;     // جوال الطرف الثاني
  guardName: string;
  guardPhone: string;
};
/** مصعد في الزيارة: needsDetails = بديل أُنشئ تلقائياً تنقصه بياناته (يُعرض للفني طلب إكمالها، دون أن يمنع الإنهاء) */
export type VisitElevator = { id: string; serial: string; name: string; type: string; floors: number | null; plateSerial: string; needsDetails: boolean };
export type VisitDetail = { visit: Visit; history: VisitHistory[]; elevatorSerials: string[]; elevators: VisitElevator[]; mapUrl: string; contacts: VisitContacts };
export type VisitFilter = "today" | "completed" | "remaining" | "overdue";
export type VisitStats = Record<VisitFilter, number>;
export function quoteColor(
  v: Pick<
    Visit,
    | "quoteRootId"
    | "status"
    | "quoteState"
    | "quoteDocumentStatus"
    | "executedAt"
  >,
): "yellow" | "blue" | "green" | "neutral" {
  if (!v.quoteRootId)
    return v.status === "completed_notes" ? "yellow" : "neutral";
  if (v.quoteDocumentStatus !== "confirmed") return "yellow";
  if (v.quoteState === "executed" || (v.quoteState === "approved" && v.executedAt)) return "green";
  return v.quoteState === "sent" || v.quoteState === "approved"
    ? "blue"
    : "yellow";
}

/** نتيجة بحث الزيارات لعقد/موقع: المتأخرة وأقرب القادمة، وآخر زيارة منجزة، ورابط الخرائط */
export type VisitSearchGroup = { rootId: string; title: string; subtitle: string; serial: string | null; mapUrl: string; visits: Visit[]; lastDone: Visit | null };

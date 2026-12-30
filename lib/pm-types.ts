import { z } from "zod";
import { DEFAULT_VISIT_CHECKS, dateSchema } from "./visit-types";

// أنواع جداول الصيانة الوقائية وزياراتها (بلا اعتماد على الخادم: للواجهة والخادم). المنطق في lib/pm.ts
export const PM_FREQUENCIES = ["monthly", "quarterly", "semi_annual", "annual"] as const;
export type PmFrequency = (typeof PM_FREQUENCIES)[number];
export const FREQUENCY_LABEL: Record<PmFrequency, string> = { monthly: "شهري", quarterly: "ربع سنوي", semi_annual: "نصف سنوي", annual: "سنوي" };

export const PM_TARGETS = ["contract", "building", "elevator"] as const;
export type PmTargetKind = (typeof PM_TARGETS)[number];
export const TARGET_LABEL: Record<PmTargetKind, string> = { contract: "عقد", building: "مبنى", elevator: "مصعد" };

export type PmStatus = "scheduled" | "in_progress" | "completed";
export const PM_STATUS_LABEL: Record<PmStatus, string> = { scheduled: "مجدولة", in_progress: "جارية", completed: "مكتملة" };
export type PmResult = "pending" | "pass" | "fail";
export const RESULT_LABEL: Record<PmResult, string> = { pending: "لم يُفحص", pass: "سليم", fail: "خلل" };

export const DEFAULT_PM_CHECKS = DEFAULT_VISIT_CHECKS;
export const MAX_ITEM_PHOTOS = 6;
export const MAX_PM_PHOTO_BYTES = 3 * 1024 * 1024;
export const MAX_SIGNATURE_BYTES = 512 * 1024;

const checklist = z.array(z.string().trim().min(1).max(200)).min(1, "أضف بند فحص واحداً على الأقل").max(60, "60 بنداً كحد أقصى")
  .refine((l) => new Set(l).size === l.length, "في قائمة الفحص بند مكرر");
const fields = {
  title: z.string().trim().min(1, "اسم الجدول مطلوب").max(200),
  frequency: z.enum(PM_FREQUENCIES),
  startDate: dateSchema,
  endDate: dateSchema.nullable().default(null),
  assignedTo: z.string().uuid().nullable().default(null),
  checklist,
  notes: z.string().trim().max(2000).default(""),
};
const ordered = (d: { startDate: string; endDate: string | null }) => !d.endDate || d.endDate >= d.startDate;
const orderedMsg = { message: "نهاية الجدول قبل بدايته", path: ["endDate"] };
export const pmScheduleSchema = z.object({ target: z.enum(PM_TARGETS), targetId: z.string().uuid("اختر العقد أو المبنى أو المصعد"), ...fields }).refine(ordered, orderedMsg);
/** الهدف ثابت بعد الإنشاء (سجل زياراته يخصه)؛ لهدف آخر يُنشأ جدول آخر */
export const pmScheduleUpdateSchema = z.object({ ...fields, active: z.boolean() }).refine(ordered, orderedMsg);
export type PmScheduleInput = z.input<typeof pmScheduleSchema>;
export type PmScheduleUpdate = z.input<typeof pmScheduleUpdateSchema>;

const version = z.number().int().positive();
export const pmResultsSchema = z.object({
  version,
  items: z.array(z.object({ id: z.string().uuid(), result: z.enum(["pending", "pass", "fail"]), note: z.string().trim().max(500).default("") })).min(1).max(60_000),
  notes: z.string().trim().max(5000).default(""),
});
export type PmResults = z.input<typeof pmResultsSchema>;
/** توقيع العميل مع الإنهاء نفسه: اسمه وتوقيعه، أو سبب تعذّر التوقيع */
export const pmCompleteSchema = pmResultsSchema.extend({
  signoffName: z.string().trim().max(120).default(""),
  absentReason: z.string().trim().max(500).default(""),
});
export const pmVisitActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), version }),
  z.object({ action: z.literal("reschedule"), version, date: dateSchema }),
  z.object({ action: z.literal("assign"), version, assignedTo: z.string().uuid().nullable() }),
  pmResultsSchema.extend({ action: z.literal("save") }),
]);

export type PmSchedule = {
  id: string; title: string; frequency: PmFrequency; startDate: string; endDate: string | null; active: boolean;
  /** فعّال وعقده (إن كان لعقد) يقبل زيارات الآن */
  live: boolean;
  target: PmTargetKind; targetLabel: string; clientName: string;
  assignedTo: string | null; assignedName: string; checklist: string[]; notes: string;
  /** أقرب موعد مفتوح، وعدد المتأخرة، وتاريخ آخر زيارة مكتملة */
  nextDate: string | null; overdue: number; lastDone: string | null;
};
export type PmVisitRow = {
  id: string; title: string; siteName: string; internalName: string; clientName: string; frequency: PmFrequency;
  dueDate: string; date: string; status: PmStatus; assignedTo: string | null; assignedName: string; failed: number; completedAt: string | null;
};
export type PmPhoto = { id: string };
export type PmItem = { id: string; elevatorLabel: string; label: string; result: PmResult; note: string; photos: PmPhoto[] };
export type PmVisitDetail = PmVisitRow & {
  scheduleId: string; version: number; notes: string; address: string; clientPhone: string; mapUrl: string; scheduleNotes: string;
  /** يقبل البدء: جدوله فعّال وعقده كذلك */
  live: boolean;
  technicianName: string; startedAt: string | null; signoffName: string; absentReason: string; signatureId: string | null;
  items: PmItem[];
  /** قبل البدء: ما سيُفحص (البنود تُنسخ عند البدء) */
  preview: { elevators: string[]; checks: string[] };
  quote: { docId: string; serial: string | null } | null;
};
export type PmStats = { overdue: number; today: number; week: number; inProgress: number; doneMonth: number };
export const PM_VIEWS = ["open", "overdue", "today", "week", "in_progress", "done"] as const;
export type PmView = (typeof PM_VIEWS)[number];
export const isPmView = (v: unknown): v is PmView => (PM_VIEWS as readonly unknown[]).includes(v);

/** ما يمنع إنهاء الزيارة، أو null. القاعدة نفسها في الواجهة والخادم: كل بند مفحوص، وكل خلل بملاحظة وصورة */
export function completionProblem(items: Pick<PmItem, "result" | "note" | "label" | "photos">[]): string | null {
  const pending = items.filter((i) => i.result === "pending").length;
  if (!items.length || pending) return `أكمل فحص جميع البنود أولاً (المتبقي ${pending})`;
  const noNote = items.find((i) => i.result === "fail" && !i.note.trim());
  if (noNote) return `اكتب ملاحظة للبند الذي به خلل: ${noNote.label}`;
  const noPhoto = items.find((i) => i.result === "fail" && !i.photos.length);
  if (noPhoto) return `أضف صورة للبند الذي به خلل: ${noPhoto.label}`;
  return null;
}
/** البنود مجمّعة بمصاعدها بترتيبها */
export function groupItems<T extends { elevatorLabel: string }>(items: T[]): { label: string; items: T[] }[] {
  const m = new Map<string, T[]>();
  for (const i of items) (m.get(i.elevatorLabel) ?? m.set(i.elevatorLabel, []).get(i.elevatorLabel)!).push(i);
  return [...m].map(([label, list]) => ({ label, items: list }));
}
/** أجزاء اسم ملف التقرير (بلا الاسم الداخلي للعقد) */
export const pmReportName = (v: Pick<PmVisitRow, "clientName" | "siteName" | "date">) => ["تقرير صيانة وقائية", v.clientName, v.siteName, v.date];

import { z } from "zod";

/** متابعة التنفيذ (آمنة للمتصفح): حالات بند التنفيذ بترتيب سيره، وتسمياتها وألوانها ونسبتها المقترحة */
export const EXECUTION_STATUSES = ["pending", "ordered", "supplied", "installed", "tested", "operational", "failed"] as const;
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];

export const EXECUTION_LABEL: Record<ExecutionStatus, string> = {
  pending: "انتظار", ordered: "تم الطلب", supplied: "تم التوريد", installed: "تم التركيب",
  tested: "تم الاختبار", operational: "تم التشغيل", failed: "فشل",
};
/** نقطة اللون ونص الشارة: هادئة، والأخضر الداكن للتشغيل والأحمر للفشل فقط */
export const EXECUTION_TONE: Record<ExecutionStatus, { dot: string; text: string; bg: string }> = {
  pending: { dot: "#94a3b8", text: "#475569", bg: "#f1f5f9" },
  ordered: { dot: "#0284c7", text: "#075985", bg: "#f0f9ff" },
  supplied: { dot: "#7c3aed", text: "#5b21b6", bg: "#f5f3ff" },
  installed: { dot: "#d97706", text: "#92400e", bg: "#fffbeb" },
  tested: { dot: "#588157", text: "#3a5a40", bg: "#eef2e6" },
  operational: { dot: "#344e41", text: "#344e41", bg: "#dad7cd" },
  failed: { dot: "#dc2626", text: "#b91c1c", bg: "#fef2f2" },
};
/**
 * النسبة المقترحة لكل حالة: تغيير الحالة يرفع النسبة إليها إن كانت أقل (ولا ينزلها)، و«تم التشغيل» = 100.
 * «فشل» لا يغيّر النسبة (ما أُنجز قبل الفشل يبقى ظاهراً).
 */
export const EXECUTION_SUGGESTED: Record<ExecutionStatus, number | null> = {
  pending: null, ordered: 15, supplied: 40, installed: 70, tested: 90, operational: 100, failed: null,
};
export function completionFor(status: ExecutionStatus, current: number): number {
  if (status === "operational") return 100;
  const s = EXECUTION_SUGGESTED[status];
  return s === null ? current : Math.max(current, s);
}

export type ExecutionTask = {
  id: string; position: number; section: string | null; description: string; unit: string; quantity: number;
  status: ExecutionStatus; completion: number; notes: string; orphaned: boolean; updatedAt: string; updatedBy: string | null;
};
export type ExecutionVisit = { id: string; date: string; note: string; status: "scheduled" | "done" };
export type Execution = {
  rootId: string; docId: string; serial: string | null; title: string; clientName: string; projectLocation: string;
  quoteStatus: "approved" | "executed"; startedAt: string; revised: boolean;
  tasks: ExecutionTask[]; visits: ExecutionVisit[];
};
/** زيارة تركيب في تقويم الزيارات */
export type InstallVisit = { id: string; quoteRootId: string; date: string; note: string; status: "scheduled" | "done"; clientName: string; internalName: string | null; serial: string | null; title: string };

/** متوسط الإنجاز للبنود القائمة (بلا البنود التي لم تعد في العرض) */
export const overallCompletion = (tasks: Pick<ExecutionTask, "completion" | "orphaned">[]) => {
  const live = tasks.filter((t) => !t.orphaned);
  return live.length ? Math.round(live.reduce((s, t) => s + t.completion, 0) / live.length) : 0;
};

export const taskUpdateSchema = z.object({
  status: z.enum(EXECUTION_STATUSES).optional(),
  completion: z.number({ invalid_type_error: "النسبة رقم" }).int("النسبة رقم صحيح").min(0, "النسبة بين 0 و100").max(100, "النسبة بين 0 و100").optional(),
  notes: z.string().max(2000, "الملاحظات 2000 حرف كحد أقصى").optional(),
}).refine((v) => v.status !== undefined || v.completion !== undefined || v.notes !== undefined, "لا تغيير");

export const visitInputSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "التاريخ غير صالح").refine((d) => !Number.isNaN(Date.parse(d)), "التاريخ غير صالح"),
  note: z.string().trim().max(500, "الملاحظة 500 حرف كحد أقصى").default(""),
});

import { z } from "zod";

// أعمار الذمم (بلا اعتماد على الخادم). المصدر: receivable_aging (ترحيل 010)
export const AGING_BUCKETS = ["current", "1-30", "31-60", "61-90", "90+"] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];
/** بالكلمات لا بالشرطة: «31-60» و«90+» تنعكس داخل النص العربي في بعض البرامج */
export const BUCKET_LABEL: Record<AgingBucket, string> = { current: "الحالي", "1-30": "من 1 إلى 30 يوماً", "31-60": "من 31 إلى 60 يوماً", "61-90": "من 61 إلى 90 يوماً", "90+": "أكثر من 90 يوماً" };
export const isBucket = (v: unknown): v is AgingBucket => AGING_BUCKETS.includes(v as AgingBucket);
export type Followup = { id: string; note: string; nextOn: string | null; by: string; at: string };
export type AgingRow = {
  kind: "contract" | "quote"; rootId: string; docId: string; serial: string; clientId: string; clientName: string; clientPhone: string; vatRate: number;
  buckets: Record<AgingBucket, number>; /** ضمن «الحالي»: لم تصدر به مطالبة */ unclaimed: number;
  total: number; net: number; vat: number; oldestDue: string | null; daysOverdue: number; lastFollowup: Followup | null;
};
export type AgingTotals = { buckets: Record<AgingBucket, number>; counts: Record<AgingBucket, number>; unclaimed: number; total: number; net: number; vat: number; count: number };
export const followupSchema = z.object({
  note: z.string().trim().min(1, "اكتب الملاحظة").max(1000),
  nextOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاريخ غير صالح").refine((d) => { const x = new Date(`${d}T00:00:00Z`); return !Number.isNaN(x.getTime()) && x.toISOString().startsWith(d); }, "تاريخ غير صالح").nullable().default(null),
});
export type FollowupInput = z.infer<typeof followupSchema>;

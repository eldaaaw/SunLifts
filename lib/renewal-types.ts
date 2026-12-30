import { z } from "zod";

// أنواع قائمة التجديد (بلا اعتماد على الخادم: للواجهة والخادم). المنطق في lib/renewals.ts
export const RENEWAL_STAGES = ["overdue", "30", "60", "90"] as const;
export type RenewalStage = (typeof RENEWAL_STAGES)[number];
export const STAGE_LABEL: Record<RenewalStage, string> = { overdue: "منتهية", "30": "حتى 30 يوماً", "60": "من 31 إلى 60 يوماً", "90": "من 61 إلى 90 يوماً" };
/** مرحلة العقد من الأيام الباقية على نهايته، أو null إن لم يحن تذكيره */
export function stageOf(daysLeft: number): RenewalStage | null {
  return daysLeft < 0 ? "overdue" : daysLeft <= 30 ? "30" : daysLeft <= 60 ? "60" : daysLeft <= 90 ? "90" : null;
}
export type RenewalRow = {
  rootId: string; docId: string; serial: string; clientName: string; clientPhone: string; location: string; internalName: string;
  valueNet: number; endDate: string; daysLeft: number; stage: RenewalStage;
  draftId: string | null; declined: boolean; lastNote: string; lastNoteAt: string | null;
};
export type RenewalOptions = {
  /** مسودة التجديد أو عقده القائم (يُفتح بدل إنشاء آخر) */
  existingId: string | null;
  /** جداول الصيانة الوقائية على العقد نفسه. overlaps: شهري والعقد له زيارات شهرية تلقائية في /visits */
  schedules: { id: string; title: string; frequency: string; assignedName: string; overlaps: boolean }[];
  /** جداول شهرية على مباني العقد أو مصاعده: تستمر بعد التجديد وتتداخل مع زياراته الشهرية */
  siteOverlaps: { id: string; title: string }[];
  /** نسخ الجداول يحتاج visits.manage */
  canCopySchedules: boolean;
};
export const renewSchema = z.object({ pmScheduleIds: z.array(z.string().uuid()).max(100).default([]) });
export const renewalActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("note"), note: z.string().trim().min(1, "اكتب الملاحظة").max(1000) }),
  z.object({ action: z.literal("decline"), note: z.string().trim().min(1, "اكتب سبب عدم التجديد").max(1000) }),
  z.object({ action: z.literal("reopen") }),
]);
export type RenewalAction = z.infer<typeof renewalActionSchema>;

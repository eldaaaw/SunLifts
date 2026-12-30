import { z } from "zod";
import { TICKET_PRIORITIES, type Ticket, type TicketPriority } from "./tickets";

// توزيع البلاغات ومُهلها وتصعيدها، وقطع الغيار (بلا اعتماد على الخادم). المنطق: lib/dispatch.ts وlib/parts.ts
/** المهلة بالدقائق من تسجيل البلاغ (أو إعادة فتحه) لكل مرحلة، بحسب الأهمية */
export const SLA_MINUTES: Record<TicketPriority, Record<Milestone, number>> = {
  critical: { acknowledge: 10, arrive: 60, resolve: 240 },
  high: { acknowledge: 30, arrive: 240, resolve: 1440 },
  normal: { acknowledge: 240, arrive: 1440, resolve: 4320 },
};
export type Milestone = "acknowledge" | "arrive" | "resolve";
export const MILESTONE_LABEL: Record<Milestone, string> = { acknowledge: "الاستلام", arrive: "الوصول", resolve: "الحل" };
export type EscalationLevel = 1 | 2 | 3;
export const LEVEL_LABEL: Record<EscalationLevel, string> = { 1: "المستوى الأول", 2: "المستوى الثاني", 3: "الإدارة" };
export const REASON_LABEL: Record<Milestone | "manual", string> = { acknowledge: "تأخر الاستلام", arrive: "تأخر الوصول", resolve: "تأخر الحل", manual: "تصعيد يدوي" };

type SlaTicket = Pick<Ticket, "status" | "priority" | "acknowledgedAt" | "slaStartedAt">;
/** المرحلة المنتظرة الآن. «بانتظار عرض سعر» انتظار للعميل، فلا مهلة عليه */
export function pendingMilestone(t: Pick<SlaTicket, "status" | "acknowledgedAt">): Milestone | null {
  if (t.status === "resolved" || t.status === "awaiting_quote") return null;
  if (t.status !== "open") return "resolve";
  return t.acknowledgedAt ? "arrive" : "acknowledge";
}
export type SlaState = { milestone: Milestone; dueAt: string; overdue: boolean; /** المستوى المستحق الآن: عند انتهاء المهلة، ثم 150% منها، ثم 200% (الإدارة) */ level: EscalationLevel | 0; minutesLeft: number };
export function slaOf(t: SlaTicket, now: number): SlaState | null {
  const milestone = pendingMilestone(t);
  if (!milestone) return null;
  const target = SLA_MINUTES[t.priority][milestone] * 60_000, start = Date.parse(t.slaStartedAt), ratio = (now - start) / target;
  return { milestone, dueAt: new Date(start + target).toISOString(), overdue: ratio >= 1, level: ratio >= 2 ? 3 : ratio >= 1.5 ? 2 : ratio >= 1 ? 1 : 0, minutesLeft: Math.floor((start + target - now) / 60_000) };
}
/** «45 دقيقة»، «3 ساعات و10 دقائق»، «يومان و4 ساعات» */
export function durationLabel(minutes: number): string {
  const m = Math.max(0, Math.round(Math.abs(minutes)));
  const n = (x: number, one: string, two: string, few: string, many: string) => (x === 1 ? one : x === 2 ? two : x <= 10 ? `${x} ${few}` : `${x} ${many}`);
  const min = (x: number) => n(x, "دقيقة", "دقيقتان", "دقائق", "دقيقة"), hr = (x: number) => n(x, "ساعة", "ساعتان", "ساعات", "ساعة"), day = (x: number) => n(x, "يوم", "يومان", "أيام", "يوماً");
  if (m < 1) return "أقل من دقيقة";
  if (m < 60) return min(m);
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${hr(h)} و${min(m % 60)}` : hr(h);
  return h % 24 ? `${day(Math.floor(h / 24))} و${hr(h % 24)}` : day(Math.floor(h / 24));
}

export type DispatchEvent = { id: string; kind: "acknowledged" | "assigned" | "unassigned" | "arrived" | "priority" | "status" | "note"; from: string; to: string; note: string; by: string; at: string };
export type Escalation = { id: string; reason: Milestone | "manual"; level: EscalationLevel; note: string; by: string; at: string; /** من دورة فتح سابقة */ past: boolean };
const note = z.string().trim().max(1000, "الملاحظة طويلة جداً (الحد 1000 حرف)");
export const dispatchActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("acknowledge") }),
  z.object({ action: z.literal("arrive") }),
  z.object({ action: z.literal("note"), note: note.min(1, "اكتب الملاحظة") }),
  z.object({ action: z.literal("priority"), priority: z.enum(TICKET_PRIORITIES) }),
  z.object({ action: z.literal("escalate"), level: z.union([z.literal(1), z.literal(2), z.literal(3)]), note: note.min(1, "اكتب سبب التصعيد") }),
]);
export type DispatchAction = z.infer<typeof dispatchActionSchema>;

/* ---------------- قطع الغيار ---------------- */
const MAX_QTY = 1_000_000;
const twoDecimals = (v: number) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const qty = (min = -MAX_QTY, message = "الكمية كبيرة جداً") => z.number({ invalid_type_error: "اكتب الكمية" }).finite().min(min, message).max(MAX_QTY, "الكمية كبيرة جداً").refine(twoDecimals, "الكمية بمنزلتين عشريتين كحد أقصى");
const money = z.number({ invalid_type_error: "اكتب السعر" }).finite().min(0, "السعر لا يقل عن صفر").max(1e9);
export const partSchema = z.object({
  code: z.string().trim().min(1, "اكتب رمز القطعة").max(40), name: z.string().trim().min(1, "اكتب اسم القطعة").max(200), unit: z.string().trim().min(1, "اكتب الوحدة").max(40),
  unitPrice: money, /** غائب = لا يُغيَّر (من لا يرى التكلفة) */ unitCost: money.nullable().optional(), minStock: qty(0, "حد التنبيه لا يقل عن صفر"),
  location: z.string().trim().max(100).default(""), active: z.boolean().default(true),
});
export type PartInput = z.infer<typeof partSchema>;
export const movementSchema = z.object({ kind: z.enum(["receipt", "adjustment"]), quantity: qty().refine((v) => v !== 0, "الكمية لا تكون صفراً"), note: z.string().trim().max(500).default("") })
  .superRefine((m, c) => {
    if (m.kind === "receipt" && m.quantity < 0) c.addIssue({ code: "custom", path: ["quantity"], message: "كمية الاستلام أكبر من صفر" });
    if (m.kind === "adjustment" && !m.note) c.addIssue({ code: "custom", path: ["note"], message: "اكتب سبب التسوية" });
  });
export type MovementInput = z.infer<typeof movementSchema>;
export const usageSchema = z.object({ partId: z.string().uuid("اختر القطعة"), quantity: qty(0.01, "الكمية أكبر من صفر") });
export const usageActionSchema = z.object({ action: z.enum(["consume", "release", "return"]) });
export type UsageAction = z.infer<typeof usageActionSchema>["action"];

export type Part = { id: string; code: string; name: string; unit: string; unitPrice: number; /** لمن يرى التكلفة فقط */ unitCost?: number | null; minStock: number; location: string; active: boolean; onHand: number; reserved: number; available: number; low: boolean };
export type PartOption = Pick<Part, "id" | "code" | "name" | "unit" | "available">;
export const MOVEMENT_LABEL = { receipt: "استلام", adjustment: "تسوية جرد", consume: "صرف لبلاغ", return: "إرجاع من بلاغ" } as const;
export type PartMovement = { id: string; kind: keyof typeof MOVEMENT_LABEL; quantity: number; note: string; ticketNumber: number | null; by: string; at: string };
export type UsageStatus = "reserved" | "consumed" | "released" | "returned";
export const USAGE_LABEL: Record<UsageStatus, string> = { reserved: "محجوزة", consumed: "مصروفة", released: "أُلغي حجزها", returned: "أُعيدت للمخزون" };
export type TicketPart = { id: string; partId: string; code: string; name: string; unit: string; quantity: number; status: UsageStatus; quoted: boolean; by: string; at: string };
export type TicketOps = { events: DispatchEvent[]; escalations: Escalation[]; parts: TicketPart[]; options: PartOption[] };
/** الكمية بلا أصفار زائدة */
export const fmtQty = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);

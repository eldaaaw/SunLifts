import { z } from "zod";
import { TICKET_PRIORITIES } from "./tickets";

// أنواع بوابة العملاء ومخططاتها (بلا اعتماد على الخادم). المنطق: lib/portal-admin.ts وlib/portal-auth.ts وlib/portal-data.ts
export const INVITE_DAYS = 7;
export type PortalUserStatus = "active" | "invited" | "expired" | "revoked";
export const PORTAL_STATUS: Record<PortalUserStatus, [string, string]> = {
  active: ["فعّال", "bg-green-100 text-green-700"], invited: ["بانتظار قبول الدعوة", "bg-amber-100 text-amber-800"],
  expired: ["انتهت الدعوة", "bg-orange-100 text-orange-800"], revoked: ["ملغى", "bg-slate-100 text-slate-600"],
};
/** كما يراه الموظف في ملف العميل */
export type PortalUserRow = { id: string; name: string; phone: string; status: PortalUserStatus; canViewFinance: boolean; buildingIds: string[]; lastLoginAt: string | null };
/** صاحب جلسة البوابة */
export type PortalMe = { id: string; tenantId: string; clientId: string; clientName: string; name: string; phone: string; canViewFinance: boolean };

const buildingIds = z.array(z.string().uuid()).max(500).transform((a) => [...new Set(a)]);
const name = z.string().trim().min(1, "اكتب الاسم").max(100);
export const portalInviteSchema = z.object({ name, phone: z.string().trim().min(1, "اكتب رقم الجوال").max(30), buildingIds: buildingIds.refine((a) => a.length > 0, "اختر مبنى واحداً على الأقل"), canViewFinance: z.boolean().default(false) });
export const portalUpdateSchema = z.object({ name, buildingIds, canViewFinance: z.boolean() });
export const portalBreakdownSchema = z.object({
  elevatorId: z.string().uuid("اختر المصعد"), priority: z.enum(TICKET_PRIORITIES), description: z.string().trim().min(1, "اكتب وصف المشكلة").max(2000, "وصف المشكلة طويل جداً"),
});
export type PortalInvite = z.infer<typeof portalInviteSchema>;
export type PortalUpdate = z.infer<typeof portalUpdateSchema>;
export type PortalBreakdownInput = z.infer<typeof portalBreakdownSchema>;

export type PortalBuilding = { id: string; name: string; address: string; elevators: { id: string; name: string; serial: string }[]; nextVisit: string | null; openTickets: number };
export type PortalVisitRow = { id: string; title: string; siteName: string; date: string; status: "scheduled" | "in_progress" | "completed"; completedAt: string | null; failed: number };
export type PortalVisitDetail = PortalVisitRow & {
  /** full: كل مباني الزيارة ممنوحة، فيتاح التقرير والتوقيع والملاحظات العامة */
  full: boolean; technicianName: string; notes: string; signoffName: string; signatureId: string | null;
  items: { id: string; elevatorLabel: string; label: string; result: "pending" | "pass" | "fail"; note: string; photos: string[] }[];
};
export type PortalTicket = { id: string; number: number; elevator: string; building: string; status: keyof typeof PORTAL_TICKET_LABEL; priority: (typeof TICKET_PRIORITIES)[number]; createdAt: string; completedAt: string | null; /** بلاغات البوابة وحدها؛ وصف ما سجّله الموظفون لا يُعرض */ description: string | null };
export const PORTAL_TICKET_LABEL = { open: "تم الاستلام", visited: "تمت زيارة الموقع", processed: "تمت المعالجة", awaiting_quote: "بانتظار عرض سعر", resolved: "تم الحل" } as const;

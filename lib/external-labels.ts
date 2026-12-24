// جهات العمل الخارجية (آمن للمتصفح): نوع الجهة وحالة التوفر بأسمائها وألوانها
export type ExternalKind = "freelancer" | "supplier";
export const EXTERNAL_KINDS: ExternalKind[] = ["freelancer", "supplier"];
export const KIND_LABEL: Record<ExternalKind, string> = { freelancer: "متعاون", supplier: "مورد" };
export const KIND_PLURAL: Record<ExternalKind, string> = { freelancer: "متعاونين", supplier: "موردين" };
export const KIND_BADGE: Record<ExternalKind, string> = { freelancer: "bg-orange-50 text-orange-600", supplier: "bg-purple-50 text-purple-600" };

export type Availability = "available" | "busy" | "unavailable";
export const AVAILABILITIES: Availability[] = ["available", "busy", "unavailable"];
export const AVAILABILITY_LABEL: Record<Availability, string> = { available: "متاح", busy: "مشغول", unavailable: "غير متاح" };
export const AVAILABILITY_TONE: Record<Availability, string> = { available: "text-green-500", busy: "text-amber-600", unavailable: "text-muted-foreground" };

export type ExternalContact = {
  id: string; kind: ExternalKind; name: string; trade: string; company: string; phone: string; location: string;
  visitCost: number | null; dues: number; availability: Availability; rating: number | null; history: string[]; note: string;
  catalogItemIds: string[];   // بنود المكتبة التي يوفّرها المورد (فارغة للمتعاون)
};

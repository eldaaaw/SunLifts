// خيارات التقارير القابلة للتحديد من النافذة المنبثقة (بلا اعتماد على الخادم: تُستخدم في الواجهة وفي بناء التقرير)
import type { Perm } from "./permissions";

export type ReportKindKey = "contracts" | "quotes" | "agents" | "overview";
export type Opt = { key: string; label: string };
export type Preset = { label: string; hint: string; sec: string[]; col: string[] };
export type FilterGroup = { param: string; label: string; opts: Opt[] };
export type KindOptions = {
  filters?: FilterGroup[];            // مرشحات فرعية تظهر عند تحديد عمود «الحالة»
  agentFilter?: boolean;              // اختيار مندوب واحد
  title: string; sections: Opt[]; columns: Opt[]; columnsFor?: string; presets: Preset[] };

export const REPORT_OPTIONS: Record<ReportKindKey, KindOptions> = {
  contracts: {
    title: "تقرير العقود",
    sections: [
      { key: "summary", label: "ملخص الأرقام (العدد والقيمة وقيد التحصيل)" },
      { key: "payments", label: "تفصيل حالة السداد" },
      { key: "states", label: "تفصيل حالات العقود" },
      { key: "list", label: "قائمة العقود" },
    ],
    columns: [
      { key: "dates", label: "تاريخا البداية والنهاية" },
      { key: "value", label: "قيمة العقد" },
      { key: "status", label: "حالة العقد والسداد" },
      { key: "agent", label: "المندوب" },
      { key: "notes", label: "الملاحظات (ملاحظة السداد)" },
    ],
    columnsFor: "list",
    filters: [
      { param: "fpay", label: "حالة السداد", opts: [
        { key: "paid", label: "تم السداد" }, { key: "unpaid", label: "لم يتم السداد" },
        { key: "scheduled", label: "مجدول السداد (مع التاريخ)" }, { key: "partial", label: "مسدَّد جزئياً" }] },
      { param: "fstate", label: "حالة العقد", opts: [
        { key: "active", label: "فعّال" }, { key: "pending", label: "انتظار" }, { key: "cancelled", label: "ملغي" }] },
    ],
    agentFilter: true,
    presets: [
      { label: "ملخص", hint: "الأرقام فقط", sec: ["summary", "payments", "states"], col: [] },
      { label: "مفصل", hint: "الملخص مع القائمة", sec: ["summary", "list"], col: ["value", "status", "agent"] },
      { label: "شامل", hint: "كل شيء", sec: ["summary", "payments", "states", "list"], col: ["dates", "value", "status", "agent", "notes"] },
    ],
  },
  quotes: {
    title: "تقرير عروض الأسعار",
    sections: [
      { key: "summary", label: "ملخص الأرقام ونسبة التعميد" },
      { key: "statuses", label: "تفصيل حالات العروض" },
      { key: "list", label: "قائمة العروض" },
    ],
    columns: [
      { key: "date", label: "تاريخ العرض" },
      { key: "value", label: "قيمة العرض" },
      { key: "status", label: "حالة العرض" },
      { key: "pay", label: "حالة الدفع" },
      { key: "contract", label: "العقد المرتبط" },
      { key: "notes", label: "الملاحظات (ملاحظة العرض)" },
    ],
    columnsFor: "list",
    filters: [
      { param: "fqs", label: "حالة العرض", opts: [
        { key: "prepared", label: "لم يتم إرساله" }, { key: "sent", label: "تم إرساله للعميل" },
        { key: "approved", label: "تم التعميد" }, { key: "executed", label: "تم التنفيذ" }, { key: "rejected", label: "مرفوض" }] },
      { param: "fqpay", label: "حالة الدفع", opts: [
        { key: "paid", label: "تم الدفع" }, { key: "unpaid", label: "لم يتم الدفع" }] },
    ],
    presets: [
      { label: "ملخص", hint: "الأرقام فقط", sec: ["summary", "statuses"], col: [] },
      { label: "مفصل", hint: "الملخص مع القائمة", sec: ["summary", "list"], col: ["value", "status"] },
      { label: "شامل", hint: "كل شيء", sec: ["summary", "statuses", "list"], col: ["date", "value", "status", "pay", "contract", "notes"] },
    ],
  },
  agents: {
    title: "تقرير المناديب والعمولات",
    sections: [
      { key: "summary", label: "ملخص الأرقام" },
      { key: "agents", label: "ملخص كل مندوب" },
      { key: "lines", label: "تفاصيل العمولات حسب العقد" },
    ],
    columns: [],
    presets: [
      { label: "ملخص", hint: "الأرقام فقط", sec: ["summary", "agents"], col: [] },
      { label: "مفصل", hint: "حتى مستوى العقد", sec: ["summary", "agents", "lines"], col: [] },
      { label: "شامل", hint: "كل شيء", sec: ["summary", "agents", "lines"], col: [] },
    ],
  },
  overview: {
    title: "تقرير حالة المنشأة",
    sections: [
      { key: "summary", label: "المؤشرات الرئيسية" },
      { key: "payments", label: "حالة السداد وحالة العقود" },
      { key: "quotes", label: "حالة عروض الأسعار ونسبة التعميد" },
      { key: "months", label: "القيمة الشهرية" },
      { key: "activities", label: "العقود حسب نشاط المنشأة" },
      { key: "expiring", label: "عقود قاربت على الانتهاء" },
      { key: "commissions", label: "عمولات المناديب" },
      { key: "visits", label: "الزيارات الدورية" },
      { key: "inspections", label: "معاينات المواقع" },
      { key: "supports", label: "المساندة" },
      { key: "tickets", label: "البلاغات" },
    ],
    columns: [],
    presets: [
      { label: "ملخص", hint: "المؤشرات والسداد", sec: ["summary", "payments"], col: [] },
      { label: "مفصل", hint: "مع العروض والأشهر والعمليات", sec: ["summary", "payments", "quotes", "months", "visits", "supports", "tickets"], col: [] },
      { label: "شامل", hint: "كل شيء", sec: ["summary", "payments", "quotes", "months", "activities", "expiring", "commissions", "visits", "inspections", "supports", "tickets"], col: [] },
    ],
  },
};

/**
 * صلاحية كل قسم في التقرير، مطابقة لما يظهر من ملخص الأعمال في اللوحة (صلاحيات ملخص الأعمال في إدارة الأدوار).
 * قسم غير مذكور هنا متاح لكل من يملك صلاحية التقرير نفسه. يُطبَّق في النافذة (إخفاء) وفي مسار الـ API (حذف من الرابط قبل توقيعه).
 */
export const SECTION_PERM: Partial<Record<ReportKindKey, Record<string, Perm>>> = {
  overview: {
    summary: "dashboard.financial", quotes: "dashboard.financial", months: "dashboard.financial", commissions: "dashboard.financial",
    payments: "dashboard.charts", activities: "dashboard.charts",
    expiring: "dashboard.expiring",
    // الأقسام التشغيلية مشتركة بين المدير والمندوب: تتبع صلاحية صفحتها فقط، كبطاقاتها في اللوحة
    visits: "visits.view", inspections: "inspections.view", supports: "contracts.view", tickets: "tickets.view",   // المساندة بصلاحية صفحتها (العقود)
  },
};

/** مفاتيح الأقسام المسموحة لهذا المستخدم بترتيبها في التقرير. has = can(me, …) على الخادم */
export function allowedSections(kind: ReportKindKey, has: (p: Perm) => boolean): string[] {
  const need = SECTION_PERM[kind] ?? {};
  return REPORT_OPTIONS[kind].sections.map((s) => s.key).filter((k) => !need[k] || has(need[k]));
}

export type ReportOpts = { sec: Set<string>; col: Set<string> };

/** من معاملات الرابط (قائمة مفصولة بفواصل). غياب المعامل = الكل (فتبقى الروابط القديمة تعمل كما كانت). قيم غير معروفة تُتجاهل. */
export function parseReportOpts(kind: ReportKindKey, sec?: string, col?: string): ReportOpts {
  const o = REPORT_OPTIONS[kind];
  const pick = (raw: string | undefined, all: Opt[]) => {
    if (raw === undefined) return new Set(all.map((x) => x.key));
    const want = raw.split(",").map((x) => x.trim());
    return new Set(all.map((x) => x.key).filter((k) => want.includes(k)));
  };
  return { sec: pick(sec, o.sections), col: pick(col, o.columns) };
}

// الرواتب: أنواع وحسابات مشتركة بين الخادم والواجهة
import { round2 } from "./totals";

export type EntryKind = "salary" | "overtime" | "cd_shift" | "bonus" | "deduction" | "payment";
export const ENTRY_KINDS: EntryKind[] = ["salary", "overtime", "cd_shift", "bonus", "deduction", "payment"];
/** المستحقات تزيد الرصيد، والخصم والصرف ينقصانه */
export const CREDIT_KINDS: EntryKind[] = ["salary", "overtime", "cd_shift", "bonus"];
export const isCredit = (k: EntryKind) => CREDIT_KINDS.includes(k);
export const ENTRY_LABEL: Record<EntryKind, string> = {
  salary: "راتب شهري",
  overtime: "عمل إضافي",
  cd_shift: "بدل مناوبة الدفاع المدني",
  bonus: "مكافأة",
  deduction: "خصم",
  payment: "صرف",
};

export type PayrollSettings = {
  cdShiftAllowance: number;   // بدل مناوبة الدفاع المدني (ثابت)
  overtimeRate: number;       // نسبة الإضافي الافتراضية (150 = 150%)
};
export const DEFAULT_PAYROLL_SETTINGS: PayrollSettings = { cdShiftAllowance: 250, overtimeRate: 150 };

/** أساس الإضافي حسب نظام العمل: الراتب الأساسي ÷ 30 يوماً ÷ 8 ساعات */
export const OT_DAYS = 30;
export const OT_HOURS = 8;
export const hourlyRate = (baseSalary: number) => baseSalary / OT_DAYS / OT_HOURS;
/** مبلغ الإضافي: أجر الساعة × الساعات × النسبة */
export const overtimeAmount = (baseSalary: number, hours: number, ratePercent: number) => round2(hourlyRate(baseSalary) * hours * (ratePercent / 100));

export type Employee = {
  id: string; userId: string | null; name: string; jobTitle: string; phone: string;
  baseSalary: number; housingAllowance: number; transportAllowance: number; otherAllowance: number;
  startDate: string | null; active: boolean; notes: string;
};
export const grossSalary = (e: Pick<Employee, "baseSalary" | "housingAllowance" | "transportAllowance" | "otherAllowance">) =>
  round2(e.baseSalary + e.housingAllowance + e.transportAllowance + e.otherAllowance);

/** صف الموظف في القائمة: أرقام الشهر المختار والرصيد الكلي */
export type EmployeeSummary = Employee & {
  month: { salary: number; overtime: number; overtimeHours: number; allowances: number; bonus: number; deductions: number; paid: number };
  credited: number; debited: number; balance: number;
  salaryAccrued: boolean;   // أُثبت راتب الشهر المختار
  pending: number;          // إضافي بانتظار الاعتماد
};

/** approved = تدخل الرصيد؛ pending = إضافي سجّله مشرف وينتظر اعتماد المحاسب */
export type EntryStatus = "approved" | "pending";
export type PayrollEntry = {
  id: string; employeeId: string; kind: EntryKind; date: string; period: string | null; amount: number;
  hours: number | null; ratePercent: number | null; hourlyRate: number | null; manual: boolean;
  supportId: string | null; method: string; note: string; createdByName: string | null; createdAt: string;
  status: EntryStatus; updatedByName: string | null; updatedAt: string | null;
  month: string;     // شهر الحركة YYYY-MM (للراتب شهره، ولغيره شهر تاريخها) — للإقفال
  balance: number;   // الرصيد بعد الحركة (كشف الحساب)
};
/** إضافي ينتظر الاعتماد (للمحاسب: بالمبلغ) */
export type PendingOvertime = PayrollEntry & { employeeName: string };

/* ---------------- الوقت بالساعات والدقائق (2:30 لا 2.5) ---------------- */
/** الساعات العشرية إلى «2:30» */
export function fmtHours(h: number | null | undefined): string {
  const m = Math.round((h ?? 0) * 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}
/** «2:30 ساعة» */
export const hoursText = (h: number | null | undefined) => `${fmtHours(h)} ساعة`;
/** يقرأ «2:30» أو «2» أو «٢:٣٠» (أو 2.5) ويعيد الساعات (الدقائق ÷ 60)، وNaN لغير الصالح */
export function parseHours(v: unknown): number {
  const s = String(v ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٫,]/g, ".").replace(/[؛:٬]/g, ":").replace(/\s+/g, "");
  if (!s) return NaN;
  const hm = /^(\d{1,3}):(\d{1,2})$/.exec(s);
  if (hm) { const m = Number(hm[2]); return m < 60 ? Number(hm[1]) + m / 60 : NaN; }
  if (/^\d{1,3}(\.\d+)?$/.test(s)) return Math.round(Number(s) * 60) / 60;
  return NaN;
}
/** اختيارات قائمة الوقت: نصف ساعة حتى 12:00 */
export const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => fmtHours((i + 1) / 2));

export type EmployeeInput = Omit<Employee, "id" | "active"> & { active?: boolean };
export type EntryInput = {
  employeeId: string; kind: EntryKind; date: string; amount: number | null; hours: number | null; ratePercent: number | null;  // hours: ساعات عشرية بدقة الدقيقة
  manual: boolean; supportId: string | null; method: string; note: string; period: string | null;
};

/** مساندة دفاع مدني يمكن احتساب بدلها لموظف (لم يُحتسب بعد) */
export type SupportOption = { id: string; date: string; agent: string; center: string; status: string };

/** «موظف واحد»، «موظفان»، «3 موظفين»، «11 موظفاً» */
export function employeesPhrase(n: number): string {
  if (n === 1) return "موظف واحد";
  if (n === 2) return "موظفان";
  return n >= 3 && n <= 10 ? `${n} موظفين` : `${n} موظفاً`;
}
/** «ساعة»، «ساعتان»، «3 ساعات»، «12.5 ساعة» */
export function hoursPhrase(h: number): string {
  if (h === 1) return "ساعة";
  if (h === 2) return "ساعتان";
  return Number.isInteger(h) && h >= 3 && h <= 10 ? `${h} ساعات` : `${h} ساعة`;
}
export const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
/** «نوفمبر 2026» من 2026-11 أو 2026-11-01 */
export const monthLabel = (ym: string) => `${MONTHS_AR[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

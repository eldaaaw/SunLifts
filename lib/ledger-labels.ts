// حالات فواتير العملاء (آمنة للمتصفح): تُستخدم في لوحة السجل المالي للعقد وفي صفحة «المالية»
import type { InvoiceStatus } from "./ledger";

export const INVOICE_STATUS: Record<InvoiceStatus, [string, string]> = {
  paid: ["مدفوعة", "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"],
  partial: ["مدفوعة جزئياً", "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"],
  due: ["مستحقة", "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"],
  overdue: ["متأخرة", "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"],
};

/** رقم المطالبة المعروض: INV-سنة الإصدار (بتوقيت الرياض)-الرقم التسلسلي الفريد للفاتورة، مثل INV-2026-1001 */
export const claimLabel = (number: number, issuedAt: string) =>
  `INV-${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric" }).format(new Date(issuedAt))}-${number}`;

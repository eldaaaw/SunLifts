import type { ContractState, PaymentStatus, QuoteStatus } from "./tracking-labels";

// ألوان ملخص الأعمال، مشتركة بين الصفحة ونوافذ التفاصيل حتى تطابق نقطةُ المجموعة في النافذة شريحتَها في الحلقة
// ألوان النظام الدلالية من Apple: أخضر للمسدَّد، كهرماني للمسدَّد جزئياً، أحمر للمتأخر (أهدأ من الأحمر الداكن السابق)
export const PAY_COLOR: Record<PaymentStatus, string> = { paid: "#34C759", partial: "#FF9500", unpaid: "#FF3B30" };
// ألوان الحلقات (مُتحقَّق منها لعمى الألوان، ومع كل لون تسمية وعدد في المفتاح)
export const CSTATE_COLOR: Record<ContractState, string> = { active: "#34C759", pending: "#FF9500", cancelled: "#FF3B30" };
export const QSTATUS: Record<QuoteStatus, { color: string; short: string }> = {
  prepared: { color: "#8E8E93", short: "معدّ" },
  sent: { color: "#FF9500", short: "مُرسَل" },
  approved: { color: "#34C759", short: "معمَّد" },
  executed: { color: "#007AFF", short: "منفَّذ" },
  rejected: { color: "#FF3B30", short: "مرفوض" },
};
// ألوان الأنشطة بترتيب ثابت من لوحة مُتحقَّق منها لعمى الألوان؛ ما زاد على أربعة يُجمع في «أخرى»
export const SECTOR_COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100"];
export const OTHER_COLOR = "#8E8E93";
// ترتيب الشريط: المسدَّد يبدأ من اليمين (بداية السطر)، ثم المسدَّد جزئياً، ثم غير المسدَّد على اليسار
export const PAY_ORDER: PaymentStatus[] = ["paid", "partial", "unpaid"];

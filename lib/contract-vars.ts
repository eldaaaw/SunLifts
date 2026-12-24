import type { DocumentInput } from "./schemas";
import { contractTotals } from "./totals";
import { slashDate } from "./dates";
import { tafqeetSar } from "./tafqeet";

/**
 * متغيرات العقد: تُكتب داخل نص البند بصيغة {{اسم}} فتُستبدل بقيمها وتُعرض بالأحمر
 * (مثل الأرقام الحمراء في العقد الأصلي). المتغيرات المنتهية بـ Words تُعرض نصاً عادياً أسود.
 */
export const VARIABLES: { key: string; label: string }[] = [
  { key: "elevatorsCount", label: "عدد المصاعد" },
  { key: "location", label: "موقع المبنى" },
  { key: "elevatorType", label: "نوع المصعد" },
  { key: "stops", label: "عدد الوقفات" },
  { key: "doorType", label: "نوع الأبواب" },
  { key: "capacity", label: "الحمولة" },
  { key: "startDate", label: "بداية العقد" },
  { key: "endDate", label: "نهاية العقد" },
  { key: "pricePerElevator", label: "قيمة المصعد الواحد" },
  { key: "pricePerElevatorWords", label: "قيمة المصعد (كتابةً)" },
  { key: "totalPrice", label: "إجمالي العقد" },
  { key: "totalPriceWords", label: "إجمالي العقد (كتابةً)" },
  { key: "clientName", label: "اسم العميل" },
];

const plain = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function buildVars(d: Pick<DocumentInput, "client" | "meta" | "projectLocation">): Record<string, string> {
  const m = d.meta;
  const ppe = m.pricePerElevator;
  const { subtotal } = contractTotals(m);
  return {
    elevatorsCount: m.elevatorsCount != null ? String(m.elevatorsCount) : "",
    location: d.projectLocation ?? "",
    elevatorType: m.elevatorType ?? "",
    stops: m.stops ?? "",
    doorType: [m.doorType, m.doorSize].map((x) => x?.trim()).filter(Boolean).join(" - "),  // النوع - الحجم
    capacity: m.capacity ?? "",
    startDate: slashDate(m.startDate),
    endDate: slashDate(m.endDate),
    pricePerElevator: ppe != null ? plain(ppe) : "",
    pricePerElevatorWords: ppe != null ? tafqeetSar(ppe) : "",
    totalPrice: ppe != null ? plain(subtotal) : "",
    totalPriceWords: ppe != null ? tafqeetSar(subtotal) : "",
    clientName: d.client.name,
  };
}

import type { PartyEntry } from "./accounts-types";

/** تفاصيل الحركة في الكشف: العميل والمطالبة، أو المورد والفاتورة، أو العهدة، أو نوع المصروف */
export function entryDetailsText(e: PartyEntry): string {
  return [
    e.custodyNumber ? `عهدة رقم ${e.custodyNumber}` : "",
    e.clientName ? `${e.clientName}${e.invoiceNumber ? ` · مطالبة #${e.invoiceNumber}` : ""}` : "",
    e.supplier ? `${e.supplier}${e.invoiceNumberText ? ` · فاتورة ${e.invoiceNumberText}` : ""}` : "",
    e.category, e.forEmployeeName ? `عن ${e.forEmployeeName}` : "",
  ].filter(Boolean).join(" · ");
}


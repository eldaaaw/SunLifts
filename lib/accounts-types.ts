// أنواع الحسابات الجارية والعهد (آمنة للمتصفح والخادم)

export type PartyRole = "owner" | "broker" | "employee" | "partner" | "other";
export const PARTY_ROLES: { value: PartyRole; label: string }[] = [
  { value: "owner", label: "مالك" }, { value: "broker", label: "وسيط" }, { value: "employee", label: "موظف" },
  { value: "partner", label: "شريك" }, { value: "other", label: "أخرى" },
];
export const ROLE_LABEL = Object.fromEntries(PARTY_ROLES.map((r) => [r.value, r.label])) as Record<PartyRole, string>;

/**
 * نوع الحركة وأثرها:
 *  sign: على رصيد الحساب (+1 «عليه لنا»، -1 «له علينا»، 0 لا يغيّره).
 *  custody: على متبقي العهدة إن كانت الحركة على عهدة (+1 يزيده، -1 ينقصه).
 */
export type EntryKind = "claim_transfer" | "collected" | "received" | "loan" | "paid_for_us" | "repayment"
  | "custody_out" | "custody_invoice" | "custody_return" | "salary_deduction" | "custody_offset";
export const KIND: Record<EntryKind, { label: string; sign: 1 | -1 | 0; custody: 1 | -1 | 0; tone: string }> = {
  claim_transfer:   { label: "تحويل مطالبة", sign: 1, custody: 0, tone: "bg-sky-50 text-sky-700" },
  collected:        { label: "تحصيل من عميل", sign: 1, custody: 0, tone: "bg-sky-50 text-sky-700" },
  received:         { label: "استلام منه", sign: -1, custody: 0, tone: "bg-emerald-50 text-emerald-700" },
  loan:             { label: "سلفة لنا", sign: -1, custody: 0, tone: "bg-violet-50 text-violet-700" },
  paid_for_us:      { label: "دفع عنّا", sign: -1, custody: 0, tone: "bg-violet-50 text-violet-700" },
  repayment:        { label: "سداد له", sign: 1, custody: 1, tone: "bg-slate-100 text-slate-700" },
  custody_out:      { label: "صرف عهدة", sign: 1, custody: 1, tone: "bg-amber-50 text-amber-800" },
  custody_invoice:  { label: "فاتورة تصفية", sign: -1, custody: -1, tone: "bg-emerald-50 text-emerald-700" },
  custody_return:   { label: "إرجاع نقدي", sign: -1, custody: -1, tone: "bg-emerald-50 text-emerald-700" },
  salary_deduction: { label: "خصم من الراتب", sign: -1, custody: -1, tone: "bg-rose-50 text-rose-700" },
  custody_offset:   { label: "خصم من رصيده لدينا", sign: 0, custody: -1, tone: "bg-rose-50 text-rose-700" },
};
/** الحركات اليدوية على الحساب (غير العهد وتحويل المطالبات) */
export const MANUAL_KINDS: EntryKind[] = ["received", "loan", "paid_for_us", "repayment"];
export const MANUAL_HINT: Partial<Record<EntryKind, string>> = {
  received: "سلّمنا مبلغاً (مما عليه أو مما حصّله من العملاء)",
  loan: "أقرضنا مبلغاً نردّه له",
  paid_for_us: "دفع عنّا مصروفاً (رسوم إقامة، تأشيرة، رسوم حكومية…)",
  repayment: "دفعنا له مبلغاً (سداد سلفة أو ما دفعه عنّا)",
};
export const PAID_FOR_US_CATEGORIES = ["رسوم إقامة", "تأشيرة", "رسوم حكومية", "رسوم مكتب العمل", "تأمين طبي", "مصروف تشغيلي", "أخرى"];
export const METHODS = ["نقداً", "تحويل بنكي", "شيك"];

export type Party = {
  id: string; name: string; phone: string; role: PartyRole; note: string; active: boolean;
  employeeId: string | null; employeeName: string | null;
  clients: { id: string; name: string }[];
};
export type PartySummary = Party & {
  balance: number;        // + عليه لنا، - له علينا
  custodyOpen: number;    // متبقي العهد المفتوحة
  custodyOverdue: number; // عدد العهد المتأخرة عن موعد التصفية
  lastAt: string | null;
};
export type PartyEntry = {
  id: string; partyId: string; kind: EntryKind; amount: number; date: string; category: string; note: string;
  custodyId: string | null; custodyNumber: number | null;
  paymentId: string | null; invoiceNumber: number | null; clientName: string | null;
  payrollEntryId: string | null; purchaseInvoiceId: string | null;
  forEmployeeName: string | null; supplier: string; invoiceNumberText: string;
  createdByName: string | null; updatedByName: string | null;
  balance: number;        // الرصيد بعد الحركة
};
export type CustodyStatus = "open" | "overdue" | "closed" | "overspent";
export type Custody = {
  id: string; number: number; partyId: string; partyName: string; purpose: string; issuedOn: string; dueOn: string | null;
  issued: number; settled: number; remaining: number;   // remaining < 0 = صرف أكثر من العهدة (له علينا)
  status: CustodyStatus; entries: PartyEntry[];
};
export type Collection = {
  id: string; date: string; clientId: string; clientName: string; amount: number; method: string; reference: string;
  invoiceNumber: number | null; contractDocId: string | null; contractSerial: string | null;
  receivedBy: string;                 // المستخدم الذي سجّله
  collector: { id: string; name: string } | null;  // الشخص الذي استلم النقد (عهدة)
  transferTo: { id: string; name: string } | null; // مطالبة حُوّلت إلى شخص (ليست نقداً مستلماً)
};

export function custodyStatus(remaining: number, dueOn: string | null, settled: number, today: string): CustodyStatus {
  if (remaining < -0.004) return "overspent";
  if (remaining <= 0.004 && settled > 0) return "closed";
  if (remaining <= 0.004) return "closed";
  return dueOn && dueOn < today ? "overdue" : "open";
}
export const CUSTODY_STATUS: Record<CustodyStatus, { label: string; tone: string }> = {
  open: { label: "مفتوحة", tone: "bg-amber-50 text-amber-800" },
  overdue: { label: "متأخرة التصفية", tone: "bg-red-50 text-red-700" },
  closed: { label: "مُصفّاة", tone: "bg-emerald-50 text-emerald-700" },
  overspent: { label: "صُرف أكثر منها", tone: "bg-violet-50 text-violet-700" },
};
/** «عليه 2,000» / «له 500» / «لا شيء» */
export function balanceWord(b: number): "عليه" | "له" | "" {
  return b > 0.004 ? "عليه" : b < -0.004 ? "له" : "";
}

// تسميات حالة العقد والسداد (بلا اعتماد على قاعدة البيانات: تُستخدم في الواجهة وفي الخادم)
// حالة السداد محسوبة من السجل المالي (المقبوضات + المسدَّد خارج النظام مقابل المستحق شامل الضريبة)، لا تُكتب يدوياً (ترحيل 058)
export type PaymentStatus = "paid" | "partial" | "unpaid";
export type ContractState = "active" | "pending" | "cancelled";

export const PAYMENT_LABEL: Record<PaymentStatus, string> = { paid: "تم السداد", partial: "مسدَّد جزئياً", unpaid: "لم يتم السداد" };
export const STATE_LABEL: Record<ContractState, string> = { active: "فعّال", pending: "انتظار", cancelled: "ملغي" };
export const PAYMENT_STATUSES = Object.keys(PAYMENT_LABEL) as PaymentStatus[];
export const CONTRACT_STATES = Object.keys(STATE_LABEL) as ContractState[];
export const isPaymentStatus = (v: unknown): v is PaymentStatus => PAYMENT_STATUSES.includes(v as PaymentStatus);
export const isContractState = (v: unknown): v is ContractState => CONTRACT_STATES.includes(v as ContractState);

/**
 * رصيد عقد أو عرض سعر معتمد (عرضا contract_balances / quote_balances في القاعدة). كل المبالغ شاملة الضريبة إلا valueNet.
 * settled = received + openingPaid؛ outstanding = ما بقي من المستحق؛ credit = ما زاد عليه (رصيد دائن للعميل).
 */
export type Balance = {
  valueNet: number; vatRate: number; billable: number; claimed: number; received: number;
  openingPaid: number; openingNote: string; settled: number; outstanding: number; credit: number; payment: PaymentStatus;
};

export type Tracking = {
  /** محسوبة من السجل المالي (للقراءة فقط؛ لا تُرسل للحفظ) */
  paymentStatus: PaymentStatus;
  paymentNote: string; state: ContractState;
  remindOn: string;      // تاريخ تذكير السداد (اختياري، YYYY-MM-DD)
  cdFiledAt: string;     // تاريخ رفع المعاملة في الدفاع المدني ("" = لم تُرفع)
  cdRef: string; cdNote: string;
  cdAckAt: string;       // آخر تأكيد للتذكير (الموعد التالي بعده بـ CD_REMIND_DAYS)
  periodicVisits: boolean; // false = عقد معاملة فقط: لا تُجدول له زيارات دورية (داخلي، لا يُطبع)
  installmentsTotal: number; // خطة الدفعات: عددها (0 = بلا خطة)
  /** الدفعات المغطّاة بما سُدِّد (محسوبة: المسدَّد ÷ المستحق × العدد، للقراءة فقط) */
  installmentsPaid: number;
  /** null = العقد لم يُعتمد بعد (لا مستحق له) */
  balance: Balance | null;
};
export const DEFAULT_TRACKING: Tracking = { paymentStatus: "unpaid", paymentNote: "", state: "active", remindOn: "", cdFiledAt: "", cdRef: "", cdNote: "", cdAckAt: "", periodicVisits: true, installmentsTotal: 0, installmentsPaid: 0, balance: null };
export const INSTALLMENTS_MAX = 120;

/** تقسيم مبلغ شامل الضريبة إلى صافٍ وضريبة بالهللة، كما يفعل Trigger القاعدة (invoices_vat_split): net + vat = gross دائماً */
export function splitGross(gross: number, vatRate: number): { net: number; vat: number } {
  const g = Math.round(gross * 100);                               // بالهللات
  const net = Math.round((g * 100) / (100 + vatRate));             // round(amount × 100 ÷ (100 + rate), 2) بالهللات
  return { net: net / 100, vat: (g - net) / 100 };
}
/** المستحق شامل الضريبة لقيمة بلا ضريبة (العقد): round(value × (1 + rate/100), 2) كما في contract_balances */
export const billableOf = (valueNet: number, vatRate: number) => Math.round((Math.round(valueNet * 100) * (100 + vatRate)) / 100) / 100;

/** «3 دفعات» بصيغة عربية سليمة */
export function installmentsPhrase(n: number): string {
  return n === 1 ? "دفعة واحدة" : n === 2 ? "دفعتان" : n >= 3 && n <= 10 ? `${n} دفعات` : `${n} دفعة`;
}
export const CD_REMIND_DAYS = 5;

/* ---------------- حالة عرض السعر ---------------- */
export const QUOTE_STATUSES = ["prepared", "sent", "approved", "executed", "rejected"] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];
export const QUOTE_LABEL: Record<QuoteStatus, string> = {
  prepared: "معدّ (لم يُرسل)", sent: "تم إرساله للعميل", approved: "تم التعميد", executed: "تم التنفيذ", rejected: "مرفوض",
};
export const isQuoteStatus = (v: unknown): v is QuoteStatus => (QUOTE_STATUSES as readonly string[]).includes(String(v));
/** التعميد والتنفيذ كلاهما قبول للعرض؛ التنفيذ مرحلة بعد التعميد ولا يُسقط العرض من النسبة */
export function quoteApprovalRate(counts: Record<QuoteStatus, { count: number }>): number | null {
  const accepted = counts.approved.count + counts.executed.count;
  const answered = counts.sent.count + accepted + counts.rejected.count;
  return answered > 0 ? accepted / answered : null;
}
/** حالة دفع عرض السعر: محسوبة من السجل المالي كالعقد (ترحيل 058) */
export const QUOTE_PAYMENTS = ["paid", "partial", "unpaid"] as const;
export type QuotePayment = PaymentStatus;
export const QUOTE_PAYMENT_LABEL: Record<QuotePayment, string> = { paid: "تم الدفع", partial: "مدفوع جزئياً", unpaid: "لم يتم الدفع" };
export const isQuotePayment = (v: unknown): v is QuotePayment => (QUOTE_PAYMENTS as readonly string[]).includes(String(v));
export type QuoteTracking = {
  status: QuoteStatus; note: string; contractRootId: string; statusChangedAt: string | null; executedAt: string | null;
  /** محسوبة من السجل المالي (للقراءة فقط) */
  payment: QuotePayment; balance: Balance | null;
};
export const DEFAULT_QUOTE_TRACKING: QuoteTracking = { status: "prepared", payment: "unpaid", note: "", contractRootId: "", statusChangedAt: null, executedAt: null, balance: null };

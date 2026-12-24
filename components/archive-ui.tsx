import type { DocState, RevisionRow } from "@/lib/archive";
import type { CommissionLine } from "@/lib/agents";
import { PAYMENT_LABEL, QUOTE_LABEL, QUOTE_PAYMENT_LABEL, STATE_LABEL, type ContractState, type PaymentStatus, type QuotePayment, type QuoteStatus } from "@/lib/tracking-labels";

// عناصر عرض مشتركة بين صفحات الأرشيف والمناديب ولوحة المعلومات (بلا حالة، تعمل على الخادم)
// الألوان من app/brand.css: سماوي الشركة للإجراء الأساسي، ونيلي الختم للروابط.

export const TYPE_LABEL = { contract: "عقد صيانة", quote: "عرض سعر" } as const;

const ok = "bg-[var(--status-success-bg)] text-[var(--status-success-fg)] ring-[var(--status-success-border)]";
const wait = "bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] ring-[var(--status-warning-border)]";
const bad = "bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] ring-[var(--status-danger-border)]";
const idle = "bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)] ring-[var(--status-neutral-border)]";

const STATE: Record<DocState, [string, string]> = {
  official: ["معتمد", ok],
  draft: ["مسودة", idle],
  revising: ["مراجعة قيد التحرير", wait],
};
const REV_STATUS: Record<RevisionRow["status"], [string, string]> = {
  confirmed: ["الحالية", ok],
  draft: ["مسودة", idle],
  superseded: ["نسخة قديمة", idle],
};
const COMMISSION: Record<CommissionLine["state"], [string, string]> = {
  none: ["بدون عمولة", "bg-slate-100 text-slate-600 ring-slate-200"],
  pending_contract: ["متوقعة (العقد لم يُعتمد)", idle],
  unpaid: ["محفوظة للمندوب", wait],
  partial: ["مُسلَّمة جزئياً", wait],
  paid: ["مُسلَّمة بالكامل", ok],
  overpaid: ["زيادة مدفوعة", bad],
};

const PAY_STYLE: Record<PaymentStatus, string> = {
  paid: ok,
  partial: wait,
  unpaid: bad,
};
const CSTATE_STYLE: Record<ContractState, string> = {
  active: ok,
  pending: wait,
  cancelled: bad,
};

const QUOTE_STYLE: Record<QuoteStatus, string> = {
  prepared: idle,
  sent: wait,
  approved: ok,
  executed: ok,
  rejected: bad,
};
const QUOTE_PAY_STYLE: Record<QuotePayment, string> = { paid: ok, partial: wait, unpaid: bad };

const chip = "inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset";

export const StateBadge = ({ state }: { state: DocState }) => <span className={`${chip} ${STATE[state][1]}`}>{STATE[state][0]}</span>;
export const RevisionBadge = ({ status }: { status: RevisionRow["status"] }) => <span className={`${chip} ${REV_STATUS[status][1]}`}>{REV_STATUS[status][0]}</span>;
export const CommissionBadge = ({ state }: { state: CommissionLine["state"] }) => <span className={`${chip} ${COMMISSION[state][1]}`}>{COMMISSION[state][0]}</span>;
export const PaymentBadge = ({ status }: { status: PaymentStatus }) => <span title="حالة السداد" className={`${chip} ${PAY_STYLE[status]}`}>{PAYMENT_LABEL[status]}</span>;
export const ContractStateBadge = ({ state }: { state: ContractState }) => <span title="حالة العقد" className={`${chip} ${CSTATE_STYLE[state]}`}>{STATE_LABEL[state]}</span>;
export const QuoteStatusBadge = ({ status }: { status: QuoteStatus }) => <span title="حالة العرض" className={`${chip} ${QUOTE_STYLE[status]}`}>{QUOTE_LABEL[status]}</span>;
export const QuotePaymentBadge = ({ status }: { status: QuotePayment }) => <span title="حالة الدفع" className={`${chip} ${QUOTE_PAY_STYLE[status]}`}>{QUOTE_PAYMENT_LABEL[status]}</span>;
export const TypeChip = ({ type }: { type: "contract" | "quote" }) => <span className={`${chip} bg-card text-foreground ring-border`}>{TYPE_LABEL[type]}</span>;

const blankPattern = /^[-–—_.\s]+$/;
export function MissingValue() {
  return <span className="text-xs text-slate-400">غير مسجل</span>;
}
export function textOrMissing(value: string | number | null | undefined) {
  const text = value == null ? "" : String(value).trim();
  if (!text || blankPattern.test(text)) return <MissingValue />;
  return text;
}

const focus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-indigo)]";
/** أزرار/روابط بنمط موحّد مع حلقة تركيز ظاهرة للوحة المفاتيح */
export const btn = {
  primary: `inline-flex min-h-10 items-center justify-center rounded-md bg-[var(--brand)] px-3 py-1.5 text-sm font-bold text-white hover:bg-[var(--brand-hover)] disabled:opacity-50 press-feedback ${focus}`,
  secondary: `inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--brand-border)] bg-card px-3 py-1.5 text-sm font-semibold text-[var(--brand-ink)] hover:bg-[var(--brand-soft)] disabled:opacity-50 press-feedback ${focus}`,
  quiet: `inline-flex min-h-8 items-center justify-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1 text-xs font-semibold text-[#475569] hover:bg-[#F0F9FF] disabled:opacity-50 press-feedback ${focus}`,
  danger: `inline-flex items-center justify-center rounded-md border border-red-200 bg-card px-2.5 py-1 text-xs font-semibold text-red-800 hover:bg-red-50 disabled:opacity-50 press-feedback ${focus}`,
  link: `text-sm font-semibold text-[var(--brand-indigo)] underline-offset-2 hover:underline press-feedback ${focus}`,
};
export const ui = {
  field: `h-10 w-full rounded-md border border-[var(--brand-border)] bg-card px-3 text-sm ${focus}`,
  label: "mb-1 block text-xs font-semibold text-[var(--brand-muted)]",
  card: "rounded-lg border border-[var(--brand-border)] bg-card",
};

export const fmtDateTime = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { timeZone: "Asia/Riyadh", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "—";

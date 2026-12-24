"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText, Loader2, Pencil, Receipt, ReceiptText, Trash2, Wallet } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChoiceSelect } from "@/components/ui/choice-select";
import { fieldClassName } from "@/components/ui/field";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import type { Invoice, Ledger, LedgerPayment } from "@/lib/ledger";
import { TransferDialog } from "./account-dialogs";
import { claimLabel, INVOICE_STATUS as STATUS } from "@/lib/ledger-labels";
import { FinancialClaimDialog, openClaimPdf } from "./financial-claim-dialog";

/* السجل المالي للعقد: المطالبات (فواتير العميل) وسجل التحصيلات، والمتبقي محسوب من الخادم */

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ العملية");
  return json;
}

const METHODS = ["تحويل بنكي", "نقداً", "شبكة (مدى)", "شيك"];
/** المبالغ بأرقام متساوية العرض فتصطف رأسياً، والريال بخط أصغر بعدها */
const Amount = ({ n, className }: { n: number; className?: string }) => (
  <span className={cn("whitespace-nowrap", className)}><bdi dir="ltr" className="font-mono tabular-nums">{money(n)}</bdi> <span className="text-xs font-normal text-muted-foreground">⃁</span></span>
);
const row = "flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 cursor-default";
const dateOnly = (iso: string) => slashDate(iso.slice(0, 10));

function Empty({ icon: Icon, text }: { icon: typeof Wallet; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl bg-secondary/30 px-4 py-8 text-center">
      <Icon aria-hidden="true" className="size-12 text-muted-foreground/30" strokeWidth={1.5} />
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

/** canEdit/canDelete: تصحيح أو حذف مطالبة أو تحصيل مسجّل (صلاحيتا payments.edit وpayments.delete) */
/** accounts: الأشخاص في الحسابات الجارية (لتحويل المطالبة إلى شخص، ولـ«استلمها شخص» عند التحصيل)، والشخص الذي يتبعه العميل */
export function FinancialLedgerPanel({ rootId, ledger, today, canManage, canEdit = false, canDelete = false, accounts = null }: {
  rootId: string; ledger: Ledger; today: string; canManage: boolean; canEdit?: boolean; canDelete?: boolean;
  accounts?: { parties: { id: string; name: string }[]; clientPartyId: string | null } | null;
}) {
  const router = useRouter();
  const [newInvoice, setNewInvoice] = useState(false);
  const [paying, setPaying] = useState<Invoice | null>(null);
  const [editInv, setEditInv] = useState<Invoice | null>(null);
  const [editPay, setEditPay] = useState<LedgerPayment | null>(null);
  const [transfer, setTransfer] = useState<Invoice | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const labelOf = (number: number | null) => {
    const inv = ledger.invoices.find((i) => i.number === number);
    return inv ? claimLabel(inv.number, inv.issuedAt) : `#${number}`;
  };
  async function pdf(inv: Invoice) {
    const win = window.open("", "_blank");
    setBusyId(inv.id);
    try { await openClaimPdf(`/api/invoices/${inv.id}/pdf?mode=full`, win); }
    catch (x) { toast.error((x as Error).message, { duration: 6000 }); }
    finally { setBusyId(null); }
  }

  async function remove(url: string, id: string, label: string) {
    if (!window.confirm(`حذف ${label}؟`)) return;
    setBusyId(id);
    try { await call(url, "DELETE"); toast.success("تم الحذف"); router.refresh(); }
    catch (x) { toast.error((x as Error).message); }
    finally { setBusyId(null); }
  }

  const summary = [
    { label: "إجمالي المطالبات", value: ledger.invoiced, tone: "" },
    { label: "المحصّل", value: ledger.collected, tone: "text-green-700 dark:text-green-400" },
    { label: "المتبقي", value: ledger.outstanding, tone: ledger.outstanding > 0.004 ? "text-amber-700 dark:text-amber-400" : "" },
  ];

  return (
    <section aria-labelledby="ledger-h" className="space-y-5 rounded-3xl border border-white/20 bg-white/60 p-6 shadow-sm backdrop-blur-xl dark:bg-black/60">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="ledger-h" className="text-lg font-bold">السجل المالي للعقد</h2>
        {canManage && (
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setNewInvoice(true)}>
            <ReceiptText data-icon="inline-start" />إصدار مطالبة مالية
          </Button>
        )}
      </div>

      {/* الخلاصة: ثلاث خانات بأرقام مصطفّة */}
      <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-2xl bg-border/50 text-center">
        {summary.map((s) => (
          <div key={s.label} className="bg-white/80 px-2 py-3 dark:bg-black/40">
            <dt className="text-xs text-muted-foreground">{s.label}</dt>
            <dd className={cn("mt-1 text-base font-bold", s.tone)}><Amount n={s.value} /></dd>
          </div>
        ))}
      </dl>

      <div>
        <h3 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">المطالبات المستحقة <span className="tabular-nums">({ledger.invoices.length})</span></h3>
        {ledger.invoices.length === 0 ? <Empty icon={Receipt} text="لا توجد مطالبات على هذا العقد بعد" /> : (
          <ul className="divide-y divide-black/5 overflow-hidden rounded-2xl bg-white/70 ring-1 ring-black/5 dark:bg-black/30">
            {ledger.invoices.map((inv) => (
              <li key={inv.id} className={row}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <bdi dir="ltr" className="font-mono text-sm font-semibold tabular-nums">{claimLabel(inv.number, inv.issuedAt)}</bdi>
                    <span className={cn("rounded-full px-3 py-1 text-xs font-medium", STATUS[inv.status][1])}>{STATUS[inv.status][0]}</span>
                  </p>
                  {inv.quoteSerial && <p className="mt-1 text-sm">عن عرض السعر <bdi dir="ltr" className="font-mono">{inv.quoteSerial}</bdi></p>}
                  {inv.description && <p className="mt-1 truncate text-sm">{inv.description}</p>}
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    صدرت <bdi dir="ltr" className="tabular-nums">{dateOnly(inv.issuedAt)}</bdi>
                    {inv.dueDate && <> · تستحق <bdi dir="ltr" className="tabular-nums">{slashDate(inv.dueDate)}</bdi></>}
                  </p>
                </div>
                <div className="shrink-0 text-end">
                  <Amount n={inv.amount} className="text-sm font-bold" />
                  {inv.status !== "paid" && inv.paid > 0 && <p className="text-xs text-muted-foreground">المتبقي <Amount n={inv.remaining} /></p>}
                </div>
                {(canManage || canEdit || canDelete) && (
                  <div className="flex shrink-0 items-center gap-1">
                    {/* خطاب المطالبة (PDF) لكل مطالبة، ومنها ما صدر قبل هذه الميزة */}
                    <button type="button" aria-label={`خطاب المطالبة ${claimLabel(inv.number, inv.issuedAt)}`} title="خطاب المطالبة (PDF)" disabled={busyId === inv.id} onClick={() => void pdf(inv)}
                      className="press-feedback flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50">
                      {busyId === inv.id ? <Loader2 className="size-4 animate-spin" /> : <FileText className="size-4" />}
                    </button>
                    {canEdit && (
                      <button type="button" aria-label={`تعديل المطالبة ${claimLabel(inv.number, inv.issuedAt)}`} title="تعديل" onClick={() => setEditInv(inv)}
                        className="press-feedback flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-sky-50 hover:text-sky-700"><Pencil className="size-4" /></button>
                    )}
                    {accounts && inv.remaining > 0.004 && (
                      <button type="button" onClick={() => setTransfer(inv)} title="لشخص استلم المبلغ من العميل"
                        className="press-feedback min-h-9 rounded-full bg-sky-50 px-3 text-xs font-semibold text-sky-700 hover:bg-sky-100">تحويل لشخص</button>
                    )}
                    {canManage && inv.remaining > 0.004 && (
                      <button type="button" onClick={() => setPaying(inv)} className="press-feedback min-h-9 rounded-full bg-green-50 px-3 text-xs font-semibold text-green-700 hover:bg-green-100 dark:bg-green-900/30 dark:text-green-400">تحصيل</button>
                    )}
                    {canDelete && inv.paid <= 0.004 && (
                      <button type="button" aria-label={`حذف المطالبة ${claimLabel(inv.number, inv.issuedAt)}`} disabled={busyId === inv.id} onClick={() => void remove(`/api/invoices/${inv.id}`, inv.id, `المطالبة ${claimLabel(inv.number, inv.issuedAt)}`)}
                        className="press-feedback flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-red-50 hover:text-red-600 disabled:opacity-50"><Trash2 className="size-4" /></button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h3 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">سجل التحصيلات <span className="tabular-nums">({ledger.payments.length})</span></h3>
        {ledger.payments.length === 0 ? <Empty icon={Wallet} text="لا توجد حركات مالية مسجلة حتى الآن" /> : (
          <ul className="divide-y divide-black/5 overflow-hidden rounded-2xl bg-white/70 ring-1 ring-black/5 dark:bg-black/30">
            {ledger.payments.map((p) => (
              <li key={p.id} className={row}>
                <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-600 dark:bg-green-900/30 dark:text-green-400"><Wallet className="size-4" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {p.invoiceNumber != null && <>على المطالبة <bdi dir="ltr" className="font-mono tabular-nums">{labelOf(p.invoiceNumber)}</bdi></>}
                    {p.method && <span className="text-muted-foreground"> · {p.method}</span>}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    <bdi dir="ltr" className="tabular-nums">{dateOnly(p.paidAt)}</bdi>
                    {p.reference && <> · مرجع <bdi dir="ltr" className="font-mono">{p.reference}</bdi></>}
                    {p.receivedBy && <> · استلمه {p.receivedBy}</>}
                  </p>
                </div>
                <Amount n={p.amount} className="shrink-0 text-sm font-bold text-green-700 dark:text-green-400" />
                {canEdit && (
                  <button type="button" aria-label="تعديل التحصيل" title="تعديل" onClick={() => setEditPay(p)}
                    className="press-feedback flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-sky-50 hover:text-sky-700"><Pencil className="size-4" /></button>
                )}
                {canDelete && (
                  <button type="button" aria-label="حذف التحصيل" disabled={busyId === p.id} onClick={() => void remove(`/api/payments/${p.id}`, p.id, "هذا التحصيل")}
                    className="press-feedback flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-red-50 hover:text-red-600 disabled:opacity-50"><Trash2 className="size-4" /></button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {newInvoice && <FinancialClaimDialog from={{ type: "contract", rootId }} onClose={() => setNewInvoice(false)} />}
      {paying && <PaymentDialog invoice={paying} today={today} collectors={accounts?.parties} onClose={() => setPaying(null)} />}
      {transfer && accounts && <TransferDialog invoice={{ id: transfer.id, number: transfer.number, remaining: transfer.remaining, label: claimLabel(transfer.number, transfer.issuedAt) }}
        parties={accounts.parties} defaultPartyId={accounts.clientPartyId} today={today} onClose={() => setTransfer(null)} onSaved={() => { setTransfer(null); router.refresh(); }} />}
      {editInv && <InvoiceEditDialog invoice={editInv} onClose={() => setEditInv(null)} />}
      {editPay && <PaymentDialog payment={editPay} invoice={ledger.invoices.find((i) => i.id === editPay.invoiceId) ?? null} today={today} onClose={() => setEditPay(null)} />}
    </section>
  );
}

/** حقل المبلغ الكبير في وسط النافذة */
function BigAmount({ id, value, onChange, label }: { id: string; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className="flex flex-col items-center">
      <label htmlFor={id} className="mb-2 text-sm font-medium text-muted-foreground">{label}</label>
      <div className="relative w-full max-w-xs">
        <input id={id} required type="number" min={0.01} step="0.01" inputMode="decimal" dir="ltr" placeholder="0.00" autoFocus
          className="min-h-16 w-full rounded-2xl border border-border/50 bg-muted/30 px-12 text-center font-mono text-3xl font-bold tabular-nums outline-none focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary/30"
          value={value} onChange={(e) => onChange(e.target.value)} />
        <span aria-hidden="true" className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 text-xl text-muted-foreground">⃁</span>
      </div>
    </div>
  );
}

function FormDialog({ title, description, busy, err, submitLabel, onClose, onSubmit, children }: {
  title: string; description: string; busy: boolean; err: string | null; submitLabel: string; onClose: () => void; onSubmit: () => void; children: React.ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent dir="rtl" className="max-h-[90dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md" closeDisabled={busy}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-xl font-bold">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
          <DialogBody className="flex flex-col gap-5 px-6 pb-2">
            {children}
            {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          </DialogBody>
          <div className="px-6 pt-4 pb-6">
            <Button type="submit" size="lg" disabled={busy} className="h-11 w-full rounded-lg bg-slate-900 text-base font-semibold text-white hover:bg-slate-800 focus-visible:ring-slate-900/30">
              {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy ? "جارٍ الحفظ…" : submitLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** تسجيل تحصيل على مطالبة، أو تعديل تحصيل مسجّل (payment) */
function PaymentDialog({ invoice, payment, today, collectors, onClose }: { invoice: Invoice | null; payment?: LedgerPayment; today: string; collectors?: { id: string; name: string }[]; onClose: () => void }) {
  const [collector, setCollector] = useState("");
  const router = useRouter();
  const [amount, setAmount] = useState((payment?.amount ?? invoice?.remaining ?? 0).toFixed(2));
  const [method, setMethod] = useState(payment?.method || METHODS[0]);
  const [reference, setReference] = useState(payment?.reference ?? ""); const [paidAt, setPaidAt] = useState(payment ? payment.paidAt.slice(0, 10) : today);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function save() {
    setBusy(true); setErr(null);
    try {
      if (payment) await call(`/api/payments/${payment.id}`, "PATCH", { amount: Number(amount), method, reference, paidAt });
      else await call("/api/payments", "POST", { invoiceId: invoice!.id, amount: Number(amount), method, reference, paidAt, collectorPartyId: collector || null });
      toast.success(payment ? "عُدّل التحصيل" : "سُجّل التحصيل"); onClose(); router.refresh();
    }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  const room = invoice ? (payment ? invoice.remaining + payment.amount : invoice.remaining) : null;
  return (
    <FormDialog title={payment ? "تعديل التحصيل" : `تحصيل على الفاتورة #${invoice!.number}`}
      description={room != null && invoice ? `${payment ? "الحد الأقصى" : "المتبقي"} ${money(room)} ⃁ من ${money(invoice.amount)} ⃁` : "تحصيل مسجّل"}
      busy={busy} err={err} submitLabel={payment ? "حفظ التعديل" : "تسجيل التحصيل"} onClose={onClose} onSubmit={() => void save()}>
      <BigAmount id="pay-amount" label="المبلغ المحصّل" value={amount} onChange={setAmount} />
      <div className="grid grid-cols-2 gap-4">
        <div><label htmlFor="pay-method" className="mb-1.5 block text-sm font-medium">طريقة الدفع</label>
          <ChoiceSelect id="pay-method" value={method} onValueChange={setMethod} options={METHODS.map((m) => ({ value: m, label: m }))} /></div>
        <div><label htmlFor="pay-date" className="mb-1.5 block text-sm font-medium">التاريخ</label>
          <input id="pay-date" type="date" required className={fieldClassName} value={paidAt} onChange={(e) => setPaidAt(e.target.value)} /></div>
      </div>
      <div><label htmlFor="pay-ref" className="mb-1.5 block text-sm font-medium">رقم المرجع <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label>
        <input id="pay-ref" maxLength={100} dir="ltr" className={cn(fieldClassName, "text-right font-mono")} placeholder="رقم الحوالة أو الشيك" value={reference} onChange={(e) => setReference(e.target.value)} /></div>
      {/* موظف أو شخص استلم المبلغ من العميل: يصير عهدة عليه حتى يسلّمه */}
      {!payment && collectors && collectors.length > 0 && (
        <div><label htmlFor="pay-col" className="mb-1.5 block text-sm font-medium">استلمها</label>
          <select id="pay-col" className={fieldClassName} value={collector} onChange={(e) => setCollector(e.target.value)}>
            <option value="">الشركة مباشرة</option>
            {collectors.map((c) => <option key={c.id} value={c.id}>{c.name} (عهدة عليه حتى يسلّمها)</option>)}
          </select></div>
      )}
    </FormDialog>
  );
}

/** تصحيح مطالبة مسجلة: المبلغ (لا يقل عن المحصَّل) والبيان وتاريخ الاستحقاق */
function InvoiceEditDialog({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const router = useRouter();
  const [amount, setAmount] = useState(invoice.amount.toFixed(2));
  const [description, setDescription] = useState(invoice.description);
  const [dueDate, setDueDate] = useState(invoice.dueDate ?? "");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function save() {
    setBusy(true); setErr(null);
    try { await call(`/api/invoices/${invoice.id}`, "PATCH", { amount: Number(amount), description, dueDate: dueDate || null }); toast.success("عُدّلت المطالبة"); onClose(); router.refresh(); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  return (
    <FormDialog title={`تعديل المطالبة ${claimLabel(invoice.number, invoice.issuedAt)}`}
      description={invoice.paid > 0.004 ? `المحصَّل منها ${money(invoice.paid)} ⃁، فلا يقل المبلغ عنه.` : "يُحفظ التعديل في سجل العمليات."}
      busy={busy} err={err} submitLabel="حفظ التعديل" onClose={onClose} onSubmit={() => void save()}>
      <BigAmount id="inv-amount" label="مبلغ المطالبة" value={amount} onChange={setAmount} />
      <div><label htmlFor="inv-desc" className="mb-1.5 block text-sm font-medium">البيان <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label>
        <input id="inv-desc" maxLength={1000} className={fieldClassName} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
      <div><label htmlFor="inv-due" className="mb-1.5 block text-sm font-medium">آخر موعد للسداد</label>
        <input id="inv-due" type="date" required className={fieldClassName} value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></div>
    </FormDialog>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus, ReceiptText, Trash2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChoiceSelect } from "@/components/ui/choice-select";
import { fieldClassName } from "@/components/ui/field";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { KIND_BADGE, KIND_LABEL, type ExternalKind } from "@/lib/external-labels";
import type { ExternalTransaction } from "@/lib/external-transactions";

export type CostContact = { id: string; name: string; kind: ExternalKind };

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ العملية");
  return json;
}
const riyal = <span className="ms-1 text-xs font-normal text-muted-foreground">⃁</span>;

/**
 * التكاليف الخارجية للعقد: ما ورّده الموردون وأنجزه المتعاونون وتكلفته، بإجماليها.
 * داخلية (لمن يرى التكلفة)، ولا تدخل في العقد المطبوع.
 */
export function ExternalCosts({ rootId, transactions, contacts, today, tickets = [], className }: {
  rootId: string; transactions: ExternalTransaction[]; contacts: CostContact[]; today: string;
  /** بلاغات العقد وعميله لربط التعامل ببلاغ (اختياري) */
  tickets?: { id: string; label: string }[]; className?: string;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<ExternalTransaction | null>(null);
  const [busy, setBusy] = useState(false);
  const total = transactions.reduce((t, x) => t + x.amount, 0);

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try { await call(`/api/external-transactions/${deleting.id}`, "DELETE"); toast.success("حُذف التعامل"); setDeleting(null); router.refresh(); }
    catch (x) { toast.error((x as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <section aria-labelledby="xc-h" className={cn("space-y-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="xc-h" className="text-lg font-bold">
          التكاليف الخارجية
          <span className="ms-2 rounded-full bg-secondary px-2 py-0.5 align-middle text-xs font-normal text-muted-foreground">داخلي · لا يُطبع</span>
        </h2>
        <Button type="button" variant="ghost" onClick={() => setAdding(true)} disabled={contacts.length === 0}
          className="min-h-11 w-full rounded-xl bg-primary/10 px-4 font-medium text-primary hover:bg-primary/15 sm:w-auto sm:rounded-full sm:font-semibold">
          <Plus data-icon="inline-start" />إضافة تعامل جديد
        </Button>
      </div>

      {transactions.length === 0 ? (
        <p className="rounded-2xl bg-secondary/40 px-4 py-6 text-center text-sm text-muted-foreground">
          {contacts.length === 0 ? "لا توجد جهات خارجية بعد. أضف الموردين والمتعاونين من صفحة «الجهات الخارجية»." : "لا تعاملات خارجية على هذا العقد بعد."}
        </p>
      ) : (
        <>
          <ul className="divide-y divide-black/5 rounded-2xl bg-secondary/40">
            {transactions.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-3">
                <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-muted-foreground"><ReceiptText className="size-4" /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{t.description}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span className="truncate">{t.contactName}</span>
                    <span className={cn("rounded-full px-1.5 py-px text-[11px] font-semibold", KIND_BADGE[t.contactKind])}>{KIND_LABEL[t.contactKind]}</span>
                    <bdi dir="ltr" className="tabular-nums">{slashDate(t.date)}</bdi>
                    {t.ticketNumber != null && <span className="rounded-full bg-orange-50 px-1.5 py-px font-medium text-orange-700">بلاغ <bdi dir="ltr" className="tabular-nums">#{t.ticketNumber}</bdi></span>}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-bold tabular-nums"><bdi dir="ltr">{money(t.amount)}</bdi>{riyal}</span>
                <button type="button" aria-label={`حذف «${t.description}»`} onClick={() => setDeleting(t)}
                  className="press-feedback flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-red-50 hover:text-red-600">
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between rounded-2xl bg-white px-4 py-3 ring-1 ring-black/5" aria-live="polite">
            <span className="text-sm text-muted-foreground">إجمالي التكاليف الخارجية <span className="tabular-nums">({transactions.length})</span></span>
            <span className="text-lg font-bold tabular-nums"><bdi dir="ltr">{money(total)}</bdi>{riyal}</span>
          </div>
        </>
      )}

      {adding && <AddTransactionDialog rootId={rootId} contacts={contacts} today={today} tickets={tickets} onClose={() => setAdding(false)} />}

      <AlertDialog open={deleting !== null} onOpenChange={(o) => { if (!o && !busy) setDeleting(null); }}>
        <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
          <AlertDialogTitle className="text-lg font-bold">حذف التعامل؟</AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-muted-foreground">
            «{deleting?.description}» مع {deleting?.contactName} بمبلغ <bdi dir="ltr">{deleting ? money(deleting.amount) : ""}</bdi> ⃁. يُحذف من تكاليف العقد ومن سجل الجهة.
          </AlertDialogDescription>
          <div className="flex flex-col gap-2">
            <Button type="button" size="lg" disabled={busy} onClick={() => void remove()} className="min-h-11 w-full rounded-xl bg-red-600 text-base font-bold text-white hover:bg-red-700">{busy ? "جارٍ الحذف…" : "حذف"}</Button>
            <AlertDialogCancel asChild><Button type="button" variant="secondary" size="lg" className="min-h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></AlertDialogCancel>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function AddTransactionDialog({ rootId, contacts, today, tickets, onClose }: { rootId: string; contacts: CostContact[]; today: string; tickets: { id: string; label: string }[]; onClose: () => void }) {
  const router = useRouter();
  const [contactId, setContactId] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [ticketId, setTicketId] = useState("none");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const lbl = "mb-1.5 block text-sm font-medium";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!contactId) { setErr("اختر الجهة الخارجية"); return; }
    setBusy(true); setErr(null);
    try {
      await call("/api/external-transactions", "POST", { contractRootId: rootId, contactId, description, amount: Number(amount), date, ticketId: ticketId === "none" ? null : ticketId });
      toast.success("سُجّل التعامل"); onClose(); router.refresh();
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent dir="rtl" className="max-h-[90dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md" closeDisabled={busy}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-xl font-bold">تعامل خارجي جديد</DialogTitle>
          <DialogDescription>ما ورّده مورد أو أنجزه متعاون لهذا العقد، وتكلفته.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={save}>
          <DialogBody className="flex flex-col gap-4 px-6 pb-2">
            <div>
              <label htmlFor="xt-contact" className={lbl}>الجهة الخارجية</label>
              <ChoiceSelect id="xt-contact" value={contactId} placeholder="اختر المورد أو المتعاون" onValueChange={(v) => { setContactId(v); setErr(null); }}
                options={contacts.map((c) => ({ value: c.id, label: `${c.name} · ${KIND_LABEL[c.kind]}` }))} />
            </div>
            <div>
              <label htmlFor="xt-desc" className={lbl}>الوصف</label>
              <input id="xt-desc" required maxLength={200} className={fieldClassName} placeholder="مثال: توريد ماكينة، صيانة لوحة" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="xt-amount" className={lbl}>التكلفة</label>
                <div className="relative">
                  <input id="xt-amount" required type="number" min={0} step="0.01" inputMode="decimal" dir="ltr" placeholder="0.00"
                    className={cn(fieldClassName, "pe-8 text-right tabular-nums")} value={amount} onChange={(e) => setAmount(e.target.value)} />
                  <span aria-hidden="true" className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">⃁</span>
                </div>
              </div>
              <div>
                <label htmlFor="xt-date" className={lbl}>التاريخ</label>
                <input id="xt-date" required type="date" className={fieldClassName} value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
            </div>
            {tickets.length > 0 && (
              <div>
                <label htmlFor="xt-ticket" className={lbl}>البلاغ <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label>
                <ChoiceSelect id="xt-ticket" value={ticketId} onValueChange={setTicketId} options={[{ value: "none", label: "بلا بلاغ" }, ...tickets.map((t) => ({ value: t.id, label: t.label }))]} />
              </div>
            )}
            {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          </DialogBody>
          <div className="flex shrink-0 flex-col px-6 pt-4 pb-6">
            <Button type="submit" size="lg" disabled={busy} className="h-12 w-full rounded-full text-base font-bold">
              {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy ? "جارٍ الحفظ…" : "تسجيل التعامل"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** سجل تعاملات الجهة على العقود (في ملفها): يُجلب عند فتح الملف، لمن يرى التكلفة */
// يُركَّب لكل جهة بمفتاحها (key) فيبدأ فارغاً عند تغيّرها
export function ContactTransactions({ contactId }: { contactId: string }) {
  const [rows, setRows] = useState<ExternalTransaction[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    call(`/api/external-contacts/${contactId}/transactions`, "GET").then((r) => { if (live) setRows(r); }, (x) => { if (live) setErr((x as Error).message); });
    return () => { live = false; };
  }, [contactId]);
  const total = rows?.reduce((t, x) => t + x.amount, 0) ?? 0;
  return (
    <section>
      <h3 className="mt-6 mb-2 flex items-center justify-between gap-2 text-sm font-semibold">
        سجل التعاملات
        {rows && rows.length > 0 && <span className="text-xs font-medium text-muted-foreground">الإجمالي <bdi dir="ltr" className="font-bold tabular-nums text-foreground">{money(total)}</bdi> ⃁</span>}
      </h3>
      {err ? <p role="alert" className="text-sm text-red-700">{err}</p>
        : rows === null ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin" />جارٍ التحميل…</p>
        : rows.length === 0 ? <p className="text-sm text-muted-foreground">لا تعاملات مسجلة على العقود بعد.</p>
        : (
          <ul className="divide-y divide-black/5 rounded-xl bg-secondary/40">
            {rows.map((t) => (
              <li key={t.id} className="px-3 py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 text-sm font-semibold">{t.description}</p>
                  <span className="shrink-0 text-sm font-bold tabular-nums"><bdi dir="ltr">{money(t.amount)}</bdi> <span className="text-xs font-normal text-muted-foreground">⃁</span></span>
                </div>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <a href={`/documents/${t.contractDocId}`} className="font-medium text-primary hover:underline"><bdi dir="ltr">{t.contractSerial ?? "مسودة"}</bdi></a>
                  <span className="truncate">{t.clientName}</span>
                  <bdi dir="ltr" className="tabular-nums">{slashDate(t.date)}</bdi>
                </p>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}

"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Ellipsis, FileText, HandCoins, Pencil, Trash } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { fieldClassName } from "@/components/ui/field";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle,
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CommissionBadge, ContractStateBadge } from "@/components/archive-ui";
import type { CommissionLine, Payment } from "@/lib/agents";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ العملية");
  return json;
}
const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const slash = (d: string) => d.replaceAll("-", "/");
const toNum = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? undefined : Number(v));
const lbl = "mb-1.5 block text-sm font-medium";
const Err = ({ m }: { m: string | null }) => (m ? <p role="alert" className="text-sm text-red-700">{m}</p> : null);

type Agent = { id: string; name: string; phone: string; defaultPercent: number | null; active: boolean };

/* ---------- تعديل المندوب (والحذف في أسفل النافذة بخطوة تأكيد) ---------- */
export function AgentEditDialog({ agent, hasContracts }: { agent: Agent; hasContracts: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(agent.name);
  const [phone, setPhone] = useState(agent.phone);
  const [pct, setPct] = useState(agent.defaultPercent == null ? "" : String(agent.defaultPercent));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function reset(o: boolean) {
    if (busy) return;
    setOpen(o);
    if (o) { setName(agent.name); setPhone(agent.phone); setPct(agent.defaultPercent == null ? "" : String(agent.defaultPercent)); setConfirmDelete(false); setErr(null); }
  }
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await call(`/api/agents/${agent.id}`, "PATCH", { name, phone, defaultPercent: toNum(pct) ?? null }); setOpen(false); router.refresh(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  async function del() {
    setBusy(true); setErr(null);
    try { await call(`/api/agents/${agent.id}`, "DELETE"); router.push("/agents"); router.refresh(); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogTrigger asChild>
        <Button variant="ghost" className="flex h-10 items-center gap-2 rounded-xl border-0 bg-secondary/50 px-4 font-medium text-primary shadow-none transition-colors hover:bg-secondary hover:text-primary"><Pencil aria-hidden="true" className="size-4" />تعديل</Button>
      </DialogTrigger>
      <DialogContent dir="rtl" className="rounded-3xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">تعديل بيانات المندوب</DialogTitle>
          <DialogDescription>النسبة الافتراضية تُقترح للعقود الجديدة فقط، ولا تغيّر عمولات العقود الحالية.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex min-h-0 flex-1 flex-col gap-4">
          <DialogBody className="-mx-1 space-y-4 px-1 pb-1">
            <div><label className={lbl} htmlFor="ag-name">الاسم</label><input id="ag-name" required className={fieldClassName} value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={lbl} htmlFor="ag-phone">الجوال</label><input id="ag-phone" type="tel" inputMode="tel" dir="ltr" className={`${fieldClassName} text-right`} value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
              <div>
                <label className={lbl} htmlFor="ag-pct">النسبة الافتراضية</label>
                <div className="relative">
                  <input id="ag-pct" type="number" min={0} max={100} step="any" inputMode="decimal" dir="ltr" className={`${fieldClassName} pe-8 text-right tabular-nums`} value={pct} onChange={(e) => setPct(e.target.value)} />
                  <span aria-hidden="true" className="pointer-events-none absolute end-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
                </div>
              </div>
            </div>
            <Err m={err} />

            {/* المنطقة الخطرة: معزولة في الأسفل وتحتاج تأكيداً */}
            <div className="mt-2 border-t border-border/60 pt-4">
              {hasContracts ? (
                <p className="text-xs text-muted-foreground">لا يُحذف مندوب له عقود حفاظاً على سجل العمولات. أوقفه من مفتاح «نشط» ليختفي من القوائم.</p>
              ) : !confirmDelete ? (
                <button type="button" className="rounded-md text-sm font-semibold text-destructive hover:underline" onClick={() => setConfirmDelete(true)}>حذف المندوب…</button>
              ) : (
                <div role="alert" className="space-y-3 rounded-xl bg-red-50 p-3.5">
                  <p className="text-sm text-red-900">حذف «{agent.name}» نهائياً؟ لا يمكن التراجع.</p>
                  <div className="flex gap-2">
                    <Button type="button" disabled={busy} className="min-h-11 flex-1 rounded-xl bg-red-600 font-bold text-white hover:bg-red-700" onClick={() => void del()}>{busy ? "جارٍ الحذف…" : "حذف نهائياً"}</Button>
                    <Button type="button" variant="secondary" disabled={busy} className="min-h-11 flex-1 rounded-xl bg-white font-semibold" onClick={() => setConfirmDelete(false)}>تراجع</Button>
                  </div>
                </div>
              )}
            </div>
          </DialogBody>
          <DialogFooter className="sm:flex-col">
            <Button type="submit" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-bold">{busy && !confirmDelete ? "جارٍ الحفظ…" : "حفظ التعديلات"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- مفتاح «نشط»: يُحفظ فور تبديله كإعدادات iOS ---------- */
export function AgentActiveSwitch({ id, active, disabled }: { id: string; active: boolean; disabled?: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(active);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function toggle(next: boolean) {
    setOn(next); setBusy(true); setErr(null);
    try { await call(`/api/agents/${id}`, "PATCH", { active: next }); router.refresh(); }
    catch (x) { setOn(!next); setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <span className="flex flex-col items-end gap-1">
      <Switch id="agent-active" checked={on} disabled={disabled || busy} onCheckedChange={(v) => void toggle(v)} aria-describedby="agent-active-hint" />
      <Err m={err} />
    </span>
  );
}

/* ---------- بطاقة عقد في ملف المندوب ---------- */
export function AgentContractCard({ line: l, payments, manage, today }: { line: CommissionLine; payments: Payment[]; manage: boolean; today: string }) {
  const [payOpen, setPayOpen] = useState(false);
  const [deleting, setDeleting] = useState<Payment | null>(null);
  const canPay = manage && l.official && l.balance > 0.004;

  return (
    <article className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-bold leading-snug">
            <a href={`/documents/${l.docId}`} className="hover:underline">{l.clientName}</a>
          </h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
            <bdi dir="ltr" className="font-semibold tabular-nums text-foreground/80">{l.serialNumber ?? "مسودة"}</bdi>
            <span aria-hidden="true">·</span>
            <bdi dir="ltr" className="tabular-nums">{slash(l.date)}</bdi>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 [&>span]:rounded-full">
            <CommissionBadge state={l.state} />
            {l.contractState !== "active" && <ContractStateBadge state={l.contractState} />}
          </div>
        </div>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={`خيارات عقد ${l.serialNumber ?? l.clientName}`} className="press-feedback -me-2 -mt-2 flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-black/5 hover:text-foreground data-[state=open]:bg-black/5">
              <Ellipsis className="size-5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem asChild><a href={`/documents/${l.docId}`}><FileText />فتح العقد</a></DropdownMenuItem>
            {/* تسليم العمولة من البطاقة نفسها؛ يبقى ظاهراً معطّلاً بسببه إن لم يكن هناك ما يُسلَّم */}
            {manage && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={!canPay} onSelect={() => setPayOpen(true)}>
                  <HandCoins className="text-green-600!" />
                  <span>تسليم العمولة{!canPay && <span className="ms-1.5 text-xs text-muted-foreground">({l.official ? "لا رصيد متبقٍ" : "بعد اعتماد العقد"})</span>}</span>
                </DropdownMenuItem>
              </>
            )}
            {manage && payments.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>حذف دفعة خاطئة</DropdownMenuLabel>
                {payments.map((p) => (
                  <DropdownMenuItem key={p.id} variant="destructive" onSelect={() => setDeleting(p)}>
                    <Trash /><span>دفعة <bdi dir="ltr" className="tabular-nums">{fmt(p.amount)}</bdi> · <bdi dir="ltr" className="tabular-nums">{slash(p.paidOn)}</bdi></span>
                  </DropdownMenuItem>
                ))}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* المبالغ: قيمة العقد منفصلة بوضوح عن العمولة والمتبقي منها */}
      <dl className="mt-4 grid grid-cols-3 gap-px overflow-hidden rounded-xl bg-border/50 text-sm">
        <div className="bg-secondary/60 p-3">
          <dt className="text-xs text-muted-foreground">قيمة العقد</dt>
          <dd className="mt-0.5 font-medium"><bdi dir="ltr" className="tabular-nums">{fmt(l.base)}</bdi></dd>
        </div>
        <div className="bg-secondary/60 p-3">
          <dt className="text-xs text-muted-foreground">العمولة {l.fixedAmount != null ? "(مبلغ ثابت)" : <bdi dir="ltr">({l.percent}%)</bdi>}</dt>
          <dd className="mt-0.5 text-base font-bold text-primary"><bdi dir="ltr" className="tabular-nums">{fmt(l.amount)}</bdi></dd>
        </div>
        <div className={l.official && l.balance > 0.004 ? "bg-amber-50 p-3" : "bg-secondary/60 p-3"}>
          <dt className={`text-xs ${l.official && l.balance > 0.004 ? "text-amber-900/70" : "text-muted-foreground"}`}>المتبقي له</dt>
          <dd className={`mt-0.5 font-bold ${l.official && l.balance > 0.004 ? "text-amber-800" : ""}`}>{l.official ? <bdi dir="ltr" className="tabular-nums">{fmt(Math.max(0, l.balance))}</bdi> : "—"}</dd>
        </div>
      </dl>

      {!l.official ? (
        <p className="mt-3 text-sm text-muted-foreground">العمولة متوقعة فقط؛ يُسجَّل التسليم بعد اعتماد العقد.</p>
      ) : (
        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between gap-3">
            <h4 className="text-sm font-semibold text-muted-foreground">سجل التسليم</h4>
            {canPay && <Button type="button" variant="secondary" className="min-h-9 rounded-full px-3.5 text-sm font-semibold text-primary" onClick={() => setPayOpen(true)}><HandCoins data-icon="inline-start" />تسجيل تسليم</Button>}
          </div>
          {payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">لم يُسلَّم شيء بعد.</p>
          ) : (
            <ul className="divide-y divide-border/50">
              {payments.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
                  <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-green-500" />
                  <bdi dir="ltr" className="shrink-0 tabular-nums text-muted-foreground">{slash(p.paidOn)}</bdi>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{p.note}</span>
                  <span className="shrink-0 font-semibold"><bdi dir="ltr" className="tabular-nums">{fmt(p.amount)}</bdi> <span className="text-xs font-normal text-muted-foreground">⃁</span></span>
                </li>
              ))}
            </ul>
          )}
          {l.state === "overpaid" && <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">المُسلَّم أكبر من العمولة الحالية (تغيّرت قيمة العقد بعد التسليم). راجع الدفعات.</p>}
        </div>
      )}

      {canPay && <PaymentDialog open={payOpen} onOpenChange={setPayOpen} rootId={l.rootId} balance={l.balance} today={today} label={l.serialNumber ?? l.clientName} />}
      <DeletePaymentDialog payment={deleting} onClose={() => setDeleting(null)} />
    </article>
  );
}

function PaymentDialog({ open, onOpenChange, rootId, balance, today, label }: { open: boolean; onOpenChange: (o: boolean) => void; rootId: string; balance: number; today: string; label: string }) {
  const router = useRouter();
  const [amount, setAmount] = useState(balance.toFixed(2));
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function pay(amt: number | undefined) {
    setBusy(true); setErr(null);
    try { await call(`/api/commissions/${rootId}/payments`, "POST", { amount: amt, paidOn: date, note }); onOpenChange(false); setNote(""); router.refresh(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) { onOpenChange(o); if (o) { setAmount(balance.toFixed(2)); setDate(today); setErr(null); } } }}>
      <DialogContent dir="rtl" className="rounded-3xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">تسجيل تسليم عمولة</DialogTitle>
          <DialogDescription>عقد <bdi dir="ltr">{label}</bdi> · المتبقي <bdi dir="ltr" className="tabular-nums">{fmt(balance)}</bdi> ⃁</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => { e.preventDefault(); void pay(toNum(amount)); }} className="flex min-h-0 flex-1 flex-col gap-4">
          <DialogBody className="-mx-1 space-y-4 px-1 pb-1">
            <div className="grid grid-cols-2 gap-3">
              <div><label className={lbl} htmlFor={`pa-${rootId}`}>المبلغ المسلَّم</label><input id={`pa-${rootId}`} required type="number" min="0.01" step="0.01" inputMode="decimal" dir="ltr" className={`${fieldClassName} text-right tabular-nums`} value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
              <div><label className={lbl} htmlFor={`pd-${rootId}`}>تاريخ التسليم</label><input id={`pd-${rootId}`} required type="date" className={fieldClassName} value={date} onChange={(e) => setDate(e.target.value)} /></div>
            </div>
            <div><label className={lbl} htmlFor={`pn-${rootId}`}>ملاحظة <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label><input id={`pn-${rootId}`} maxLength={300} className={fieldClassName} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <Err m={err} />
          </DialogBody>
          <DialogFooter className="sm:flex-col">
            <Button type="submit" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-bold">{busy ? "جارٍ التسجيل…" : "تسجيل التسليم"}</Button>
            <Button type="button" variant="secondary" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-semibold" onClick={() => { setAmount(balance.toFixed(2)); void pay(balance); }}>تسليم الرصيد كاملاً</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeletePaymentDialog({ payment, onClose }: { payment: Payment | null; onClose: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function del() {
    if (!payment) return;
    setBusy(true); setErr(null);
    try { await call(`/api/commissions/payments/${payment.id}`, "DELETE"); onClose(); router.refresh(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <AlertDialog open={payment !== null} onOpenChange={(o) => { if (!o && !busy) { setErr(null); onClose(); } }}>
      <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
        <AlertDialogTitle className="text-lg font-bold">حذف الدفعة؟</AlertDialogTitle>
        <AlertDialogDescription className="text-sm text-muted-foreground">
          {payment && <>دفعة <bdi dir="ltr" className="tabular-nums">{fmt(payment.amount)}</bdi> ⃁ بتاريخ <bdi dir="ltr" className="tabular-nums">{slash(payment.paidOn)}</bdi>. </>}
          سيعود مبلغها إلى رصيد المندوب.
        </AlertDialogDescription>
        <Err m={err} />
        <div className="flex flex-col gap-2">
          <Button type="button" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl bg-red-600 text-base font-bold text-white hover:bg-red-700" onClick={() => void del()}>{busy ? "جارٍ الحذف…" : "حذف"}</Button>
          <AlertDialogCancel asChild><Button type="button" variant="secondary" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></AlertDialogCancel>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

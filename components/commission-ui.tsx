"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, X } from "lucide-react";
import { btn, ui } from "./archive-ui";
import { Button } from "./ui/button";
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { fieldClassName } from "./ui/field";
import { Select } from "./ui/select";

// نماذج المناديب والعمولات (تُستخدم في صفحات المناديب وصفحة العقد). كلها تنادي واجهات /api وتحدّث الصفحة بعدها.

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ العملية");
  return json;
}
const toNum = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? undefined : Number(v));
const Err = ({ m }: { m: string | null }) => (m ? <p role="alert" className="mt-2 text-sm text-red-700">{m}</p> : null);

/* ---------------- إضافة مندوب: زر رئيسي يفتح نافذة ---------------- */
export function AddAgentDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [pct, setPct] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await call("/api/agents", "POST", { name, phone, defaultPercent: toNum(pct) ?? null });
      setName(""); setPhone(""); setPct(""); setOpen(false); router.refresh();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  const lbl = "mb-1.5 block text-sm font-medium";
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) { setOpen(o); if (o) setErr(null); } }}>
      <DialogTrigger asChild>
        <Button size="action"><Plus data-icon="inline-start" />إضافة مندوب</Button>
      </DialogTrigger>
      <DialogContent dir="rtl" className="rounded-3xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">إضافة مندوب</DialogTitle>
          <DialogDescription>يظهر في قائمة المناديب عند إنشاء العقد، وتُحسب عمولته من عقوده المعتمدة.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col gap-4">
          <DialogBody className="-mx-1 space-y-4 px-1 pb-1">
            <div><label className={lbl} htmlFor="an">اسم المندوب</label><input id="an" required autoComplete="off" placeholder="مثال: أحمد محمد" className={fieldClassName} value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={lbl} htmlFor="ap">الجوال <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label><input id="ap" type="tel" inputMode="tel" dir="ltr" placeholder="05XXXXXXXX" className={`${fieldClassName} text-right`} value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
              <div>
                <label className={lbl} htmlFor="ad">نسبة العمولة <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label>
                <div className="relative">
                  <input id="ad" type="number" min={0} max={100} step="any" inputMode="decimal" dir="ltr" placeholder="15" className={`${fieldClassName} ps-3.5 pe-8 text-right tabular-nums`} value={pct} onChange={(e) => setPct(e.target.value)} />
                  <span aria-hidden="true" className="pointer-events-none absolute end-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
                </div>
              </div>
            </div>
            <Err m={err} />
          </DialogBody>
          <DialogFooter className="sm:flex-col">
            <Button type="submit" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-bold">{busy ? "جارٍ الإضافة…" : "إضافة المندوب"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- تسجيل تسليم عمولة ---------------- */
export function PaymentForm({ rootId, balance, today }: { rootId: string; balance: number; today: string }) {
  const router = useRouter();
  const [amount, setAmount] = useState(balance.toFixed(2)); const [date, setDate] = useState(today); const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function pay(amt: number | undefined) {
    setBusy(true); setErr(null);
    try { await call(`/api/commissions/${rootId}/payments`, "POST", { amount: amt, paidOn: date, note }); setNote(""); router.refresh(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); pay(toNum(amount)); }} className="grid gap-3 rounded-md bg-[var(--brand-soft)] p-3 sm:grid-cols-2 md:grid-cols-[1fr_1fr_2fr_auto_auto]">
      <div><label className={ui.label} htmlFor={`pa-${rootId}`}>المبلغ المسلَّم</label><input id={`pa-${rootId}`} required type="number" min="0.01" step="0.01" dir="ltr" className={ui.field} value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
      <div><label className={ui.label} htmlFor={`pd-${rootId}`}>تاريخ التسليم</label><input id={`pd-${rootId}`} required type="date" className={ui.field} value={date} onChange={(e) => setDate(e.target.value)} /></div>
      <div><label className={ui.label} htmlFor={`pn-${rootId}`}>ملاحظة (اختياري)</label><input id={`pn-${rootId}`} maxLength={300} className={ui.field} value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="flex items-end"><button type="submit" disabled={busy} className={btn.primary}>تسجيل التسليم</button></div>
      <div className="flex items-end"><button type="button" disabled={busy} className={btn.secondary} onClick={() => { setAmount(balance.toFixed(2)); pay(balance); }}>تسليم الرصيد كاملاً</button></div>
      <div className="sm:col-span-2 md:col-span-5"><Err m={err} /></div>
    </form>
  );
}

/* ---------------- قائمة الدفعات + حذف دفعة خاطئة ---------------- */
export function PaymentList({ payments }: { payments: { id: string; amount: number; paidOn: string; note: string }[] }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  if (!payments.length) return <p className="text-sm text-[var(--brand-muted)]">لم يُسلَّم شيء بعد: العمولة محفوظة للمندوب.</p>;
  async function del(id: string) {
    if (!window.confirm("حذف هذه الدفعة؟ سيعود مبلغها إلى رصيد المندوب.")) return;
    try { await call(`/api/commissions/payments/${id}`, "DELETE"); router.refresh(); } catch (x) { setErr((x as Error).message); }
  }
  return (
    <div>
      <ul className="divide-y divide-[var(--brand-border)] text-sm">
        {payments.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
            <span className="tabular-nums" dir="ltr">{p.paidOn.replaceAll("-", "/")}</span>
            <b className="tabular-nums" dir="ltr">{p.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}</b>
            <span className="text-[var(--brand-muted)]">{p.note}</span>
            <button type="button" className={`${btn.danger} ms-auto`} onClick={() => del(p.id)}>حذف</button>
          </li>
        ))}
      </ul>
      <Err m={err} />
    </div>
  );
}

/* ---------------- حقلا العمولة المترابطان: النسبة والمبلغ ---------------- */
export type Basis = "percentage" | "fixed";
export type CommissionValue = { basis: Basis; text: string };
const r2 = (n: number) => String(Math.round((n + Number.EPSILON) * 100) / 100);

/** القيمة الابتدائية من المحفوظ: المبلغ الثابت إن وُجد، وإلا النسبة */
export const commissionValue = (percent: number | null | undefined, fixed: number | null | undefined): CommissionValue =>
  fixed != null ? { basis: "fixed", text: String(fixed) } : { basis: "percentage", text: percent == null ? "" : String(percent) };
/** ما يُحفظ: الحقل الذي كتب فيه المستخدم آخراً (نسبة تتبع قيمة العقد، أو مبلغ ثابت) */
export const commissionBasis = (v: CommissionValue) => (v.basis === "fixed" ? { fixedAmount: toNum(v.text) } : { percent: toNum(v.text) });

/**
 * النسبة والمبلغ جنباً إلى جنب، كلٌّ منهما يُحسب من الآخر بقيمة العقد قبل الضريبة (base).
 * يُخزَّن الحقل المكتوب فقط ونصّه كما هو، ويُشتق الآخر عند العرض: فلا يتعارضان، ولا يُقرَّب ما يكتبه المستخدم أثناء الكتابة.
 */
export function CommissionFields({ id, base, value, onChange, disabled }: {
  id: string; base: number; value: CommissionValue; onChange: (v: CommissionValue) => void; disabled?: boolean;
}) {
  const n = toNum(value.text), linked = base > 0;
  const pct = value.basis === "percentage" ? value.text : n != null && linked ? r2((n / base) * 100) : "";
  const amt = value.basis === "fixed" ? value.text : n != null && linked ? r2((n * base) / 100) : "";
  const field = (key: Basis, label: string, suffix: string, text: string, placeholder: string, hint?: React.ReactNode) => (
    <div>
      <label className="mb-1.5 block text-sm font-medium" htmlFor={`${id}-${key}`}>{label}</label>
      <div className="relative">
        <input id={`${id}-${key}`} type="number" min={0} step="any" inputMode="decimal" dir="ltr" placeholder={placeholder} disabled={disabled}
          aria-describedby={`${id}-hint`} className={`${fieldClassName} ps-3.5 pe-9 text-right tabular-nums`}
          value={text} onChange={(e) => onChange({ basis: key, text: e.target.value })} />
        <span aria-hidden="true" className="pointer-events-none absolute end-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">{suffix}</span>
      </div>
      {hint}
    </div>
  );
  // التلميح تحت حقل النسبة مباشرة (يصف الحقلين معاً عبر aria-describedby)
  const hint = (
    <p id={`${id}-hint`} className="mt-1.5 text-xs text-muted-foreground" aria-live="polite">
      {!linked ? "أدخل قيمة العقد ليُحسب الحقل الآخر تلقائياً."
        : value.basis === "fixed" ? "تُحفظ مبلغاً ثابتاً لا يتغير بتغيّر قيمة العقد."
        : "تُحفظ نسبةً من قيمة العقد قبل الضريبة."}
    </p>
  );
  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
      {field("percentage", "النسبة (%)", "%", pct, "10", hint)}
      {field("fixed", "المبلغ (⃁)", "⃁", amt, "1500")}
    </div>
  );
}

/* ---------------- تعيين/تعديل المندوب والعمولة لعقد (حتى بعد اعتماده) ---------------- */
/** حقول عمودية: المندوب، ثم العمولة (نسبة ومبلغ مترابطان)، ثم الإجراءات بخط فاصل */
export function CommissionEditor({ rootId, agents, currentAgentId, currentPercent, currentFixed = null, base = 0, onSaved }: {
  rootId: string; agents: { id: string; name: string; defaultPercent: number | null; active: boolean }[]; currentAgentId: string;
  currentPercent: number | null; currentFixed?: number | null;
  base?: number;                // قيمة العقد قبل الضريبة: تربط النسبة بالمبلغ
  onSaved?: () => void;
}) {
  const router = useRouter();
  const [agentId, setAgentId] = useState(currentAgentId);
  const [value, setValue] = useState(() => commissionValue(currentPercent, currentFixed));
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);

  async function save(remove = false) {
    setBusy(true); setErr(null);
    try {
      const body = remove ? { agentId: "" } : { agentId, ...commissionBasis(value) };
      await call(`/api/commissions/${rootId}`, "PUT", body); onSaved?.(); router.refresh();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }} className="flex flex-col gap-5">
      <div>
        <label className="mb-1.5 block text-sm font-medium" htmlFor={`ag-${rootId}`}>اسم المندوب</label>
        <Select id={`ag-${rootId}`} required value={agentId}
          onChange={(e) => { setAgentId(e.target.value); const a = agents.find((x) => x.id === e.target.value); if (a?.defaultPercent != null && value.text === "") setValue({ basis: "percentage", text: String(a.defaultPercent) }); }}>
          <option value="">— اختر —</option>
          {agents.filter((a) => a.active || a.id === currentAgentId).map((a) => <option key={a.id} value={a.id}>{a.name}{a.active ? "" : " (موقوف)"}</option>)}
        </Select>
      </div>
      <fieldset>
        <legend className="mb-3 text-sm font-semibold">العمولة</legend>
        <CommissionFields id={`cm-${rootId}`} base={base} value={value} onChange={(v) => { setValue(v); setErr(null); }} />
      </fieldset>
      <Err m={err} />
      <div className="mt-2 flex items-center justify-between gap-3 border-t border-border/60 pt-4">
        {currentAgentId && (
          <Button type="button" variant="ghost" disabled={busy} className="rounded-full px-4 text-red-500 hover:bg-red-50 hover:text-red-600" onClick={() => save(true)}>إزالة المندوب</Button>
        )}
        <Button type="submit" disabled={busy || !agentId || value.text.trim() === ""} className="ms-auto rounded-full px-6 font-semibold">
          {busy ? "جارٍ الحفظ…" : currentAgentId ? "حفظ التعديل" : "تعيين المندوب"}
        </Button>
      </div>
    </form>
  );
}

/** زر «تعديل» في رأس بطاقة المندوب والعمولة (أو «تعيين مندوب» إن لم يوجد): يفتح المحرر في نافذة */
export function CommissionEditDialog(props: Omit<React.ComponentProps<typeof CommissionEditor>, "onSaved">) {
  const [open, setOpen] = useState(false);
  const assigned = !!props.currentAgentId;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" className="min-h-9 shrink-0 rounded-full px-4 text-sm font-semibold">
          {assigned ? <Pencil data-icon="inline-start" /> : <Plus data-icon="inline-start" />}{assigned ? "تعديل" : "تعيين مندوب"}
        </Button>
      </DialogTrigger>
      <DialogContent dir="rtl" showCloseButton={false} className="gap-0 rounded-2xl p-6 sm:max-w-md">
        <DialogClose asChild>
          <button type="button" className="absolute top-4 left-4 flex size-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary">
            <X aria-hidden="true" className="size-5" /><span className="sr-only">إغلاق</span>
          </button>
        </DialogClose>
        <DialogHeader className="mb-6 gap-1">
          <DialogTitle className="text-xl font-bold">{assigned ? "تعديل بيانات المندوب" : "تعيين مندوب للعقد"}</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">تُحسب العمولة من قيمة العقد قبل الضريبة.</DialogDescription>
        </DialogHeader>
        <DialogBody className="-mx-1 px-1 pb-1">
          <CommissionEditor {...props} onSaved={() => setOpen(false)} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

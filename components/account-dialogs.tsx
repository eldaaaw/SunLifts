"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { cn } from "cn";
import { Loader2 } from "lucide-react";
import { Button } from "./ui/button";
import { DialogBody } from "./ui/dialog";
import { Select } from "./ui/select";
import { Switch } from "./ui/switch";
import { fieldClassName } from "./ui/field";
import { DatePicker } from "./date-picker";
import { NumberField, PAmount, Shell, send } from "./payroll-dialogs";
import { money } from "@/lib/totals";
import { latinDigits, parseAmount, vatError } from "@/lib/vat";
import {
  KIND, MANUAL_HINT, MANUAL_KINDS, PAID_FOR_US_CATEGORIES, PARTY_ROLES,
  type Custody, type EntryKind, type Party, type PartyEntry, type PartyRole,
} from "@/lib/accounts-types";

const label = "mb-1.5 block text-sm font-semibold text-foreground";
const opt = <span className="font-normal text-muted-foreground">(اختياري)</span>;
export type Option = { id: string; name: string };

/** نافذة بنموذج: المحتوى ثم الخطأ ثم زر الحفظ */
function FormShell({ title, description, busy, err, submit, ok = true, onClose, onSubmit, children, wide, danger }: {
  title: string; description?: ReactNode; busy: boolean; err: string | null; submit: ReactNode; ok?: boolean; onClose: () => void;
  onSubmit: () => void; children: ReactNode; wide?: boolean; danger?: boolean;
}) {
  return (
    <Shell title={title} description={description} busy={busy} onClose={onClose} wide={wide}>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!busy && ok) onSubmit(); }}>
        <DialogBody className="flex flex-col gap-4 px-6 pb-2">
          {children}
          {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
        </DialogBody>
        <div className="px-6 pt-4 pb-6">
          <Button type="submit" disabled={busy || !ok} variant={danger ? "destructive" : "default"} className="h-11 w-full rounded-xl text-base font-semibold">
            {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{submit}
          </Button>
        </div>
      </form>
    </Shell>
  );
}
function useSubmit(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setErr(null);
    try { await fn(); toast.success(ok); onDone(); } catch (x) { setErr((x as Error).message); setBusy(false); }
  };
  return { busy, err, run };
}
const amountOk = (s: string) => { const n = parseAmount(s); return Number.isFinite(n) && n > 0; };
const Field = ({ id, title, children, hint }: { id: string; title: ReactNode; children: ReactNode; hint?: ReactNode }) => (
  <div><label htmlFor={id} className={label}>{title}</label>{children}{hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}</div>
);
const Note = ({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled: boolean }) => (
  <Field id="ac-note" title={<>ملاحظة {opt}</>}>
    <input id="ac-note" maxLength={500} disabled={disabled} className={fieldClassName} value={value} onChange={(e) => onChange(e.target.value)} />
  </Field>
);

/* ---------------- الشخص ---------------- */
export function PartyDialog({ party, employees, onClose, onSaved }: { party: Party | null; employees: Option[]; onClose: () => void; onSaved: (id: string) => void }) {
  const [name, setName] = useState(party?.name ?? "");
  const [phone, setPhone] = useState(party?.phone ?? "");
  const [role, setRole] = useState<PartyRole>(party?.role ?? "owner");
  const [employeeId, setEmployeeId] = useState(party?.employeeId ?? "");
  const [note, setNote] = useState(party?.note ?? "");
  const [active, setActive] = useState(party?.active ?? true);
  const { busy, err, run } = useSubmit(() => {});
  const pickEmployee = (id: string) => {
    setEmployeeId(id);
    const e = employees.find((x) => x.id === id);
    if (e) { if (!name.trim()) setName(e.name); setRole("employee"); }
  };
  return (
    <FormShell title={party ? "بيانات الشخص" : "شخص جديد"} description="مالك أو وسيط أو موظف أو أي شخص نتعامل معه بالمال: تحويل مطالبات، سلف، دفع عنّا، عهد."
      busy={busy} err={err} ok={!!name.trim()} submit={party ? "حفظ" : "إضافة"} onClose={onClose}
      onSubmit={() => void run(async () => {
        const body = { name, phone, role, employeeId: employeeId || null, note, active };
        const j = await send(party ? `/api/accounts/${party.id}` : "/api/accounts", party ? "PATCH" : "POST", body);
        onSaved(party?.id ?? j.id);
      }, party ? "حُفظت البيانات" : "أُضيف الشخص")}>
      {employees.length > 0 && (
        <Field id="pa-emp" title={<>موظف لدينا {opt}</>} hint="الربط بالرواتب يتيح خصم متبقي عهدته من راتبه، ويرى عهده في «راتبي».">
          <Select id="pa-emp" value={employeeId} disabled={busy} onChange={(e) => pickEmployee(e.target.value)}>
            <option value="">— ليس موظفاً في الرواتب —</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </Select>
        </Field>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id="pa-name" title="الاسم"><input id="pa-name" required maxLength={200} disabled={busy} autoFocus={!party} className={fieldClassName} value={name} onChange={(e) => setName(e.target.value)} placeholder="مثال: أبو فهد" /></Field>
        <Field id="pa-role" title="الصفة">
          <Select id="pa-role" value={role} disabled={busy} onChange={(e) => setRole(e.target.value as PartyRole)}>
            {PARTY_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </Select>
        </Field>
      </div>
      <Field id="pa-phone" title={<>الجوال {opt}</>}><input id="pa-phone" dir="ltr" inputMode="tel" maxLength={30} disabled={busy} className={cn(fieldClassName, "text-right")} value={phone} onChange={(e) => setPhone(latinDigits(e.target.value))} /></Field>
      <Field id="pa-note" title={<>ملاحظة {opt}</>}><input id="pa-note" maxLength={500} disabled={busy} className={fieldClassName} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {party && (
        <label className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 px-4 py-3 text-sm font-medium">
          <span>نشط <span className="block text-xs font-normal text-muted-foreground">الموقوف لا يظهر في قوائم الاختيار، وتبقى حركاته.</span></span>
          <Switch checked={active} onCheckedChange={setActive} disabled={busy} aria-label="نشط" />
        </label>
      )}
    </FormShell>
  );
}

/* ---------------- حركة على الحساب (أو تعديل حركة) ---------------- */
export function EntryDialog({ partyId, partyName, editing, employees, today, onClose, onSaved }: {
  partyId: string; partyName: string; editing?: PartyEntry; employees: Option[]; today: string; onClose: () => void; onSaved: () => void;
}) {
  const ed = editing;
  const [kind, setKind] = useState<EntryKind>(ed?.kind ?? "received");
  const [amount, setAmount] = useState(ed ? ed.amount.toFixed(2) : "");
  const [date, setDate] = useState(ed?.date ?? today);
  const [category, setCategory] = useState(ed?.category ?? "");
  const [forEmployeeId, setForEmployeeId] = useState("");
  const [supplier, setSupplier] = useState(ed?.supplier ?? "");
  const [invoiceNumber, setInvoiceNumber] = useState(ed?.invoiceNumberText ?? "");
  const [note, setNote] = useState(ed?.note ?? "");
  const { busy, err, run } = useSubmit(onSaved);
  const sign = KIND[kind].sign;
  return (
    <FormShell title={ed ? `تعديل ${KIND[ed.kind].label}` : `حركة على حساب ${partyName}`}
      description={ed ? "يُحفظ التعديل في سجل العمليات." : MANUAL_HINT[kind]} busy={busy} err={err} ok={amountOk(amount) && !!date}
      submit={<>{ed ? "حفظ التعديل" : KIND[kind].label}{amountOk(amount) && <> · <bdi dir="ltr" className="tabular-nums">{money(parseAmount(amount))}</bdi></>}</>}
      onClose={onClose} wide
      onSubmit={() => void run(() => ed
        ? send(`/api/accounts/entries/${ed.id}`, "PATCH", { amount, date, category, supplier, invoiceNumber, note })
        : send(`/api/accounts/${partyId}/entries`, "POST", { kind, amount, date, category, forEmployeeId: forEmployeeId || null, note }),
      ed ? "عُدّلت الحركة" : `سُجّل «${KIND[kind].label}»`)}>
      {!ed && (
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="نوع الحركة">
          {MANUAL_KINDS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} disabled={busy} onClick={() => setKind(k)}
              className={cn("rounded-2xl px-3 py-2.5 text-start text-sm ring-1 ring-inset transition-colors",
                kind === k ? "bg-primary text-primary-foreground ring-primary" : "bg-white ring-border hover:bg-slate-50")}>
              <span className="block font-semibold">{KIND[k].label}</span>
              <span className={cn("block text-xs", kind === k ? "text-primary-foreground/80" : "text-muted-foreground")}>{KIND[k].sign > 0 ? "يزيد ما عليه لنا" : "يزيد ما له علينا"}</span>
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id="ac-amount" title="المبلغ"><NumberField id="ac-amount" value={amount} onChange={setAmount} disabled={busy} /></Field>
        <Field id="ac-date" title="التاريخ"><DatePicker id="ac-date" value={date} onChange={setDate} disabled={busy} /></Field>
      </div>
      {kind === "paid_for_us" && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field id="ac-cat" title="نوع المصروف">
            <input id="ac-cat" list="ac-cat-list" maxLength={100} disabled={busy} className={fieldClassName} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="رسوم إقامة" />
            <datalist id="ac-cat-list">{PAID_FOR_US_CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          {!ed && employees.length > 0 && (
            <Field id="ac-emp" title={<>عن الموظف {opt}</>}>
              <Select id="ac-emp" value={forEmployeeId} disabled={busy} onChange={(e) => setForEmployeeId(e.target.value)}>
                <option value="">—</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </Select>
            </Field>
          )}
        </div>
      )}
      {ed?.kind === "custody_invoice" && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field id="ac-sup" title="المورد"><input id="ac-sup" maxLength={200} disabled={busy} className={fieldClassName} value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>
          <Field id="ac-inv" title={<>رقم الفاتورة {opt}</>}><input id="ac-inv" dir="ltr" maxLength={60} disabled={busy} className={cn(fieldClassName, "text-right")} value={invoiceNumber} onChange={(e) => setInvoiceNumber(latinDigits(e.target.value))} /></Field>
        </div>
      )}
      <Note value={note} onChange={setNote} disabled={busy} />
      {!ed && <p className={cn("rounded-xl px-3 py-2 text-xs", sign > 0 ? "bg-amber-50 text-amber-800" : "bg-violet-50 text-violet-800")}>
        {sign > 0 ? `يُسجَّل على ${partyName} (عليه لنا).` : `يُسجَّل لصالح ${partyName} (له علينا).`}</p>}
    </FormShell>
  );
}

/* ---------------- العهدة ---------------- */
export function CustodyDialog({ partyId, partyName, custody, today, onClose, onSaved }: {
  partyId: string; partyName: string; custody?: Custody; today: string; onClose: () => void; onSaved: () => void;
}) {
  const [amount, setAmount] = useState("");
  const [issuedOn, setIssuedOn] = useState(today);
  const [dueOn, setDueOn] = useState(custody?.dueOn ?? "");
  const [purpose, setPurpose] = useState(custody?.purpose ?? "");
  const { busy, err, run } = useSubmit(onSaved);
  return (
    <FormShell title={custody ? `العهدة رقم ${custody.number}` : `صرف عهدة لـ${partyName}`}
      description={custody ? "الغرض وموعد التصفية." : "مبلغ يُصرف ليشتري به للعمل، ويصفّيه بالفواتير. المتبقي يُرجع نقداً أو يُخصم من راتبه أو من رصيده لدينا."}
      busy={busy} err={err} ok={custody ? true : amountOk(amount) && !!issuedOn} wide onClose={onClose}
      submit={custody ? "حفظ" : <>صرف العهدة{amountOk(amount) && <> · <bdi dir="ltr" className="tabular-nums">{money(parseAmount(amount))}</bdi></>}</>}
      onSubmit={() => void run(() => custody
        ? send(`/api/accounts/custodies/${custody.id}`, "PATCH", { purpose, dueOn: dueOn || null })
        : send(`/api/accounts/${partyId}/custodies`, "POST", { amount, issuedOn, dueOn: dueOn || null, purpose }),
      custody ? "حُفظت العهدة" : "صُرفت العهدة")}>
      {!custody && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field id="cu-amount" title="مبلغ العهدة"><NumberField id="cu-amount" value={amount} onChange={setAmount} disabled={busy} /></Field>
          <Field id="cu-issued" title="تاريخ الصرف"><DatePicker id="cu-issued" value={issuedOn} onChange={setIssuedOn} disabled={busy} /></Field>
        </div>
      )}
      <Field id="cu-due" title={<>موعد التصفية {opt}</>} hint="إذا فات الموعد ولم تُصفَّ، يصل تنبيه للمسؤول وللشخص نفسه.">
        <DatePicker id="cu-due" value={dueOn} onChange={setDueOn} disabled={busy} />
      </Field>
      <Field id="cu-purpose" title={<>الغرض {opt}</>}><input id="cu-purpose" maxLength={300} disabled={busy} className={fieldClassName} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="مثال: شراء قطع لمشروع برج زمزم" /></Field>
    </FormShell>
  );
}

export type CustodyActionKind = "topup" | "invoice" | "return" | "deduct" | "offset" | "payout";
export const CUSTODY_ACTIONS: Record<CustodyActionKind, { title: string; submit: string; ok: string }> = {
  invoice: { title: "فاتورة تصفية", submit: "تسجيل الفاتورة", ok: "سُجّلت الفاتورة على العهدة" },
  return: { title: "إرجاع نقدي", submit: "تسجيل الإرجاع", ok: "سُجّل الإرجاع" },
  deduct: { title: "خصم من الراتب", submit: "خصم من الراتب", ok: "سُجّل الخصم في الرواتب" },
  offset: { title: "خصم من رصيده لدينا", submit: "خصم من رصيده", ok: "خُصم من رصيده" },
  topup: { title: "زيادة العهدة", submit: "صرف الزيادة", ok: "زيدت العهدة" },
  payout: { title: "صرف الفرق له", submit: "صرف الفرق", ok: "صُرف الفرق له" },
};
/** حركة على عهدة: فاتورة، إرجاع، خصم من الراتب أو من رصيده، زيادة، صرف ما زاد له */
export function CustodyActionDialog({ custody, action, partyName, employeeName, available, today, canTax, onClose, onSaved }: {
  custody: Custody; action: CustodyActionKind; partyName: string; employeeName: string | null; available: number; today: string; canTax: boolean;
  onClose: () => void; onSaved: () => void;
}) {
  const def = action === "return" || action === "deduct" ? custody.remaining : action === "offset" ? Math.min(custody.remaining, available)
    : action === "payout" ? -custody.remaining : 0;
  const [amount, setAmount] = useState(def > 0 ? def.toFixed(2) : "");
  const [date, setDate] = useState(today);
  const [supplier, setSupplier] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [registerTax, setRegisterTax] = useState(false);
  const [vat, setVat] = useState("");
  const [note, setNote] = useState("");
  const { busy, err, run } = useSubmit(onSaved);
  const a = CUSTODY_ACTIONS[action];
  const max = action === "return" || action === "deduct" ? custody.remaining : action === "offset" ? Math.min(custody.remaining, available) : action === "payout" ? -custody.remaining : Infinity;
  const n = parseAmount(amount);
  const over = Number.isFinite(n) && n > max + 0.004;
  const vatErr = registerTax ? vatError(vat) ?? (vat ? null : "اكتب الرقم الضريبي للمورد") : null;
  const ok = amountOk(amount) && !over && !!date && (action !== "invoice" || (!!supplier.trim() && (!registerTax || (!vatErr && !!invoiceNumber.trim()))));
  const desc = {
    invoice: <>تُنقص متبقي العهدة رقم {custody.number} (المتبقي <PAmount n={custody.remaining} />).</>,
    return: <>{partyName} يُرجع نقداً من العهدة رقم {custody.number}.</>,
    deduct: <>يُسجَّل «خصم» في رواتب <b>{employeeName}</b> بنفس المبلغ، وملاحظته «تصفية عهدة رقم {custody.number}». يمكن خصم جزء الآن والباقي لاحقاً.</>,
    offset: <>يُقفل من العهدة مقابل ما له علينا خارج العهد (<PAmount n={available} />). الرصيد الصافي لا يتغير.</>,
    topup: <>مبلغ إضافي على العهدة رقم {custody.number}.</>,
    payout: <>صرف لـ{partyName} أكثر من العهدة بـ<PAmount n={-custody.remaining} />، فيُصرف له الفرق.</>,
  }[action];
  return (
    <FormShell title={`${a.title} · عهدة رقم ${custody.number}`} description={desc} busy={busy} err={err} ok={ok} wide onClose={onClose}
      submit={<>{a.submit}{amountOk(amount) && <> · <bdi dir="ltr" className="tabular-nums">{money(n)}</bdi></>}</>}
      onSubmit={() => void run(() => send(`/api/accounts/custodies/${custody.id}`, "POST",
        { action, amount, date, note, supplier, invoiceNumber, registerTax, supplierVat: vat }), a.ok)}>
      {action === "invoice" && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field id="ca-sup" title="المورد أو الجهة"><input id="ca-sup" maxLength={200} disabled={busy} autoFocus className={fieldClassName} value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>
          <Field id="ca-inv" title={registerTax ? "رقم الفاتورة" : <>رقم الفاتورة {opt}</>}><input id="ca-inv" dir="ltr" maxLength={60} disabled={busy} className={cn(fieldClassName, "text-right")} value={invoiceNumber} onChange={(e) => setInvoiceNumber(latinDigits(e.target.value))} /></Field>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id="ca-amount" title={action === "invoice" ? "مبلغ الفاتورة (شامل الضريبة)" : "المبلغ"}
          hint={over ? undefined : Number.isFinite(max) ? <>الحد <bdi dir="ltr" className="tabular-nums">{money(max)}</bdi></> : undefined}>
          <NumberField id="ca-amount" value={amount} onChange={setAmount} disabled={busy} invalid={over} />
          {over && <p className="mt-1 text-xs text-red-700">أكبر من الحد (<bdi dir="ltr">{money(max)}</bdi>)</p>}
        </Field>
        <Field id="ca-date" title="التاريخ"><DatePicker id="ca-date" value={date} onChange={setDate} disabled={busy} /></Field>
      </div>
      {action === "invoice" && canTax && (
        <div className="rounded-2xl bg-slate-50 p-4">
          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            <span>تسجيلها في الفواتير الضريبية أيضاً <span className="block text-xs font-normal text-muted-foreground">لفاتورة مورد مسجّل في الضريبة، فلا تُدخلها مرتين.</span></span>
            <Switch checked={registerTax} onCheckedChange={setRegisterTax} disabled={busy} aria-label="تسجيلها في الفواتير الضريبية" />
          </label>
          {registerTax && (
            <div className="mt-3">
              <label htmlFor="ca-vat" className={label}>الرقم الضريبي للمورد</label>
              <input id="ca-vat" dir="ltr" inputMode="numeric" maxLength={15} disabled={busy} aria-invalid={!!vat && !!vatErr} className={cn(fieldClassName, "text-right tabular-nums")}
                value={vat} onChange={(e) => setVat(latinDigits(e.target.value).replace(/\D/g, ""))} placeholder="3XXXXXXXXXXXXX3" />
              {vat && vatErr && <p className="mt-1 text-xs text-red-700">{vatErr}</p>}
              <p className="mt-1 text-xs text-muted-foreground">المبلغ قبل الضريبة يُحسب من الإجمالي ÷ 1.15.</p>
            </div>
          )}
        </div>
      )}
      <Note value={note} onChange={setNote} disabled={busy} />
    </FormShell>
  );
}

/* ---------------- تحويل مطالبة عميل إلى شخص ---------------- */
export function TransferDialog({ invoice, parties, defaultPartyId, today, onClose, onSaved }: {
  invoice: { id: string; number: number; remaining: number; label: string }; parties: Option[]; defaultPartyId: string | null; today: string;
  onClose: () => void; onSaved: () => void;
}) {
  const [partyId, setPartyId] = useState(defaultPartyId && parties.some((p) => p.id === defaultPartyId) ? defaultPartyId : "");
  const [amount, setAmount] = useState(invoice.remaining.toFixed(2));
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const { busy, err, run } = useSubmit(onSaved);
  const n = parseAmount(amount), over = Number.isFinite(n) && n > invoice.remaining + 0.004;
  const who = parties.find((p) => p.id === partyId)?.name;
  return (
    <FormShell title={`تحويل المطالبة ${invoice.label}`} wide busy={busy} err={err} ok={!!partyId && amountOk(amount) && !over && !!date} onClose={onClose}
      description="لشخص استلم المبلغ من العميل: تُسدَّد المطالبة عن العميل بـ«تحويل ذمة»، ويصير المبلغ على الشخص في حسابه الجاري. حذف الحركة من حسابه يُلغي التحويل."
      submit={<>تحويل{who ? ` إلى ${who}` : ""}{amountOk(amount) && <> · <bdi dir="ltr" className="tabular-nums">{money(n)}</bdi></>}</>}
      onSubmit={() => void run(() => send("/api/accounts/transfer", "POST", { invoiceId: invoice.id, partyId, amount, date, note }), `حُوّلت المطالبة إلى ${who}`)}>
      {parties.length === 0 ? <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">لا يوجد أشخاص في الحسابات الجارية بعد. أضفهم من «المالية ← الحسابات والعهد».</p> : (
        <Field id="tr-party" title="إلى">
          <Select id="tr-party" value={partyId} disabled={busy} onChange={(e) => setPartyId(e.target.value)}>
            <option value="" disabled>اختر الشخص</option>
            {parties.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === defaultPartyId ? " (العميل تابع له)" : ""}</option>)}
          </Select>
        </Field>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id="tr-amount" title="المبلغ" hint={<>المتبقي على المطالبة <bdi dir="ltr" className="tabular-nums">{money(invoice.remaining)}</bdi></>}>
          <NumberField id="tr-amount" value={amount} onChange={setAmount} disabled={busy} invalid={over} />
        </Field>
        <Field id="tr-date" title="التاريخ"><DatePicker id="tr-date" value={date} onChange={setDate} disabled={busy} /></Field>
      </div>
      <Note value={note} onChange={setNote} disabled={busy} />
    </FormShell>
  );
}

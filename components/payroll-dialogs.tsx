"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { cn } from "cn";
import { Loader2 } from "lucide-react";
import { Button } from "./ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Select } from "./ui/select";
import { Switch } from "./ui/switch";
import { fieldClassName } from "./ui/field";
import { DatePicker } from "./date-picker";
import { money, round2 } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { latinDigits, parseAmount } from "@/lib/vat";
import {
  ENTRY_LABEL, HOUR_OPTIONS, OT_DAYS, OT_HOURS, fmtHours, grossSalary, hourlyRate, monthLabel, overtimeAmount, parseHours,
  type Employee, type EntryKind, type PayrollEntry, type PayrollSettings, type SupportOption,
} from "@/lib/payroll-types";

/* ---------------- أدوات مشتركة ---------------- */
const label = "mb-1.5 block text-sm font-semibold text-foreground";
const Riyal = () => <span className="text-[0.75em] font-medium text-slate-400">⃁</span>;
export const PAmount = ({ n, className }: { n: number; className?: string }) => (
  <span className={cn("whitespace-nowrap tabular-nums", className)}><bdi dir="ltr">{money(n)}</bdi> <Riyal /></span>
);
/** حقل مبلغ/رقم: أرقام لاتينية فوراً، ورمز الريال في طرفه */
export function NumberField({ id, value, onChange, disabled, suffix = "⃁", invalid, placeholder = "0.00", describedBy }: {
  id: string; value: string; onChange: (v: string) => void; disabled?: boolean; suffix?: string; invalid?: boolean; placeholder?: string; describedBy?: string;
}) {
  return (
    <div className="relative">
      <input id={id} dir="ltr" inputMode="decimal" autoComplete="off" disabled={disabled} placeholder={placeholder} aria-invalid={invalid} aria-describedby={describedBy}
        className={cn(fieldClassName, "pr-10 font-semibold tabular-nums")} value={value}
        onChange={(e) => onChange(latinDigits(e.target.value).replace(/٫/g, "."))} />
      <span aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">{suffix}</span>
    </div>
  );
}
/**
 * الوقت بالساعات والدقائق (2:30 لا 2.5): قائمة منسدلة بأنصاف الساعات، ويُكتب فيها أي وقت (2:15، والأرقام العربية).
 * القائمة datalist أصلية في المتصفح، فلا تقصّها حدود النافذة المنبثقة.
 */
export function TimeField({ id, value, onChange, disabled }: { id: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const h = parseHours(value);
  const bad = value.trim() !== "" && !(h > 0);
  return (
    <div>
      <div className="relative">
        <input id={id} list={`${id}-list`} dir="ltr" inputMode="text" autoComplete="off" disabled={disabled} placeholder="2:30" aria-invalid={bad}
          aria-describedby={`${id}-hint`} className={cn(fieldClassName, "pr-14 font-semibold tabular-nums")} value={value}
          onChange={(e) => onChange(latinDigits(e.target.value).replace(/[٫.,؛]/g, ":"))}
          onBlur={() => { if (h > 0) onChange(fmtHours(h)); }} />
        <span aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">ساعة</span>
        <datalist id={`${id}-list`}>{HOUR_OPTIONS.map((o) => <option key={o} value={o} />)}</datalist>
      </div>
      <p id={`${id}-hint`} className={cn("mt-1 text-xs", bad ? "text-red-700" : "text-muted-foreground")}>
        {bad ? "اكتب الوقت بالساعات والدقائق مثل 2:30" : "بالساعات والدقائق، مثل 1:30 أو 2:15"}
      </p>
    </div>
  );
}
export async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "تعذّر الحفظ");
  return j;
}
export function Shell({ title, description, busy, onClose, children, wide }: { title: string; description?: ReactNode; busy: boolean; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent dir="rtl" className={cn("max-h-[92dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl!", wide ? "sm:max-w-xl" : "sm:max-w-md")} closeDisabled={busy}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-xl font-bold">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- الموظف ---------------- */
export type TeamCandidate = { id: string; name: string; phone: string; jobTitle: string };

export function EmployeeDialog({ employee, candidates, onClose, onSaved }: {
  employee: Employee | null; candidates: TeamCandidate[]; onClose: () => void; onSaved: (id: string) => void;
}) {
  const [userId, setUserId] = useState(employee?.userId ?? "");
  const [name, setName] = useState(employee?.name ?? "");
  const [jobTitle, setJobTitle] = useState(employee?.jobTitle ?? "");
  const [phone, setPhone] = useState(employee?.phone ?? "");
  const amt = (n?: number) => (n ? String(n) : "");
  const [base, setBase] = useState(amt(employee?.baseSalary));
  const [housing, setHousing] = useState(amt(employee?.housingAllowance));
  const [transport, setTransport] = useState(amt(employee?.transportAllowance));
  const [other, setOther] = useState(amt(employee?.otherAllowance));
  const [startDate, setStartDate] = useState(employee?.startDate ?? "");
  const [notes, setNotes] = useState(employee?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const n = (s: string) => { const v = parseAmount(s); return Number.isFinite(v) ? v : 0; };
  const gross = round2(n(base) + n(housing) + n(transport) + n(other));
  const hourly = n(base) / OT_DAYS / OT_HOURS;

  function link(id: string) {
    setUserId(id);
    const c = candidates.find((x) => x.id === id);
    if (c) { if (!name.trim()) setName(c.name); if (!phone.trim()) setPhone(c.phone); if (!jobTitle.trim()) setJobTitle(c.jobTitle); }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      const body = { userId: userId || null, name, jobTitle, phone, baseSalary: base, housingAllowance: housing, transportAllowance: transport, otherAllowance: other, startDate: startDate || null, notes };
      const j = await send(employee ? `/api/payroll/employees/${employee.id}` : "/api/payroll/employees", employee ? "PATCH" : "POST", body);
      toast.success(employee ? "حُفظت بيانات الموظف" : "أُضيف الموظف");
      onSaved(j.employee.id);
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  // المرتبط حالياً يبقى في القائمة عند التعديل
  const linkable = employee?.userId && !candidates.some((c) => c.id === employee.userId)
    ? [{ id: employee.userId, name: employee.name, phone: employee.phone, jobTitle: employee.jobTitle }, ...candidates] : candidates;

  return (
    <Shell title={employee ? "بيانات الموظف وراتبه" : "موظف جديد"} description="الراتب الأساسي أساس حساب الإضافي، والبدلات تدخل في إجمالي الراتب الشهري." busy={busy} onClose={onClose} wide>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
        <DialogBody className="flex flex-col gap-4 px-6 pb-2">
          {linkable.length > 0 && (
            <div>
              <label htmlFor="pe-user" className={label}>من فريق العمل <span className="font-normal text-muted-foreground">(اختياري)</span></label>
              <Select id="pe-user" value={userId} disabled={busy} onChange={(e) => link(e.target.value)}>
                <option value="">— بدون ربط بحساب —</option>
                {linkable.map((c) => <option key={c.id} value={c.id}>{c.name}{c.jobTitle ? ` · ${c.jobTitle}` : ""}</option>)}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div><label htmlFor="pe-name" className={label}>اسم الموظف</label>
              <input id="pe-name" required maxLength={120} disabled={busy} className={fieldClassName} value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div><label htmlFor="pe-title" className={label}>المسمى الوظيفي</label>
              <input id="pe-title" maxLength={80} disabled={busy} className={fieldClassName} placeholder="فني مصاعد" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} /></div>
            <div><label htmlFor="pe-phone" className={label}>الجوال</label>
              <input id="pe-phone" dir="ltr" inputMode="tel" maxLength={30} disabled={busy} className={fieldClassName} placeholder="05XXXXXXXX" value={phone} onChange={(e) => setPhone(latinDigits(e.target.value))} /></div>
            <div><label htmlFor="pe-start" className={label}>تاريخ المباشرة <span className="font-normal text-muted-foreground">(اختياري)</span></label>
              <DatePicker id="pe-start" value={startDate} onChange={setStartDate} disabled={busy} /></div>
          </div>
          <fieldset className="rounded-2xl bg-slate-50 p-4">
            <legend className="sr-only">الراتب</legend>
            <div className="grid grid-cols-2 gap-3">
              <div><label htmlFor="pe-base" className={label}>الراتب الأساسي</label><NumberField id="pe-base" value={base} onChange={setBase} disabled={busy} /></div>
              <div><label htmlFor="pe-house" className={label}>بدل السكن</label><NumberField id="pe-house" value={housing} onChange={setHousing} disabled={busy} /></div>
              <div><label htmlFor="pe-trans" className={label}>بدل المواصلات</label><NumberField id="pe-trans" value={transport} onChange={setTransport} disabled={busy} /></div>
              <div><label htmlFor="pe-other" className={label}>بدلات أخرى</label><NumberField id="pe-other" value={other} onChange={setOther} disabled={busy} /></div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 text-sm">
              <div><dt className="text-xs text-muted-foreground">إجمالي الراتب الشهري</dt><dd className="mt-0.5 text-base font-bold"><PAmount n={gross} /></dd></div>
              <div><dt className="text-xs text-muted-foreground">أجر ساعة الإضافي (150%)</dt><dd className="mt-0.5 font-semibold text-primary"><PAmount n={round2(hourly * 1.5)} /></dd></div>
            </dl>
          </fieldset>
          <div><label htmlFor="pe-notes" className={label}>ملاحظات <span className="font-normal text-muted-foreground">(اختياري)</span></label>
            <textarea id="pe-notes" rows={2} maxLength={500} disabled={busy} className={cn(fieldClassName, "py-2.5")} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
        </DialogBody>
        <div className="px-6 pt-4 pb-6">
          <Button type="submit" disabled={busy || !name.trim()} className="h-11 w-full rounded-xl text-base font-semibold">
            {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{employee ? "حفظ" : "إضافة الموظف"}
          </Button>
        </div>
      </form>
    </Shell>
  );
}

/* ---------------- الحركة (إضافي، مناوبة، صرف، مكافأة، خصم، راتب) ---------------- */
export type PayrollPerms = { create: boolean; edit: boolean; delete: boolean; export: boolean; approve: boolean };
/** الحركات المسموحة: الصرف وإثبات الراتب اعتماد، والباقي إنشاء */
export const allowedKinds = (p: PayrollPerms): EntryKind[] =>
  ENTRY_ACTIONS.map((x) => x.kind).filter((k) => (k === "payment" || k === "salary" ? p.approve : p.create));
export const ENTRY_ACTIONS: { kind: EntryKind; label: string }[] = [
  { kind: "overtime", label: "عمل إضافي" },
  { kind: "cd_shift", label: "مناوبة دفاع مدني" },
  { kind: "payment", label: "صرف" },
  { kind: "bonus", label: "مكافأة" },
  { kind: "deduction", label: "خصم" },
  { kind: "salary", label: "راتب شهر" },
];
const METHODS = ["تحويل بنكي", "نقداً", "شيك"];
/** تاريخ قيد الراتب: آخر يوم في شهره، أو اليوم إن لم ينتهِ الشهر بعد */
const salaryDate = (ym: string, today: string) => {
  const end = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return end > today ? today : end;
};

/** تسجيل حركة جديدة، أو تعديل حركة مسجلة (editing): النوع والموظف ثابتان، والإضافي يُعاد حسابه بأجر الساعة المحفوظ وقت تسجيله */
export function EntryDialog({ kinds, kind: initialKind, employees, employeeId: fixed, settings, supports, today, editing, onClose, onSaved }: {
  kinds: EntryKind[]; kind: EntryKind; employees: Employee[]; employeeId?: string; settings: PayrollSettings; supports: SupportOption[]; today: string;
  editing?: PayrollEntry; onClose: () => void; onSaved: () => void;
}) {
  const ed = editing;
  const [kind, setKind] = useState<EntryKind>(ed?.kind ?? initialKind);
  const [employeeId, setEmployeeId] = useState(ed?.employeeId ?? fixed ?? "");
  const [date, setDate] = useState(ed?.date ?? (initialKind === "salary" ? salaryDate(today.slice(0, 7), today) : today));
  const [hours, setHours] = useState(ed?.hours ? fmtHours(ed.hours) : "");
  const [rate, setRate] = useState(String(ed?.ratePercent ?? settings.overtimeRate));
  const [manual, setManual] = useState(ed?.manual ?? false);
  const [amount, setAmount] = useState(ed && (ed.kind !== "overtime" || ed.manual) ? ed.amount.toFixed(2) : "");
  const [supportId, setSupportId] = useState("");
  const [month, setMonth] = useState(ed?.period ?? today.slice(0, 7));
  const [method, setMethod] = useState(ed?.method || METHODS[0]);
  const [note, setNote] = useState(ed?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const emp = employees.find((e) => e.id === employeeId) ?? null;
  const h = parseHours(hours), r = parseAmount(rate), a = parseAmount(amount);
  // تعديل إضافي محسوب: بلا تغيير يبقى مبلغه، وإلا بأجر الساعة المحفوظ وقت تسجيله
  const otAuto = !emp || !(h > 0) || !(r > 0) ? null
    : ed && !ed.manual && Math.round(h * 60) === Math.round((ed.hours ?? 0) * 60) && r === ed.ratePercent ? ed.amount
    : ed?.hourlyRate ? round2(ed.hourlyRate * h * (r / 100)) : overtimeAmount(emp.baseSalary, h, r);
  const gross = emp ? grossSalary(emp) : 0;

  // المبلغ المسجَّل كما سيحسبه الخادم
  const finalAmount = kind === "overtime" ? (manual ? a : otAuto)
    : kind === "cd_shift" ? (ed ? a : settings.cdShiftAllowance)
    : kind === "salary" ? (amount.trim() ? a : gross)
    : a;
  const ok = !!emp && !!date && Number.isFinite(finalAmount ?? NaN) && (finalAmount ?? 0) > 0
    && (kind !== "overtime" || (Number.isFinite(h) && h > 0 && (manual || emp.baseSalary > 0 || !!ed?.hourlyRate)));

  function pickKind(k: EntryKind) { setKind(k); setAmount(""); setErr(null); setDate(k === "salary" ? salaryDate(month, today) : today); }
  function pickSupport(id: string) {
    setSupportId(id);
    const s = supports.find((x) => x.id === id);
    if (s) setDate(s.date);
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ok || busy || !emp) return;
    setBusy(true); setErr(null);
    try {
      const body = {
        employeeId: emp.id, kind, date, note,
        hours: kind === "overtime" ? fmtHours(h) : null, ratePercent: kind === "overtime" ? r : null, manual: kind === "overtime" && manual,
        amount: kind === "overtime" ? (manual ? a : null) : kind === "cd_shift" ? (ed ? a : null) : kind === "salary" ? (amount.trim() ? a : null) : a,
        supportId: kind === "cd_shift" ? supportId || null : null, method: kind === "payment" ? method : "", period: kind === "salary" ? month : null,
      };
      if (ed) await send(`/api/payroll/entries/${ed.id}`, "PATCH", body);
      else await send("/api/payroll/entries", "POST", body);
      toast.success(ed ? `عُدّل ${ENTRY_LABEL[kind]} لـ${emp.name}` : `سُجّل ${ENTRY_LABEL[kind]} لـ${emp.name}`);
      onSaved();
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <Shell title={ed ? `تعديل ${ENTRY_LABEL[ed.kind]}` : "تسجيل حركة رواتب"} description={ed ? "تصحيح التاريخ أو المبلغ أو الوقت بدل حذف الحركة وإعادتها. يُحفظ التعديل في سجل العمليات." : undefined} busy={busy} onClose={onClose} wide>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
        <DialogBody className="flex flex-col gap-4 px-6 pb-2">
          {!ed && <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="radiogroup" aria-label="نوع الحركة">
            {ENTRY_ACTIONS.filter((x) => kinds.includes(x.kind)).map((x) => (
              <button key={x.kind} type="button" role="radio" aria-checked={kind === x.kind} disabled={busy} onClick={() => pickKind(x.kind)}
                className={cn("press-feedback h-9 shrink-0 rounded-full border px-3.5 text-sm font-medium transition-colors",
                  kind === x.kind ? "border-primary/30 bg-primary/10 text-primary" : "border-border bg-white text-foreground hover:bg-muted")}>
                {x.label}
              </button>
            ))}
          </div>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {!fixed && (
              <div><label htmlFor="pr-emp" className={label}>الموظف</label>
                <Select id="pr-emp" value={employeeId} disabled={busy} onChange={(e) => setEmployeeId(e.target.value)}>
                  <option value="" disabled>اختر الموظف</option>
                  {employees.filter((x) => x.active || x.id === employeeId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </Select></div>
            )}
            {kind === "salary" ? (
              <div><label htmlFor="pr-month" className={label}>شهر الراتب</label>
                <input id="pr-month" type="month" dir="ltr" disabled={busy} className={fieldClassName} value={month} onChange={(e) => { setMonth(e.target.value); if (e.target.value) setDate(salaryDate(e.target.value, today)); }} /></div>
            ) : (
              <div><label htmlFor="pr-date" className={label}>{kind === "cd_shift" ? "تاريخ المناوبة" : kind === "payment" ? "تاريخ الصرف" : "التاريخ"}</label>
                <DatePicker id="pr-date" value={date} onChange={setDate} disabled={busy} /></div>
            )}
          </div>

          {kind === "overtime" && (
            <div className="rounded-2xl bg-slate-50 p-4">
              <div className="grid grid-cols-2 gap-3">
                <div><label htmlFor="pr-hours" className={label}>الوقت</label><TimeField id="pr-hours" value={hours} onChange={setHours} disabled={busy} /></div>
                <div><label htmlFor="pr-rate" className={label}>النسبة</label><NumberField id="pr-rate" value={rate} onChange={setRate} disabled={busy || manual} suffix="%" placeholder="150" /></div>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {ed?.hourlyRate && !ed.manual ? <>يُحسب بأجر الساعة وقت التسجيل <b className="text-foreground"><PAmount n={round2(ed.hourlyRate)} /></b> × الوقت × النسبة.</> : <>حسب نظام العمل: أجر الساعة = الأساسي ÷ {OT_DAYS} ÷ {OT_HOURS}
                {emp && <> = <bdi dir="ltr" className="tabular-nums">{money(emp.baseSalary)}</bdi> ÷ 240 = <b className="text-foreground"><PAmount n={round2(hourlyRate(emp.baseSalary))} /></b></>}، × الوقت × النسبة.</>}
              </p>
              {emp && !emp.baseSalary && !manual && <p className="mt-2 text-xs text-amber-700">الراتب الأساسي لهذا الموظف غير مسجّل. سجّله من بياناته أو أدخل مبلغاً يدوياً.</p>}
              <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 border-t border-slate-200 pt-3 text-sm font-medium">
                مبلغ يدوي بدل الحساب
                <Switch checked={manual} onCheckedChange={setManual} disabled={busy} />
              </label>
              {manual && <div className="mt-3"><label htmlFor="pr-amount" className="sr-only">مبلغ الإضافي</label><NumberField id="pr-amount" value={amount} onChange={setAmount} disabled={busy} /></div>}
              <div className="mt-3 flex items-baseline justify-between border-t border-slate-200 pt-3">
                <span className="text-sm text-muted-foreground">مبلغ الإضافي</span>
                <span className="text-xl font-bold text-primary"><PAmount n={(manual ? (Number.isFinite(a) ? a : 0) : otAuto) ?? 0} /></span>
              </div>
            </div>
          )}

          {kind === "cd_shift" && ed && (
            <div><label htmlFor="pr-amount" className={label}>مبلغ البدل</label><NumberField id="pr-amount" value={amount} onChange={setAmount} disabled={busy} /></div>
          )}
          {kind === "cd_shift" && !ed && (
            <div className="rounded-2xl bg-slate-50 p-4">
              {supports.length > 0 && (
                <div className="mb-3"><label htmlFor="pr-sup" className={label}>المساندة <span className="font-normal text-muted-foreground">(اختياري، تربط البدل بموعدها فلا يُحتسب مرتين)</span></label>
                  <Select id="pr-sup" value={supportId} disabled={busy} onChange={(e) => pickSupport(e.target.value)}>
                    <option value="">— بدون ربط —</option>
                    {supports.map((s) => <option key={s.id} value={s.id}>{slashDate(s.date)} · {s.agent}{s.center ? ` · ${s.center}` : ""}</option>)}
                  </Select></div>
              )}
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-muted-foreground">بدل المناوبة (ثابت من الإعدادات)</span>
                <span className="text-xl font-bold text-primary"><PAmount n={settings.cdShiftAllowance} /></span>
              </div>
            </div>
          )}

          {kind === "salary" && (
            <div className="rounded-2xl bg-slate-50 p-4">
              <label htmlFor="pr-amount" className={label}>مبلغ الراتب <span className="font-normal text-muted-foreground">(فارغ = إجمالي الراتب {emp ? money(gross) : ""})</span></label>
              <NumberField id="pr-amount" value={amount} onChange={setAmount} disabled={busy} placeholder={emp ? gross.toFixed(2) : "0.00"} />
              <p className="mt-2 text-xs text-muted-foreground">راتب {month ? monthLabel(month) : "الشهر"}. لا يُسجّل راتب الشهر نفسه مرتين.</p>
            </div>
          )}

          {(kind === "payment" || kind === "bonus" || kind === "deduction") && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div><label htmlFor="pr-amount" className={label}>المبلغ</label><NumberField id="pr-amount" value={amount} onChange={setAmount} disabled={busy} /></div>
              {kind === "payment" && (
                <div><label htmlFor="pr-method" className={label}>طريقة الصرف</label>
                  <Select id="pr-method" value={method} disabled={busy} onChange={(e) => setMethod(e.target.value)}>{METHODS.map((m) => <option key={m}>{m}</option>)}</Select></div>
              )}
            </div>
          )}

          <div><label htmlFor="pr-note" className={label}>{kind === "deduction" ? "سبب الخصم" : "البيان"} <span className="font-normal text-muted-foreground">(اختياري)</span></label>
            <input id="pr-note" maxLength={300} disabled={busy} className={fieldClassName} value={note} onChange={(e) => setNote(e.target.value)} /></div>
          {emp && kind === "payment" && Number.isFinite(a) && a > 0 && (
            <p className="text-xs text-muted-foreground">يُخصم من رصيد {emp.name} المتبقي.</p>
          )}
          {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
        </DialogBody>
        <div className="px-6 pt-4 pb-6">
          <Button type="submit" disabled={!ok || busy} className="h-11 w-full rounded-xl text-base font-semibold">
            {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}
            {ed ? (ok && finalAmount ? <>حفظ التعديل · <bdi dir="ltr" className="tabular-nums">{money(finalAmount)}</bdi></> : "حفظ التعديل")
              : ok && finalAmount ? <>تسجيل {ENTRY_LABEL[kind]} · <bdi dir="ltr" className="tabular-nums">{money(finalAmount)}</bdi></> : `تسجيل ${ENTRY_LABEL[kind]}`}
          </Button>
        </div>
      </form>
    </Shell>
  );
}

/* ---------------- الإعدادات ---------------- */
export function PayrollSettingsDialog({ settings, onClose, onSaved }: { settings: PayrollSettings; onClose: () => void; onSaved: () => void }) {
  const [allowance, setAllowance] = useState(String(settings.cdShiftAllowance));
  const [rate, setRate] = useState(String(settings.overtimeRate));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr(null);
    try { await send("/api/payroll/settings", "PUT", { cdShiftAllowance: allowance, overtimeRate: rate }); toast.success("حُفظت إعدادات الرواتب"); onSaved(); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  return (
    <Shell title="إعدادات الرواتب" description="تنطبق على الحركات الجديدة فقط، وما سُجّل قبلها يبقى بمبلغه." busy={busy} onClose={onClose}>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
        <DialogBody className="flex flex-col gap-4 px-6 pb-2">
          <div><label htmlFor="ps-allow" className={label}>بدل مناوبة الدفاع المدني</label><NumberField id="ps-allow" value={allowance} onChange={setAllowance} disabled={busy} /></div>
          <div><label htmlFor="ps-rate" className={label}>نسبة الإضافي الافتراضية</label><NumberField id="ps-rate" value={rate} onChange={setRate} disabled={busy} suffix="%" />
            <p className="mt-1.5 text-xs text-muted-foreground">نظام العمل: أجر الساعة الإضافية = أجر الساعة الأساسي + 50% (أي 150%). تُعدَّل لكل حركة عند الحاجة.</p></div>
          {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
        </DialogBody>
        <div className="px-6 pt-4 pb-6"><Button type="submit" disabled={busy} className="h-11 w-full rounded-xl text-base font-semibold">{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}حفظ</Button></div>
      </form>
    </Shell>
  );
}

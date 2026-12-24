"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { cn } from "cn";
import { Check, ChevronRight, Clock, Download, FileSpreadsheet, FileText, Lock, Pencil, Phone, Plus, Power, ReceiptText, Trash2, X } from "lucide-react";
import { Button } from "./ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger,
} from "./ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { DatePicker } from "./date-picker";
import { allowedKinds, EmployeeDialog, ENTRY_ACTIONS, EntryDialog, PAmount, type PayrollPerms, type TeamCandidate } from "./payroll-dialogs";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { phoneDisplay, telNumber } from "@/lib/phone";
import {
  ENTRY_LABEL, grossSalary, hourlyRate, hoursText, isCredit, monthLabel,
  type Employee, type EntryKind, type PayrollEntry, type PayrollSettings, type SupportOption,
} from "@/lib/payroll-types";

const card = "rounded-3xl border border-slate-200 bg-white shadow-sm";
const KIND_TONE: Record<EntryKind, string> = {
  salary: "bg-blue-50 text-blue-700", overtime: "bg-violet-50 text-violet-700", cd_shift: "bg-red-50 text-red-700",
  bonus: "bg-emerald-50 text-emerald-700", deduction: "bg-amber-50 text-amber-800", payment: "bg-slate-100 text-slate-700",
};
const details = (e: PayrollEntry) => e.kind === "overtime"
  ? `${hoursText(e.hours)} × ${e.ratePercent}%${e.manual ? " · مبلغ يدوي" : e.hourlyRate ? ` · الساعة ${money(e.hourlyRate)}` : ""}`
  : e.kind === "salary" && e.period ? `راتب ${monthLabel(e.period)}` : e.kind === "payment" ? e.method : "";

type Statement = { employee: Employee; opening: number; entries: PayrollEntry[]; pending: PayrollEntry[]; totals: { credited: number; debited: number; closing: number; paid: number; overtimeHours: number } };

/**
 * كشف حساب الموظف: بياناته وراتبه، والحركات برصيد بعد كل حركة، وتسجيل حركة جديدة أو تعديلها، والتصدير.
 * self = «راتبي»: الموظف يرى حسابه هو للقراءة فقط (والتصدير من رابط «راتبي»).
 * الشهر المقفل: حركاته لا تُعدَّل ولا تُحذف إلا لمن يملك الاعتماد.
 */
export function PayrollEmployee({ perms, data, balance, from, to, today, settings, candidates, supports, lockedMonths = [], self = false }: {
  perms: PayrollPerms; data: Statement; balance: number; from?: string; to?: string; today: string; settings: PayrollSettings; candidates: TeamCandidate[]; supports: SupportOption[];
  lockedMonths?: string[]; self?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const [entry, setEntry] = useState<EntryKind | null>(null);
  const [edit, setEdit] = useState<PayrollEntry | null>(null);
  const locked = (x: PayrollEntry) => lockedMonths.includes(x.month);
  const canTouch = (x: PayrollEntry) => !locked(x) || perms.approve;
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const e = data.employee;
  const kinds = allowedKinds(perms);
  const refresh = () => router.refresh();
  const setRange = (f?: string, t?: string) => {
    const q = new URLSearchParams(Object.entries({ from: f, to: t }).filter(([, v]) => v) as [string, string][]).toString();
    start(() => router.replace(`${pathname}${q ? `?${q}` : ""}`, { scroll: false }));
  };
  const ranges = useMemo(() => {
    const [y, m] = today.split("-").map(Number);
    const mm = (yy: number, mo: number) => [new Date(Date.UTC(yy, mo - 1, 1)).toISOString().slice(0, 10), new Date(Date.UTC(yy, mo, 0)).toISOString().slice(0, 10)];
    return [
      { key: "month", label: "هذا الشهر", r: mm(y, m) },
      { key: "pmonth", label: "الشهر الماضي", r: m === 1 ? mm(y - 1, 12) : mm(y, m - 1) },
      { key: "year", label: `سنة ${y}`, r: [`${y}-01-01`, `${y}-12-31`] },
      { key: "all", label: "كل الحركات", r: [undefined, undefined] },
    ];
  }, [today]);
  const active = ranges.find((x) => (x.r[0] ?? "") === (from ?? "") && (x.r[1] ?? "") === (to ?? ""))?.key;
  const q = new URLSearchParams(Object.entries({ from, to }).filter(([, v]) => v) as [string, string][]).toString();
  const exportHref = (format: string) => `${self ? "/api/payroll/me/statement" : `/api/payroll/employees/${e.id}/statement`}?format=${format}${q ? `&${q}` : ""}`;

  async function call(url: string, method: string, body?: unknown, ok?: string) {
    setBusy(true);
    try {
      const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر التنفيذ");
      if (ok) toast.success(ok);
      return true;
    } catch (x) { toast.error((x as Error).message); return false; } finally { setBusy(false); }
  }
  const toggleActive = async () => {
    const body = { ...e, active: !e.active };
    if (await call(`/api/payroll/employees/${e.id}`, "PATCH", body, e.active ? "أُوقف الموظف" : "فُعّل الموظف")) refresh();
  };
  const removeEmployee = async () => { if (await call(`/api/payroll/employees/${e.id}`, "DELETE", undefined, "حُذف الموظف")) router.push("/finance/payroll"); };
  const removeEntry = async (id: string) => { if (await call(`/api/payroll/entries/${id}`, "DELETE", undefined, "حُذفت الحركة")) refresh(); };
  const decide = async (id: string, approve: boolean) => { if (await call(`/api/payroll/entries/${id}/decision`, "POST", { approve }, approve ? "اعتُمد الإضافي" : "رُفض الإضافي")) refresh(); };

  return (
    <div className="space-y-6">
      {!self && <Link href="/finance/payroll" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"><ChevronRight aria-hidden="true" className="size-4" />الرواتب</Link>}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          {self && <p className="text-sm font-medium text-primary">{e.name}</p>}
          <h1 className="type-large-title flex flex-wrap items-center gap-2 text-slate-900">{self ? "راتبي" : e.name}{!e.active && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">موقوف</span>}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {e.jobTitle || "—"}{e.startDate && <> · مباشرة <bdi dir="ltr">{slashDate(e.startDate)}</bdi></>}
            {e.phone && <> · <a href={`tel:${telNumber(e.phone)}`} className="inline-flex items-center gap-1 text-primary hover:underline"><Phone aria-hidden="true" className="size-3.5" /><bdi dir="ltr">{phoneDisplay(e.phone)}</bdi></a></>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {perms.edit && <Button type="button" variant="outline" onClick={() => setEditing(true)} className="h-10 rounded-xl text-sm"><Pencil data-icon="inline-start" />البيانات والراتب</Button>}
          {(perms.export || self) && <DropdownMenu dir="rtl">
            <DropdownMenuTrigger asChild><Button type="button" variant="outline" className="h-10 rounded-xl text-sm"><Download data-icon="inline-start" />كشف الحساب</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuItem asChild><a href={exportHref("pdf")} download onClick={() => toast.info("جارٍ تجهيز ملف PDF…")}><FileText />PDF</a></DropdownMenuItem>
              <DropdownMenuItem asChild><a href={exportHref("xlsx")} download><FileSpreadsheet />Excel</a></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
      </header>

      {/* الراتب والرصيد */}
      <section aria-label="الراتب والرصيد" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-muted-foreground">إجمالي الراتب الشهري</p>
          <p className="mt-2 text-lg font-bold sm:text-xl"><PAmount n={grossSalary(e)} /></p>
          <p className="mt-0.5 text-xs text-muted-foreground">الأساسي <bdi dir="ltr">{money(e.baseSalary)}</bdi>{e.housingAllowance ? ` · سكن ${money(e.housingAllowance)}` : ""}{e.transportAllowance ? ` · مواصلات ${money(e.transportAllowance)}` : ""}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-muted-foreground">أجر ساعة الإضافي ({settings.overtimeRate}%)</p>
          <p className="mt-2 text-lg font-bold text-primary sm:text-xl"><PAmount n={hourlyRate(e.baseSalary) * settings.overtimeRate / 100} /></p>
          <p className="mt-0.5 text-xs text-muted-foreground">الأساسي ÷ 30 ÷ 8 × {settings.overtimeRate}%</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-muted-foreground">{from || to ? "المصروف في الفترة" : "إجمالي المصروف"}</p>
          <p className="mt-2 text-lg font-bold text-emerald-700 sm:text-xl"><PAmount n={data.totals.paid} /></p>
          {data.totals.overtimeHours > 0 && <p className="mt-0.5 text-xs text-muted-foreground">إضافي {hoursText(data.totals.overtimeHours)}</p>}
        </div>
        <div className={cn("rounded-2xl border p-4 shadow-sm", balance > 0 ? "border-orange-200 bg-orange-50/60" : "border-slate-200 bg-white")}>
          <p className="text-xs font-medium text-muted-foreground">الرصيد المتبقي للموظف</p>
          <p className={cn("mt-2 text-xl font-bold sm:text-2xl", balance > 0 ? "text-orange-700" : balance < 0 ? "text-red-700" : "")}><PAmount n={balance} /></p>
          <p className="mt-0.5 text-xs text-muted-foreground">{balance < 0 ? "صُرف له أكثر من مستحقاته (سلفة)" : "مستحق ولم يُصرف"}</p>
        </div>
      </section>

      {/* إضافي سجّله مشرف ولم يُعتمد بعد: لا يدخل الرصيد حتى يُعتمد */}
      {data.pending.length > 0 && (
        <section aria-label="إضافي بانتظار الاعتماد" className="rounded-3xl border border-amber-200 bg-amber-50/50 p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold text-amber-900"><Clock aria-hidden="true" className="size-4" />إضافي بانتظار الاعتماد ({data.pending.length})</h2>
          <p className="mt-0.5 text-xs text-amber-800">لا يدخل الرصيد حتى يعتمده المحاسب.</p>
          <ul className="mt-3 divide-y divide-amber-100">
            {data.pending.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium"><bdi dir="ltr" className="tabular-nums">{slashDate(x.date)}</bdi> · {hoursText(x.hours)}{x.note ? ` · ${x.note}` : ""}</p>
                  <p className="text-xs text-muted-foreground">{x.createdByName ? `سجّله ${x.createdByName}` : ""}</p>
                </div>
                <PAmount n={x.amount} className="text-sm font-bold" />
                {perms.approve && !self && (
                  <div className="flex gap-1.5">
                    <Button type="button" size="sm" disabled={busy} onClick={() => void decide(x.id, true)} className="h-9 rounded-full px-3"><Check data-icon="inline-start" />اعتماد</Button>
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void decide(x.id, false)} className="h-9 rounded-full px-3 text-red-700"><X data-icon="inline-start" />رفض</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {!self && e.active && kinds.length > 0 && (
        <section aria-label="تسجيل حركة" className="flex flex-wrap gap-2">
          {ENTRY_ACTIONS.filter((x) => kinds.includes(x.kind)).map((x) => (
            <Button key={x.kind} type="button" variant={x.kind === "payment" ? "default" : "outline"} onClick={() => setEntry(x.kind)} className="h-10 rounded-full px-4 text-sm">
              <Plus data-icon="inline-start" />{x.label}
            </Button>
          ))}
        </section>
      )}

      <section aria-label="كشف الحساب" className={cn(card, pending && "opacity-60 transition-opacity")}>
        <div className="space-y-3 border-b border-slate-100 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">كشف الحساب</h2>
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1" role="group" aria-label="الفترة">
              {ranges.map((r) => (
                <button key={r.key} type="button" aria-pressed={active === r.key} onClick={() => setRange(r.r[0], r.r[1])}
                  className={cn("press-feedback h-8 shrink-0 rounded-full border px-3 text-xs font-medium", active === r.key ? "border-primary/30 bg-primary/10 text-primary" : "border-border bg-white hover:bg-muted")}>{r.label}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:max-w-md">
            <div><label htmlFor="st-from" className="mb-1 block text-xs font-medium text-muted-foreground">من</label><DatePicker id="st-from" value={from ?? ""} onChange={(v) => setRange(v || undefined, to)} placeholder="البداية" /></div>
            <div><label htmlFor="st-to" className="mb-1 block text-xs font-medium text-muted-foreground">إلى</label><DatePicker id="st-to" value={to ?? ""} onChange={(v) => setRange(from, v || undefined)} placeholder="اليوم" /></div>
          </div>
        </div>

        {data.entries.length === 0 && data.opening === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <ReceiptText aria-hidden="true" className="size-12 text-slate-200" strokeWidth={1.5} />
            <p className="text-sm text-slate-500">لا توجد حركات {from || to ? "في هذه الفترة" : "بعد"}. ابدأ بإثبات راتب الشهر أو تسجيل إضافي.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {(from || data.opening !== 0) && (
              <li className="flex items-center justify-between gap-3 bg-slate-50/60 px-4 py-3 text-sm sm:px-5">
                <span className="font-medium text-slate-600">الرصيد الافتتاحي{from ? ` قبل ${slashDate(from)}` : ""}</span>
                <PAmount n={data.opening} className="font-semibold" />
              </li>
            )}
            {[...data.entries].reverse().map((x) => {
              const credit = isCredit(x.kind);
              return (
                <li key={x.id} className="group flex items-start gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", KIND_TONE[x.kind])}>{ENTRY_LABEL[x.kind]}</span>
                      <bdi dir="ltr" className="text-xs tabular-nums text-slate-500">{slashDate(x.date)}</bdi>
                      {locked(x) && <span className="inline-flex items-center gap-1 text-[11px] text-slate-400"><Lock aria-hidden="true" className="size-3" />شهر مقفل</span>}
                    </p>
                    {(details(x) || x.note) && <p className="mt-1 text-sm text-slate-700">{[details(x), x.note].filter(Boolean).join(" · ")}</p>}
                    <p className="mt-0.5 text-xs text-muted-foreground">الرصيد بعدها <bdi dir="ltr" className="tabular-nums">{money(x.balance)}</bdi>{!self && x.createdByName ? ` · ${x.createdByName}` : ""}{!self && x.updatedByName ? ` · عدّله ${x.updatedByName}` : ""}</p>
                  </div>
                  <PAmount n={x.amount} className={cn("shrink-0 text-sm font-bold", credit ? "text-slate-900" : "text-rose-700")} />
                  {perms.edit && !self && canTouch(x) && (
                    <button type="button" aria-label={`تعديل ${ENTRY_LABEL[x.kind]} ${slashDate(x.date)}`} disabled={busy} onClick={() => setEdit(x)}
                      className="press-feedback -me-1 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-sky-50 hover:text-sky-700"><Pencil aria-hidden="true" className="size-4" /></button>
                  )}
                  {perms.delete && !self && canTouch(x) && <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button type="button" aria-label={`حذف ${ENTRY_LABEL[x.kind]} ${slashDate(x.date)}`} disabled={busy}
                        className="press-feedback -me-2 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-slate-300 hover:bg-red-50 hover:text-red-600"><Trash2 aria-hidden="true" className="size-4" /></button>
                    </AlertDialogTrigger>
                    <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
                      <AlertDialogTitle className="text-lg font-bold">حذف الحركة؟</AlertDialogTitle>
                      <AlertDialogDescription className="text-sm text-muted-foreground">{ENTRY_LABEL[x.kind]} بتاريخ {slashDate(x.date)} بمبلغ {money(x.amount)} ⃁. يتغيّر الرصيد بعد الحذف.</AlertDialogDescription>
                      <div className="flex flex-col gap-2">
                        <AlertDialogAction asChild><Button type="button" variant="destructive" className="h-11 w-full rounded-xl text-base font-bold" onClick={() => void removeEntry(x.id)}>حذف</Button></AlertDialogAction>
                        <AlertDialogCancel asChild><Button type="button" variant="secondary" className="h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></AlertDialogCancel>
                      </div>
                    </AlertDialogContent>
                  </AlertDialog>}
                </li>
              );
            })}
          </ul>
        )}
        {data.entries.length > 0 && (
          <dl className="grid grid-cols-3 gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-sm sm:px-5">
            <div><dt className="text-xs text-muted-foreground">له</dt><dd className="font-semibold"><PAmount n={data.totals.credited} /></dd></div>
            <div><dt className="text-xs text-muted-foreground">عليه (صرف وخصم)</dt><dd className="font-semibold text-rose-700"><PAmount n={data.totals.debited} /></dd></div>
            <div><dt className="text-xs text-muted-foreground">الرصيد {to ? "في نهاية الفترة" : "الحالي"}</dt><dd className="font-bold"><PAmount n={data.totals.closing} /></dd></div>
          </dl>
        )}
      </section>

      {/* الإيقاف (يبقى كشف الحساب) أو الحذف لمن لا حركات له */}
      {!self && <section className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
        {perms.edit && <Button type="button" variant="ghost" disabled={busy} onClick={() => void toggleActive()} className="h-10 rounded-xl text-sm text-slate-600"><Power data-icon="inline-start" />{e.active ? "إيقاف الموظف" : "إعادة تفعيل الموظف"}</Button>}
        {perms.delete && data.entries.length === 0 && data.opening === 0 && !from && !to && (
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void removeEmployee()} className="h-10 rounded-xl text-sm text-red-600 hover:bg-red-50"><Trash2 data-icon="inline-start" />حذف الموظف</Button>
        )}
      </section>}

      {editing && <EmployeeDialog employee={e} candidates={candidates} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); refresh(); }} />}
      {entry && <EntryDialog kinds={kinds} kind={entry} employees={[e]} employeeId={e.id} settings={settings} supports={supports} today={today} onClose={() => setEntry(null)} onSaved={() => { setEntry(null); refresh(); }} />}
      {edit && <EntryDialog kinds={[edit.kind]} kind={edit.kind} employees={[e]} employeeId={e.id} settings={settings} supports={supports} today={today} editing={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); refresh(); }} />}
    </div>
  );
}

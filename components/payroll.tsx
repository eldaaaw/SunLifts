"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { cn } from "cn";
import { CalendarCheck, Check, ChevronLeft, ChevronRight, Clock, FileSpreadsheet, Link2Off, Loader2, Lock, LockOpen, Plus, Settings2, Shield, Users, Wallet, X } from "lucide-react";
import { Button } from "./ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger,
} from "./ui/dialog";
import { allowedKinds, EmployeeDialog, ENTRY_ACTIONS, EntryDialog, PAmount, PayrollSettingsDialog, type PayrollPerms, type TeamCandidate } from "./payroll-dialogs";
import { round2 } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { employeesPhrase, grossSalary, hoursText, monthLabel, type EmployeeSummary, type EntryKind, type PayrollSettings, type PendingOvertime, type SupportOption } from "@/lib/payroll-types";

const card = "rounded-3xl border border-slate-200 bg-white shadow-sm";
const shift = (ym: string, d: number) => { const t = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + d, 1)); return t.toISOString().slice(0, 7); };

/**
 * الرواتب: مسير الشهر المختار لكل الموظفين (الراتب والإضافي وبدل المناوبة والمصروف) والرصيد المتبقي لكل موظف.
 * الشهر في الرابط (?month=YYYY-MM). الضغط على الموظف يفتح كشف حسابه.
 */
export function Payroll({ perms, month, today, employees, settings, candidates, supports, locked, pending: pendingOt }: {
  perms: PayrollPerms; month: string; today: string; employees: EmployeeSummary[]; settings: PayrollSettings; candidates: TeamCandidate[]; supports: SupportOption[];
  locked: boolean; pending: PendingOvertime[];
}) {
  const router = useRouter();
  const [entry, setEntry] = useState<EntryKind | null>(null);
  const [adding, setAdding] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accruing, setAccruing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  async function post(key: string, url: string, body: unknown, ok: string) {
    setBusy(key);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر التنفيذ");
      toast.success(ok); refresh();
    } catch (x) { toast.error((x as Error).message); } finally { setBusy(null); }
  }
  const active = employees.filter((e) => e.active), inactive = employees.filter((e) => !e.active);
  const unlinked = active.filter((e) => !e.userId);
  const pending = active.filter((e) => !e.salaryAccrued && grossSalary(e) > 0);
  const sum = (f: (e: EmployeeSummary) => number) => round2(employees.reduce((t, e) => t + f(e), 0));
  const kinds = allowedKinds(perms);
  const go = (ym: string) => router.push(`/finance/payroll?month=${ym}`, { scroll: false });
  const refresh = () => router.refresh();

  async function accrue() {
    setAccruing(true);
    try {
      const res = await fetch("/api/payroll/accrue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر إثبات الرواتب");
      toast.success(j.created ? `أُثبت راتب ${monthLabel(month)} لـ${employeesPhrase(j.created)}` : "رواتب هذا الشهر مثبتة مسبقاً");
      refresh();
    } catch (x) { toast.error((x as Error).message); } finally { setAccruing(false); }
  }

  const kpis: [string, React.ReactNode, React.ReactNode?, typeof Wallet?][] = [
    [`رواتب ${monthLabel(month)}`, <PAmount key="s" n={sum((e) => e.month.salary)} />, pending.length ? `${employeesPhrase(pending.length)} بلا راتب مثبت` : "مثبتة للجميع", CalendarCheck],
    ["العمل الإضافي", <PAmount key="o" n={sum((e) => e.month.overtime)} />, hoursText(sum((e) => e.month.overtimeHours)), Clock],
    ["بدل مناوبة الدفاع المدني", <PAmount key="a" n={sum((e) => e.month.allowances)} />, `البدل الحالي ${settings.cdShiftAllowance} ⃁`, Shield],
    ["المصروف هذا الشهر", <PAmount key="p" n={sum((e) => e.month.paid)} className="text-emerald-700" />, undefined, Wallet],
    ["الأرصدة المتبقية (الكل)", <PAmount key="b" n={sum((e) => e.balance)} className="text-orange-700" />, "مستحق للموظفين ولم يُصرف", Users],
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-primary">المالية</p>
          <h1 className="type-large-title text-slate-900">الرواتب</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">الراتب والإضافي (حسب نظام العمل) وبدل مناوبة الدفاع المدني والمصروف، والرصيد المتبقي لكل موظف.</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {perms.create && <Button type="button" onClick={() => setAdding(true)} className="h-11 flex-1 rounded-xl px-4 text-sm font-semibold sm:flex-none"><Plus data-icon="inline-start" />موظف</Button>}
          {perms.export && <Button asChild variant="outline" className="h-11 rounded-xl px-4 text-sm"><a href={`/api/payroll/export?month=${month}`} download><FileSpreadsheet data-icon="inline-start" />مسير Excel</a></Button>}
          {perms.edit && <Button type="button" variant="outline" aria-label="إعدادات الرواتب" title="إعدادات الرواتب" onClick={() => setSettingsOpen(true)} className="h-11 rounded-xl px-3"><Settings2 aria-hidden="true" className="size-5" /></Button>}
        </div>
      </header>

      {/* الشهر وإثبات رواتبه */}
      <section aria-label="الشهر" className={cn(card, "flex flex-wrap items-center justify-between gap-3 p-4")}>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="الشهر السابق" onClick={() => go(shift(month, -1))} className="press-feedback inline-flex size-10 items-center justify-center rounded-full hover:bg-muted"><ChevronRight aria-hidden="true" className="size-5" /></button>
          <h2 className="min-w-32 text-center text-lg font-bold" aria-live="polite">{monthLabel(month)}</h2>
          <button type="button" aria-label="الشهر التالي" onClick={() => go(shift(month, 1))} className="press-feedback inline-flex size-10 items-center justify-center rounded-full hover:bg-muted"><ChevronLeft aria-hidden="true" className="size-5" /></button>
          {month !== today.slice(0, 7) && <button type="button" onClick={() => go(today.slice(0, 7))} className="ms-1 rounded-full px-3 py-1.5 text-sm font-medium text-primary hover:bg-primary/5">الشهر الحالي</button>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {/* إقفال الشهر بعد الصرف: لا تُضاف حركاته ولا تُعدَّل إلا بصلاحية الاعتماد */}
        {locked ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-sm font-medium text-slate-700">
            <Lock aria-hidden="true" className="size-4" />الشهر مقفل
            {perms.approve && <button type="button" disabled={busy === "lock"} onClick={() => void post("lock", "/api/payroll/months", { month, locked: false }, `فُتح شهر ${monthLabel(month)}`)}
              className="ms-1 rounded-full px-2 py-0.5 text-xs font-semibold text-primary hover:bg-white"><LockOpen aria-hidden="true" className="me-1 inline size-3.5" />فتح</button>}
          </span>
        ) : perms.approve && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="outline" disabled={busy === "lock"} className="h-10 rounded-xl text-sm"><Lock data-icon="inline-start" />إقفال الشهر</Button>
            </AlertDialogTrigger>
            <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
              <AlertDialogTitle className="text-lg font-bold">إقفال {monthLabel(month)}؟</AlertDialogTitle>
              <AlertDialogDescription className="text-sm leading-relaxed text-muted-foreground">
                بعد الإقفال لا تُضاف حركات لهذا الشهر ولا تُعدَّل أو تُحذف إلا ممن لديه صلاحية اعتماد الرواتب، فتبقى أرقام الشهر المصروف كما هي. يمكن فتحه لاحقاً.
              </AlertDialogDescription>
              <div className="flex flex-col gap-2">
                <AlertDialogAction asChild><Button type="button" className="h-11 w-full rounded-xl text-base font-bold" onClick={() => void post("lock", "/api/payroll/months", { month, locked: true }, `أُقفل شهر ${monthLabel(month)}`)}>إقفال</Button></AlertDialogAction>
                <AlertDialogCancel asChild><Button type="button" variant="secondary" className="h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></AlertDialogCancel>
              </div>
            </AlertDialogContent>
          </AlertDialog>
        )}
        {pending.length > 0 && perms.approve ? (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" disabled={accruing} className="h-10 rounded-xl text-sm">
                {accruing ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <CalendarCheck data-icon="inline-start" />}إثبات رواتب {monthLabel(month)}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
              <AlertDialogTitle className="text-lg font-bold">إثبات رواتب {monthLabel(month)}؟</AlertDialogTitle>
              <AlertDialogDescription className="text-sm leading-relaxed text-muted-foreground">
                يُسجّل إجمالي الراتب مستحقاً لـ{employeesPhrase(pending.length)} بمبلغ <PAmount n={round2(pending.reduce((t, e) => t + grossSalary(e), 0))} />. من أُثبت راتبه لهذا الشهر لا يتكرر.
              </AlertDialogDescription>
              <div className="flex flex-col gap-2">
                <AlertDialogAction asChild><Button type="button" className="h-11 w-full rounded-xl text-base font-bold" onClick={() => void accrue()}>إثبات</Button></AlertDialogAction>
                <AlertDialogCancel asChild><Button type="button" variant="secondary" className="h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></AlertDialogCancel>
              </div>
            </AlertDialogContent>
          </AlertDialog>
        ) : active.length > 0 && pending.length === 0 && <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-700"><CalendarCheck aria-hidden="true" className="size-4" />رواتب الشهر مثبتة</p>}
        </div>
      </section>

      {/* إضافي سجّله المشرفون لفرقهم: لا يدخل الأرصدة حتى يُعتمد */}
      {pendingOt.length > 0 && (
        <section aria-label="إضافي بانتظار الاعتماد" className="rounded-3xl border border-amber-200 bg-amber-50/50 p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold text-amber-900"><Clock aria-hidden="true" className="size-4" />إضافي بانتظار الاعتماد ({pendingOt.length})</h2>
          <p className="mt-0.5 text-xs text-amber-800">سجّله المشرفون لفرقهم. لا يدخل رصيد الموظف حتى يُعتمد.</p>
          <ul className="mt-3 divide-y divide-amber-100">
            {pendingOt.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm"><Link href={`/finance/payroll/${x.employeeId}`} className="font-semibold hover:text-primary">{x.employeeName}</Link> · <bdi dir="ltr" className="tabular-nums">{slashDate(x.date)}</bdi> · {hoursText(x.hours)}</p>
                  <p className="text-xs text-muted-foreground">{[x.createdByName ? `سجّله ${x.createdByName}` : "", x.note].filter(Boolean).join(" · ")}</p>
                </div>
                <PAmount n={x.amount} className="text-sm font-bold" />
                {perms.approve && (
                  <div className="flex gap-1.5">
                    <Button type="button" size="sm" disabled={busy === x.id} onClick={() => void post(x.id, `/api/payroll/entries/${x.id}/decision`, { approve: true }, `اعتُمد إضافي ${x.employeeName}`)} className="h-9 rounded-full px-3"><Check data-icon="inline-start" />اعتماد</Button>
                    <Button type="button" size="sm" variant="outline" disabled={busy === x.id} onClick={() => void post(x.id, `/api/payroll/entries/${x.id}/decision`, { approve: false }, `رُفض إضافي ${x.employeeName}`)} className="h-9 rounded-full px-3 text-red-700"><X data-icon="inline-start" />رفض</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* الموظف غير المربوط بحساب: لا يرى «راتبي» ولا يسجّل له مشرفه إضافياً */}
      {unlinked.length > 0 && (perms.edit || perms.create) && (
        <p role="note" className="flex items-start gap-2 rounded-2xl bg-sky-50 px-4 py-3 text-sm leading-6 text-sky-900">
          <Link2Off aria-hidden="true" className="mt-1 size-4 shrink-0" />
          <span>{employeesPhrase(unlinked.length)} بلا حساب في النظام ({unlinked.slice(0, 4).map((e) => e.name).join("، ")}{unlinked.length > 4 ? "…" : ""}): {unlinked.length === 1
            ? "لا يرى صفحة «راتبي» ولا يسجّل له مشرفه إضافياً. اربطه بحسابه من «البيانات والراتب»."
            : "لا يرون صفحة «راتبي» ولا يسجّل لهم مشرفوهم إضافياً. اربط كلاً منهم بحسابه من «البيانات والراتب»."}</span>
        </p>
      )}

      <section aria-label="أرقام الشهر" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {kpis.map(([l, v, sub, Icon], i) => (
          <div key={l} className={cn("rounded-2xl border border-slate-200 bg-white p-4 shadow-sm", i === 4 && "col-span-2 lg:col-span-1")}>
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">{Icon && <Icon aria-hidden="true" className="size-3.5" />}{l}</p>
            <p className="mt-2 text-lg font-bold sm:text-xl">{v}</p>
            {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
          </div>
        ))}
      </section>

      {/* إجراءات سريعة */}
      <section aria-label="تسجيل حركة" className="flex flex-wrap gap-2">
        {ENTRY_ACTIONS.filter((x) => x.kind !== "salary" && kinds.includes(x.kind)).map((x) => (
          <Button key={x.kind} type="button" variant="outline" disabled={active.length === 0} onClick={() => setEntry(x.kind)} className="h-10 rounded-full px-4 text-sm">
            <Plus data-icon="inline-start" />{x.label}
          </Button>
        ))}
      </section>

      <section aria-label="الموظفون" className={card}>
        {employees.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <Users aria-hidden="true" className="size-12 text-slate-200" strokeWidth={1.5} />
            <p className="text-sm text-slate-500">لا يوجد موظفون في الرواتب بعد. أضف الموظفين (ومنهم من فريق العمل) مع رواتبهم.</p>
            {perms.create && <Button type="button" onClick={() => setAdding(true)} className="mt-2 h-11 rounded-xl"><Plus data-icon="inline-start" />إضافة موظف</Button>}
          </div>
        ) : (
          <>
            <EmployeeTable list={active} />
            {inactive.length > 0 && (
              <details className="border-t border-slate-100">
                <summary className="cursor-pointer px-5 py-3 text-sm font-medium text-muted-foreground">موظفون موقوفون ({inactive.length})</summary>
                <EmployeeTable list={inactive} muted />
              </details>
            )}
          </>
        )}
      </section>

      {adding && <EmployeeDialog employee={null} candidates={candidates} onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); router.push(`/finance/payroll/${id}`); }} />}
      {entry && <EntryDialog kinds={kinds} kind={entry} employees={employees} settings={settings} supports={supports} today={today} onClose={() => setEntry(null)} onSaved={() => { setEntry(null); refresh(); }} />}
      {settingsOpen && <PayrollSettingsDialog settings={settings} onClose={() => setSettingsOpen(false)} onSaved={() => { setSettingsOpen(false); refresh(); }} />}
    </div>
  );
}

function EmployeeTable({ list, muted }: { list: EmployeeSummary[]; muted?: boolean }) {
  return (
    <>
      <div className={cn("hidden overflow-x-auto md:block", muted && "opacity-70")}>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:text-start [&>th]:font-medium [&>th]:whitespace-nowrap">
              <th scope="col">الموظف</th><th scope="col" className="!text-end">إجمالي الراتب</th><th scope="col" className="!text-end">الإضافي</th>
              <th scope="col" className="!text-end">بدل المناوبة</th><th scope="col" className="!text-end">المصروف</th><th scope="col" className="!text-end">الرصيد المتبقي</th><th scope="col"><span className="sr-only">فتح</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((e) => (
              <tr key={e.id} className="relative transition-colors hover:bg-slate-50/80 [&>td]:px-4 [&>td]:py-3">
                <td>
                  <Link href={`/finance/payroll/${e.id}`} className="font-semibold text-slate-900 after:absolute after:inset-0 hover:text-primary">{e.name}</Link>
                  <p className="text-xs text-slate-500">{e.jobTitle || "—"}{!e.salaryAccrued && e.active && grossSalary(e) > 0 && <span className="ms-2 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">راتب الشهر غير مثبت</span>}
                    {e.pending > 0 && <span className="ms-2 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">إضافي ينتظر الاعتماد</span>}
                    {!e.userId && e.active && <span className="ms-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">بلا حساب</span>}</p>
                </td>
                <td className="text-end"><PAmount n={grossSalary(e)} /></td>
                <td className="text-end">{e.month.overtime ? <><PAmount n={e.month.overtime} /><span className="block text-xs text-muted-foreground">{hoursText(e.month.overtimeHours)}</span></> : <span className="text-slate-300">—</span>}</td>
                <td className="text-end">{e.month.allowances ? <PAmount n={e.month.allowances} /> : <span className="text-slate-300">—</span>}</td>
                <td className="text-end text-emerald-700">{e.month.paid ? <PAmount n={e.month.paid} /> : <span className="text-slate-300">—</span>}</td>
                <td className={cn("text-end font-bold", e.balance > 0 ? "text-orange-700" : e.balance < 0 ? "text-red-700" : "text-slate-500")}><PAmount n={e.balance} /></td>
                <td className="text-end text-slate-400"><ChevronLeft aria-hidden="true" className="inline size-4" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className={cn("divide-y divide-slate-100 md:hidden", muted && "opacity-70")}>
        {list.map((e) => (
          <li key={e.id}>
            <Link href={`/finance/payroll/${e.id}`} className="flex items-center gap-3 px-4 py-3.5 active:bg-slate-50">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-900">{e.name}</span>
                <span className="mt-0.5 block truncate text-xs text-slate-500">
                  {e.jobTitle || "—"}{e.month.overtimeHours ? ` · إضافي ${hoursText(e.month.overtimeHours)}` : ""}{!e.salaryAccrued && e.active && grossSalary(e) > 0 ? " · الراتب غير مثبت" : ""}
                </span>
              </span>
              <span className="shrink-0 text-end">
                <span className="block text-[11px] text-muted-foreground">الرصيد</span>
                <PAmount n={e.balance} className={cn("text-sm font-bold", e.balance > 0 ? "text-orange-700" : "text-slate-600")} />
              </span>
              <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-slate-300" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

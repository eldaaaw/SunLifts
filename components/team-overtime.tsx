"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { cn } from "cn";
import { Clock, Loader2, Pencil, Plus, Trash2, Users } from "lucide-react";
import { Button } from "./ui/button";
import { Select } from "./ui/select";
import { fieldClassName } from "./ui/field";
import { DatePicker } from "./date-picker";
import { TimeField } from "./payroll-dialogs";
import { slashDate } from "@/lib/dates";
import { fmtHours, hoursText, monthLabel, parseHours } from "@/lib/payroll-types";
import type { TeamMember, TeamOvertime as Entry } from "@/lib/payroll";

const card = "rounded-3xl border border-slate-200 bg-white shadow-sm";
const label = "mb-1.5 block text-sm font-semibold text-foreground";

/**
 * إضافي الفريق: المشرف يسجّل وقت الإضافي (2:30) لموظفي فرقه.
 * لا يظهر هنا راتب ولا مبلغ: يحسبه النظام ويعتمده المحاسب. ما لم يُعتمد يعدّله المشرف أو يحذفه.
 */
export function TeamOvertime({ members, entries, today }: { members: TeamMember[]; entries: Entry[]; today: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Entry | null>(null);
  const [employeeId, setEmployeeId] = useState(members.length === 1 ? members[0].id : "");
  const [date, setDate] = useState(today);
  const [hours, setHours] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ok = !!employeeId && !!date && parseHours(hours) > 0;

  function reset() { setEditing(null); setHours(""); setNote(""); setDate(today); setErr(null); }
  function edit(x: Entry) { setEditing(x); setEmployeeId(x.employeeId); setDate(x.date); setHours(fmtHours(x.hours)); setNote(x.note); setErr(null); window.scrollTo({ top: 0, behavior: "smooth" }); }
  async function call(key: string, url: string, method: string, body?: unknown) {
    setBusy(key); setErr(null);
    try {
      const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر الحفظ");
      return j;
    } finally { setBusy(null); }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ok || busy) return;
    const body = { employeeId, date, hours: fmtHours(parseHours(hours)), note };
    try {
      const j = editing ? await call("form", `/api/payroll/team-overtime/${editing.id}`, "PATCH", body) : await call("form", "/api/payroll/team-overtime", "POST", body);
      const who = members.find((m) => m.id === employeeId)?.name ?? "";
      toast.success(editing ? "عُدّل الإضافي" : j.status === "approved" ? `سُجّل إضافي ${who}` : `سُجّل إضافي ${who}، وينتظر اعتماد المحاسب`);
      reset(); router.refresh();
    } catch (x) { setErr((x as Error).message); }
  }
  async function remove(x: Entry) {
    try { await call(x.id, `/api/payroll/team-overtime/${x.id}`, "DELETE"); toast.success("حُذف الإضافي"); if (editing?.id === x.id) reset(); router.refresh(); }
    catch (e) { toast.error((e as Error).message); }
  }

  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm font-medium text-primary">الفريق</p>
        <h1 className="type-large-title text-slate-900">إضافي الفريق</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">سجّل وقت العمل الإضافي لموظفي فريقك. يحسب النظام المبلغ، ويعتمده المحاسب قبل أن يدخل رصيد الموظف.</p>
      </header>

      {members.length === 0 ? (
        <div className={cn(card, "flex flex-col items-center gap-3 px-6 py-12 text-center")}>
          <Users aria-hidden="true" className="size-12 text-slate-200" strokeWidth={1.5} />
          <p className="max-w-md text-sm text-slate-600">لا يوجد موظفون في فرقك بعد. يظهر هنا أعضاء الفرق التي أنت مشرفها في «فريق العمل»، ممن لهم سجل في الرواتب مربوط بحساباتهم.</p>
        </div>
      ) : (
        <form onSubmit={submit} className={cn(card, "space-y-4 p-4 sm:p-5")} aria-label={editing ? "تعديل إضافي" : "تسجيل إضافي"}>
          <h2 className="text-lg font-semibold">{editing ? "تعديل الإضافي" : "تسجيل إضافي"}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div><label htmlFor="to-emp" className={label}>الموظف</label>
              <Select id="to-emp" value={employeeId} disabled={!!busy} onChange={(e) => setEmployeeId(e.target.value)}>
                <option value="" disabled>اختر الموظف</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.jobTitle ? ` · ${m.jobTitle}` : ""}</option>)}
              </Select></div>
            <div><label htmlFor="to-date" className={label}>التاريخ</label><DatePicker id="to-date" value={date} onChange={setDate} disabled={!!busy} /></div>
            <div><label htmlFor="to-hours" className={label}>الوقت</label><TimeField id="to-hours" value={hours} onChange={setHours} disabled={!!busy} /></div>
          </div>
          <div><label htmlFor="to-note" className={label}>الملاحظة <span className="font-normal text-muted-foreground">(اختياري، مثل الموقع أو العمل)</span></label>
            <input id="to-note" maxLength={300} disabled={!!busy} className={fieldClassName} value={note} onChange={(e) => setNote(e.target.value)} /></div>
          {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!ok || !!busy} className="h-11 rounded-xl px-5 text-base font-semibold">
              {busy === "form" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : editing ? <Pencil data-icon="inline-start" /> : <Plus data-icon="inline-start" />}
              {editing ? "حفظ التعديل" : "تسجيل الإضافي"}
            </Button>
            {editing && <Button type="button" variant="ghost" onClick={reset} className="h-11 rounded-xl">إلغاء التعديل</Button>}
          </div>
        </form>
      )}

      <section aria-label="ما سجّلته" className={card}>
        <h2 className="border-b border-slate-100 px-4 py-3 text-lg font-semibold sm:px-5">ما سجّلته <span className="text-sm font-normal text-muted-foreground">(آخر 120 يوماً)</span></h2>
        {entries.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
            <Clock aria-hidden="true" className="size-10 text-slate-200" strokeWidth={1.5} />
            <p className="text-sm text-slate-500">لم تسجّل إضافياً بعد.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {entries.map((x) => {
              const open = x.status === "pending" && !x.locked;
              return (
                <li key={x.id} className={cn("flex items-center gap-3 px-4 py-3 sm:px-5", editing?.id === x.id && "bg-sky-50/60")}>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold">{x.employeeName}</span>
                      <bdi dir="ltr" className="tabular-nums text-slate-500">{slashDate(x.date)}</bdi>
                      <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", x.status === "pending" ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-700")}>
                        {x.status === "pending" ? "بانتظار الاعتماد" : "معتمد"}
                      </span>
                    </p>
                    <p className="mt-0.5 text-sm text-slate-700">{hoursText(x.hours)}{x.note ? ` · ${x.note}` : ""}</p>
                    {x.status === "pending" && x.locked && <p className="text-xs text-muted-foreground">شهر {monthLabel(x.month)} مقفل</p>}
                  </div>
                  {open && (
                    <>
                      <button type="button" aria-label={`تعديل إضافي ${x.employeeName} ${slashDate(x.date)}`} disabled={!!busy} onClick={() => edit(x)}
                        className="press-feedback inline-flex size-9 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-sky-50 hover:text-sky-700"><Pencil aria-hidden="true" className="size-4" /></button>
                      <button type="button" aria-label={`حذف إضافي ${x.employeeName} ${slashDate(x.date)}`} disabled={!!busy} onClick={() => void remove(x)}
                        className="press-feedback -me-2 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-slate-300 hover:bg-red-50 hover:text-red-600">
                        {busy === x.id ? <Loader2 className="size-4 animate-spin" /> : <Trash2 aria-hidden="true" className="size-4" />}</button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, CirclePause, CirclePlay, Ellipsis, Loader2, Pencil, Plus, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { ChoiceSelect } from "./ui/choice-select";
import { Combobox } from "./ui/combobox";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { SegmentedControl } from "./ui/segmented-control";
import { fieldClassName } from "./ui/field";
import { DatePicker } from "./date-picker";
import { pmFetch } from "./pm-client";
import { slashDate } from "@/lib/dates";
import { DEFAULT_PM_CHECKS, FREQUENCY_LABEL, PM_FREQUENCIES, PM_TARGETS, TARGET_LABEL, type PmFrequency, type PmSchedule, type PmTargetKind } from "@/lib/pm-types";

type Option = { id: string; label: string; clientName: string };
type Targets = Record<PmTargetKind, Option[]>;
type Tech = { id: string; name: string };
const NONE = "none";
const PLACEHOLDER: Record<PmTargetKind, string> = { contract: "رقم العقد أو اسم العميل", building: "اسم المبنى أو العميل", elevator: "المصعد أو المبنى أو العميل" };
const lines = (t: string) => [...new Set(t.split("\n").map((l) => l.trim()).filter(Boolean))];

/** ما يرسله PATCH: الجدول كاملاً (الإيقاف والاستئناف يعيدان بقية حقوله كما هي) */
const payload = (s: PmSchedule) => ({ title: s.title, frequency: s.frequency, startDate: s.startDate, endDate: s.endDate, assignedTo: s.assignedTo, checklist: s.checklist, notes: s.notes, active: s.active });

export function PmSchedules({ schedules, targets, technicians, today, canManage }: { schedules: PmSchedule[]; targets: Targets; technicians: Tech[]; today: string; canManage: boolean }) {
  const router = useRouter();
  const [edit, setEdit] = useState<PmSchedule | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  async function act(s: PmSchedule, run: () => Promise<unknown>, message: string) {
    setBusy(s.id);
    try { await run(); toast.success(message); router.refresh(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }
  return (
    <section aria-labelledby="pm-schedules" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="pm-schedules" className="text-lg font-bold">جداول الصيانة <span className="text-sm font-medium tabular-nums text-muted-foreground">({schedules.length})</span></h2>
        {canManage && <Button size="action" onClick={() => setEdit("new")}><Plus data-icon="inline-start" />جدول جديد</Button>}
      </div>
      {schedules.length === 0 ? (
        <div className="rounded-3xl bg-white px-4 py-10 text-center shadow-sm ring-1 ring-black/5">
          <p className="font-semibold">لا توجد جداول بعد</p>
          <p className="mt-1 text-sm text-muted-foreground">أنشئ جدولاً لعقد أو مبنى أو مصعد، وتُضاف زياراته تلقائياً في مواعيدها.</p>
        </div>
      ) : (
        <ul className="divide-y divide-border/40 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
          {schedules.map((s) => (
            <li key={s.id} className="flex items-start gap-3 px-4 py-3.5 md:px-5">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold">{s.title}</span>
                  <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold">{FREQUENCY_LABEL[s.frequency]}</span>
                  {!s.active ? <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">موقوف</span>
                    : !s.live && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">العقد غير فعّال</span>}
                  {s.overdue > 0 && <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">{s.overdue} متأخرة</span>}
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground">{TARGET_LABEL[s.target]}: {s.targetLabel || "—"}{s.clientName && ` · ${s.clientName}`}</p>
                <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground [&_span]:inline-flex [&_span]:items-center [&_span]:gap-1">
                  <span><CalendarClock aria-hidden="true" className="size-3.5" />{s.nextDate ? `الموعد المفتوح: ${slashDate(s.nextDate)}` : "لا موعد مفتوح"}</span>
                  {s.lastDone && <span>آخر زيارة: {slashDate(s.lastDone)}</span>}
                  <span><UserRound aria-hidden="true" className="size-3.5" />{s.assignedName || "بلا فني"}</span>
                </p>
              </div>
              {canManage && (
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <button type="button" aria-label={`إجراءات: ${s.title}`} disabled={busy === s.id} className="press-feedback flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary disabled:opacity-50">
                      {busy === s.id ? <Loader2 className="size-5 animate-spin" /> : <Ellipsis className="size-5" />}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem onSelect={() => setEdit(s)}><Pencil />تعديل</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void act(s, () => pmFetch(`/api/pm/schedules/${s.id}`, "PATCH", { ...payload(s), active: !s.active }), s.active ? "أُوقف الجدول" : "استُؤنف الجدول")}>
                      {s.active ? <><CirclePause />إيقاف</> : <><CirclePlay />استئناف</>}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => { if (window.confirm(`حذف جدول «${s.title}» ومواعيده التي لم تبدأ؟`)) void act(s, () => pmFetch(`/api/pm/schedules/${s.id}`, "DELETE"), "حُذف الجدول"); }}><Trash2 />حذف</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={edit !== null} onOpenChange={(o) => { if (!o) setEdit(null); }}>
        {edit && <ScheduleForm key={edit === "new" ? "new" : edit.id} schedule={edit === "new" ? null : edit} targets={targets} technicians={technicians} today={today}
          onDone={(m) => { setEdit(null); toast.success(m); router.refresh(); }} />}
      </Dialog>
    </section>
  );
}

function ScheduleForm({ schedule: s, targets, technicians, today, onDone }: { schedule: PmSchedule | null; targets: Targets; technicians: Tech[]; today: string; onDone: (message: string) => void }) {
  const [target, setTarget] = useState<PmTargetKind>("contract");
  const [picked, setPicked] = useState<Option | null>(null);
  const [title, setTitle] = useState(s?.title ?? "صيانة وقائية");
  const [frequency, setFrequency] = useState<PmFrequency>(s?.frequency ?? "quarterly");
  const [startDate, setStart] = useState(s?.startDate ?? today);
  const [endDate, setEnd] = useState(s?.endDate ?? "");
  const [assignedTo, setAssigned] = useState(s?.assignedTo ?? NONE);
  const [checks, setChecks] = useState((s?.checklist ?? DEFAULT_PM_CHECKS).join("\n"));
  const [notes, setNotes] = useState(s?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // فني الجدول الحالي يبقى في القائمة ولو فقد الصلاحية، فلا يتغيّر بلا قصد
  const techs = s?.assignedTo && !technicians.some((t) => t.id === s.assignedTo) ? [...technicians, { id: s.assignedTo, name: s.assignedName }] : technicians;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!s && !picked) { setErr(`اختر ال${TARGET_LABEL[target]}`); return; }
    setBusy(true); setErr(null);
    const body = { title, frequency, startDate, endDate: endDate || null, assignedTo: assignedTo === NONE ? null : assignedTo, checklist: lines(checks), notes };
    try {
      if (s) await pmFetch(`/api/pm/schedules/${s.id}`, "PATCH", { ...body, active: s.active });
      else await pmFetch("/api/pm/schedules", "POST", { ...body, target, targetId: picked!.id });
      onDone(s ? "حُفظ الجدول" : "أُنشئ الجدول وأُضيفت زيارته القادمة");
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  const label = "mb-1.5 block text-sm font-semibold";
  return (
    <DialogContent dir="rtl" closeDisabled={busy} className="sm:max-w-xl"
      onEscapeKeyDown={(e) => { if (busy || document.activeElement?.getAttribute("aria-expanded") === "true") e.preventDefault(); }}>
      <DialogHeader>
        <DialogTitle>{s ? "تعديل جدول الصيانة" : "جدول صيانة وقائية جديد"}</DialogTitle>
        <DialogDescription>{s ? `${TARGET_LABEL[s.target]}: ${s.targetLabel}` : "تُضاف الزيارات تلقائياً في مواعيدها، والجمعة تُنقل إلى السبت."}</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="contents">
        <DialogBody className="-mx-1 space-y-4 px-1">
          {!s && (
            <div className="space-y-2">
              <SegmentedControl label="الجدول لـ" value={target} onChange={(t) => { setTarget(t); setPicked(null); }} options={PM_TARGETS.map((t) => ({ value: t, label: TARGET_LABEL[t] }))} />
              <label htmlFor="pm-target" className="sr-only">{TARGET_LABEL[target]}</label>
              <Combobox key={target} id="pm-target" inline items={targets[target]} value={picked} onChange={setPicked} onQueryChange={() => setErr(null)}
                getKey={(o) => o.id} getLabel={(o) => o.label} getSearchText={(o) => [o.label, o.clientName]} placeholder={PLACEHOLDER[target]}
                renderItem={(o) => <><span className="block truncate">{o.label}</span><span className="block truncate text-xs text-muted-foreground">{o.clientName}</span></>}
                emptyText={target === "contract" ? "لا عقد فعّال مطابق بزيارات دورية" : "لا توجد نتائج"} />
              {target === "contract" && <p className="text-xs leading-relaxed text-muted-foreground">زيارات العقد الشهرية تُنشأ تلقائياً في «الزيارات الدورية». استعمل هذا الجدول لصيانة أعمق بدورية أخرى حتى لا تتكرر الزيارة.</p>}
            </div>
          )}
          <div><label htmlFor="pm-title" className={label}>اسم الجدول</label><input id="pm-title" required maxLength={200} className={fieldClassName} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="pm-freq" className={label}>الدورية</label><ChoiceSelect id="pm-freq" value={frequency} onValueChange={setFrequency} options={PM_FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_LABEL[f] }))} /></div>
            <div><label htmlFor="pm-tech" className={label}>الفني</label><ChoiceSelect id="pm-tech" value={assignedTo} onValueChange={setAssigned} options={[{ value: NONE, label: "بلا فني محدد" }, ...techs.map((t) => ({ value: t.id, label: t.name }))]} /></div>
            <div><label htmlFor="pm-start" className={label}>أول موعد</label><DatePicker id="pm-start" value={startDate} onChange={setStart} /></div>
            <div>
              <label htmlFor="pm-end" className={label}>آخر موعد (اختياري)</label>
              <DatePicker id="pm-end" value={endDate} onChange={setEnd} min={startDate} placeholder="بلا نهاية" />
              {endDate && <button type="button" className="press-feedback mt-1 min-h-9 text-sm font-medium text-primary" onClick={() => setEnd("")}>إزالة النهاية</button>}
            </div>
          </div>
          {startDate < today && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">تُحسب المواعيد من هذا التاريخ، ولا تُنشأ زيارات للمواعيد التي مضت.</p>}
          <div>
            <label htmlFor="pm-checks" className={label}>بنود الفحص لكل مصعد (بند في كل سطر)</label>
            <textarea id="pm-checks" required rows={8} className={`${fieldClassName} h-auto resize-y py-2.5 leading-relaxed`} value={checks} onChange={(e) => setChecks(e.target.value)} />
            <p className="mt-1 text-xs text-muted-foreground">{lines(checks).length} بنداً. التعديل يسري على الزيارات التي لم تبدأ.</p>
          </div>
          <div><label htmlFor="pm-notes" className={label}>ملاحظات للفني (داخلية)</label><textarea id="pm-notes" rows={2} maxLength={2000} className={`${fieldClassName} h-auto resize-y py-2.5`} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          {err && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
        </DialogBody>
        <DialogFooter><Button type="submit" size="lg" disabled={busy} className="w-full rounded-xl px-6 text-base font-bold sm:w-auto">{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{s ? "حفظ" : "إنشاء الجدول"}</Button></DialogFooter>
      </form>
    </DialogContent>
  );
}

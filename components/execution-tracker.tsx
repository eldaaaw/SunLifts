"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CalendarPlus, Check, CircleCheck, Layers, Loader2, Trash2, Undo2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Select } from "@/components/ui/select";
import { fieldClassName } from "@/components/ui/field";
import { DatePicker } from "@/components/date-picker";
import { slashDate } from "@/lib/dates";
import { withSections } from "@/lib/quote-sections";
import {
  EXECUTION_LABEL, EXECUTION_STATUSES, EXECUTION_TONE, completionFor, overallCompletion,
  type ExecutionStatus, type ExecutionTask, type ExecutionVisit,
} from "@/lib/execution-types";

type SaveState = "saving" | "saved" | "error";
const qty = (n: number) => String(n);

async function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.issues?.[0]?.message ?? j.error ?? "تعذّر الحفظ. أعد المحاولة.");
  return j as T;
}

/** شارة الحالة: نقطة لون ونص هادئ (للقراءة فقط ولملخص الحالات) */
export function StatusBadge({ status, count }: { status: ExecutionStatus; count?: number }) {
  const t = EXECUTION_TONE[status];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap" style={{ background: t.bg, color: t.text }}>
      <i aria-hidden="true" className="size-1.5 rounded-full" style={{ background: t.dot }} />
      {EXECUTION_LABEL[status]}{count !== undefined && <span className="tabular-nums opacity-80">{count}</span>}
    </span>
  );
}

/**
 * متابعة تنفيذ عرض معمَّد: إنجاز إجمالي (متوسط نسب البنود القائمة) وعدد البنود في كل حالة، ثم البنود مجمّعة بمراحلها.
 * كل تعديل يُحفظ وحده: الحالة فوراً، والنسبة عند مغادرة حقلها أو Enter، والملاحظات بعد توقف الكتابة. تغيير الحالة يرفع النسبة
 * إلى المقترحة لها (completionFor). البنود التي لم تعد في العرض بعد تعديله تظهر أخيراً للقراءة فقط.
 */
export function ExecutionTracker({ rootId, initial, canEdit }: { rootId: string; initial: ExecutionTask[]; canEdit: boolean }) {
  const [tasks, setTasks] = useState(initial);
  const [saving, setSaving] = useState<Record<string, SaveState>>({});
  const [notes, setNotes] = useState<Record<string, string>>(() => Object.fromEntries(initial.map((t) => [t.id, t.notes])));
  const [pct, setPct] = useState<Record<string, string>>(() => Object.fromEntries(initial.map((t) => [t.id, String(t.completion)])));
  const [said, setSaid] = useState("");
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);

  const live = tasks.filter((t) => !t.orphaned), orphans = tasks.filter((t) => t.orphaned);
  const overall = overallCompletion(tasks);
  const counts = EXECUTION_STATUSES.map((s) => [s, live.filter((t) => t.status === s).length] as const).filter(([, n]) => n > 0);

  async function patch(id: string, body: { status?: ExecutionStatus; completion?: number; notes?: string }) {
    const before = tasks.find((t) => t.id === id)!;
    // تحديث متفائل، ويُسترجع عند الفشل
    const status = body.status ?? before.status;
    const completion = body.completion ?? (body.status && body.status !== before.status ? completionFor(body.status, before.completion) : before.completion);
    setTasks((all) => all.map((t) => (t.id === id ? { ...t, status, completion, notes: body.notes ?? t.notes } : t)));
    setPct((p) => ({ ...p, [id]: String(completion) }));
    setSaving((s) => ({ ...s, [id]: "saving" }));
    try {
      const saved = await send<ExecutionTask>(`/api/executions/${rootId}/tasks/${id}`, "PATCH", body);
      setTasks((all) => all.map((t) => (t.id === id ? { ...saved, notes: body.notes === undefined ? t.notes : saved.notes } : t)));
      setPct((p) => ({ ...p, [id]: String(saved.completion) }));
      setSaving((s) => ({ ...s, [id]: "saved" }));
      setSaid(`حُفظ: ${before.description}`);
    } catch (x) {
      setTasks((all) => all.map((t) => (t.id === id ? before : t)));
      setPct((p) => ({ ...p, [id]: String(before.completion) }));
      setSaving((s) => ({ ...s, [id]: "error" }));
      toast.error((x as Error).message);
    }
  }
  function commitPct(t: ExecutionTask) {
    const raw = (pct[t.id] ?? "").trim(), n = Number(raw);
    if (raw === "" || !Number.isInteger(n) || n < 0 || n > 100) { setPct((p) => ({ ...p, [t.id]: String(t.completion) })); if (raw !== String(t.completion)) toast.error("النسبة رقم صحيح بين 0 و100"); return; }
    if (n !== t.completion) void patch(t.id, { completion: n });
  }
  function editNotes(t: ExecutionTask, v: string) {
    setNotes((m) => ({ ...m, [t.id]: v }));
    clearTimeout(timers.current[t.id]);
    timers.current[t.id] = setTimeout(() => { if (v !== t.notes) void patch(t.id, { notes: v }); }, 900);
  }
  function flushNotes(t: ExecutionTask) {
    clearTimeout(timers.current[t.id]);
    const v = notes[t.id] ?? "";
    if (v !== t.notes) void patch(t.id, { notes: v });
  }

  const row = (t: ExecutionTask, readOnly: boolean) => {
    const tone = EXECUTION_TONE[t.status], st = saving[t.id];
    const off = readOnly || !canEdit;
    return (
      <li key={t.id} className="grid gap-3 py-4 first:pt-1 lg:grid-cols-[minmax(12rem,1.3fr)_11rem_12.5rem_minmax(11rem,1fr)] lg:items-center lg:gap-4 lg:py-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">{t.description}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
            <span><bdi dir="ltr" className="tabular-nums">{qty(t.quantity)}</bdi> {t.unit}</span>
            {st === "saving" && <span className="inline-flex items-center gap-1"><Loader2 aria-hidden="true" className="size-3 animate-spin" />جارٍ الحفظ</span>}
            {st === "saved" && <span className="inline-flex items-center gap-1 text-[#344e41]"><Check aria-hidden="true" className="size-3" />حُفظ</span>}
            {st === "error" && <span className="text-red-700">لم يُحفظ</span>}
          </p>
        </div>
        {/* الحالة: قائمة بنقطة لونها، أو شارة للقراءة فقط */}
        <div className="flex items-center gap-2 lg:block">
          <span className="w-16 shrink-0 text-xs text-slate-500 lg:sr-only">الحالة</span>
          {off ? <StatusBadge status={t.status} /> : (
            <div className="relative min-w-0 flex-1">
              <i aria-hidden="true" className="pointer-events-none absolute start-3.5 top-1/2 z-10 size-2 -translate-y-1/2 rounded-full" style={{ background: tone.dot }} />
              <Select aria-label={`حالة ${t.description}`} value={t.status} onChange={(e) => void patch(t.id, { status: e.target.value as ExecutionStatus })}
                className="min-h-10 ps-8 text-sm font-medium" style={{ color: tone.text }}>
                {EXECUTION_STATUSES.map((s) => <option key={s} value={s}>{EXECUTION_LABEL[s]}</option>)}
              </Select>
            </div>
          )}
        </div>
        {/* الإنجاز: شريط ونسبة قابلة للكتابة */}
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-xs text-slate-500 lg:sr-only">الإنجاز</span>
          <Progress value={t.completion} aria-label={`نسبة إنجاز ${t.description}`} className="flex-1"
            indicatorClassName={t.status === "failed" ? "bg-red-500" : undefined} />
          {off ? <span className="w-12 text-end text-sm font-semibold tabular-nums">{t.completion}%</span> : (
            <div className="relative w-[4.5rem] shrink-0">
              <input aria-label={`نسبة إنجاز ${t.description} (0 إلى 100)`} inputMode="numeric" dir="ltr" value={pct[t.id] ?? ""}
                onChange={(e) => setPct((p) => ({ ...p, [t.id]: e.target.value.replace(/[^\d]/g, "").slice(0, 3) }))}
                onBlur={() => commitPct(t)} onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                className={cn(fieldClassName, "min-h-10 pe-7 ps-2.5 text-center text-sm font-semibold tabular-nums")} />
              <span aria-hidden="true" className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
            </div>
          )}
        </div>
        {/* الملاحظات */}
        <div className="flex items-center gap-2 lg:block">
          <span className="w-16 shrink-0 text-xs text-slate-500 lg:sr-only">الملاحظات</span>
          {off ? <p className="min-w-0 flex-1 text-sm text-slate-600">{t.notes || <span className="text-slate-400">—</span>}</p> : (
            <input aria-label={`ملاحظات ${t.description}`} placeholder="ملاحظة (اختياري)" maxLength={2000} value={notes[t.id] ?? ""}
              onChange={(e) => editNotes(t, e.target.value)} onBlur={() => flushNotes(t)}
              className={cn(fieldClassName, "min-h-10 min-w-0 flex-1 text-sm")} />
          )}
        </div>
      </li>
    );
  };

  // المراحل بترتيب الأصناف في العرض (lib/quote-sections.ts)، ولكل مرحلة متوسط إنجازها
  const groups: { title: string; items: ExecutionTask[] }[] = [];
  for (const r of withSections(live)) {
    if (r.kind === "header") groups.push({ title: r.title, items: [] });
    else { if (!groups.length) groups.push({ title: "أصناف العرض", items: [] }); groups[groups.length - 1].items.push(r.item); }
  }

  return (
    <div className="space-y-6">
      {/* الإنجاز الإجمالي */}
      <section aria-labelledby="ex-overall" className="rounded-3xl border border-[#dad7cd] bg-white p-5 shadow-sm sm:p-6 dark:bg-slate-900">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="ex-overall" className="text-sm font-medium text-slate-600">الإنجاز الإجمالي</h2>
            <p className="mt-1 text-4xl font-bold tracking-tight text-[#344e41] tabular-nums" aria-live="polite"><bdi dir="ltr">{overall}%</bdi></p>
          </div>
          <p className="text-sm text-slate-500">
            <span className="tabular-nums">{live.filter((t) => t.status === "operational").length}</span> من <span className="tabular-nums">{live.length}</span> بنداً تم تشغيلها
          </p>
        </div>
        <Progress value={overall} aria-label="الإنجاز الإجمالي" className="mt-4 h-2.5" />
        {counts.length > 0 && <div className="mt-4 flex flex-wrap gap-1.5">{counts.map(([s, n]) => <StatusBadge key={s} status={s} count={n} />)}</div>}
      </section>
      <p role="status" className="sr-only">{said}</p>

      {live.length === 0 && (
        <p className="rounded-3xl bg-white p-8 text-center text-sm text-slate-500 shadow-sm ring-1 ring-black/5">لا أصناف في هذا العرض.</p>
      )}

      {groups.map((g, gi) => {
        const avg = overallCompletion(g.items);
        return (
          <section key={gi} aria-label={`المرحلة: ${g.title}`} className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5 dark:bg-slate-900">
            <header className="flex flex-wrap items-center gap-3 border-b border-[#dad7cd] bg-[#dad7cd]/25 px-4 py-3 sm:px-5">
              <Layers aria-hidden="true" className="size-4 text-[#344e41]" />
              <h3 className="min-w-0 flex-1 text-base font-bold text-slate-900 dark:text-white">{g.title}</h3>
              <span className="text-xs text-slate-500"><span className="tabular-nums">{g.items.length}</span> بند</span>
              <div className="flex w-36 items-center gap-2">
                <Progress value={avg} aria-label={`إنجاز ${g.title}`} />
                <span className="w-9 text-end text-xs font-semibold text-[#344e41] tabular-nums">{avg}%</span>
              </div>
            </header>
            <div className="px-4 sm:px-5">
              <div aria-hidden="true" className="hidden gap-4 border-b border-slate-100 pt-3 pb-2 text-xs font-medium text-slate-500 lg:grid lg:grid-cols-[minmax(12rem,1.3fr)_11rem_12.5rem_minmax(11rem,1fr)]">
                <span>البند</span><span>الحالة</span><span>الإنجاز</span><span>الملاحظات</span>
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">{g.items.map((t) => row(t, false))}</ul>
            </div>
          </section>
        );
      })}

      {orphans.length > 0 && (
        <section aria-labelledby="ex-orphans" className="rounded-3xl bg-white/70 px-4 py-3 shadow-sm ring-1 ring-amber-200 sm:px-5">
          <h3 id="ex-orphans" className="flex items-center gap-2 pt-1 text-sm font-semibold text-amber-800"><AlertTriangle aria-hidden="true" className="size-4" />بنود لم تعد في عرض السعر بعد تعديله</h3>
          <p className="text-xs text-slate-500">تبقى حالتها وملاحظاتها للرجوع إليها، ولا تدخل في نسبة الإنجاز.</p>
          <ul className="divide-y divide-slate-100 opacity-80">{orphans.map((t) => row(t, true))}</ul>
        </section>
      )}
    </div>
  );
}

/** زيارات التركيب: تُجدوَل هنا وتظهر في تقويم الزيارات بلون التركيب. «تمت» تعلّمها منجزة دون حذفها */
export function ExecutionVisits({ rootId, initial, canEdit, today }: { rootId: string; initial: ExecutionVisit[]; canEdit: boolean; today: string }) {
  const router = useRouter();
  const [visits, setVisits] = useState(initial);
  const [date, setDate] = useState(""); const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function add() {
    if (!date) return;
    setBusy("add");
    try {
      const v = await send<ExecutionVisit>(`/api/executions/${rootId}/visits`, "POST", { date, note });
      setVisits((all) => [...all, v].sort((a, b) => a.date.localeCompare(b.date)));
      setDate(""); setNote("");
      toast.success("جُدولت زيارة التركيب", { description: "تظهر في تقويم الزيارات." });
      router.refresh();
    } catch (x) { toast.error((x as Error).message); } finally { setBusy(null); }
  }
  async function toggle(v: ExecutionVisit) {
    const status = v.status === "done" ? "scheduled" : "done";
    setBusy(v.id);
    try { await send(`/api/executions/${rootId}/visits/${v.id}`, "PATCH", { status }); setVisits((all) => all.map((x) => (x.id === v.id ? { ...x, status } : x))); }
    catch (x) { toast.error((x as Error).message); } finally { setBusy(null); }
  }
  async function remove(v: ExecutionVisit) {
    if (!confirm(`حذف زيارة التركيب بتاريخ ${slashDate(v.date)}؟`)) return;
    setBusy(v.id);
    try { await send(`/api/executions/${rootId}/visits/${v.id}`, "DELETE"); setVisits((all) => all.filter((x) => x.id !== v.id)); }
    catch (x) { toast.error((x as Error).message); } finally { setBusy(null); }
  }

  return (
    <section aria-labelledby="ex-visits" className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5 sm:p-6 dark:bg-slate-900">
      <h2 id="ex-visits" className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white">
        <i aria-hidden="true" className="size-2.5 rounded-full bg-[#344e41]" />زيارات التركيب
      </h2>
      <p className="mt-0.5 text-sm text-slate-500">تظهر في تقويم الزيارات بلون التركيب الأخضر الداكن.</p>
      {visits.length === 0 ? <p className="py-6 text-center text-sm text-slate-400">لا زيارات تركيب مجدولة بعد.</p> : (
        <ul className="mt-3 divide-y divide-slate-100">
          {visits.map((v) => {
            const done = v.status === "done", past = !done && v.date < today;
            return (
              <li key={v.id} className="flex items-center gap-3 py-3">
                <span aria-hidden="true" className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", done ? "bg-[#dad7cd] text-[#344e41]" : "bg-[#344e41] text-white")}>
                  {done ? <CircleCheck className="size-4" /> : <CalendarPlus className="size-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm font-semibold", done && "text-slate-500 line-through decoration-slate-300")}><bdi dir="ltr" className="tabular-nums">{slashDate(v.date)}</bdi>
                    {done ? <span className="ms-2 text-xs font-medium text-[#344e41] no-underline">تمت</span> : past ? <span className="ms-2 text-xs font-medium text-amber-700">فات موعدها</span> : null}
                  </p>
                  {v.note && <p className="truncate text-xs text-slate-500">{v.note}</p>}
                </div>
                {canEdit && (
                  <span className="flex shrink-0 items-center">
                    <Button type="button" variant="ghost" size="icon-lg" className="size-10 rounded-full text-slate-500" disabled={!!busy}
                      aria-label={done ? `إعادة زيارة ${v.date} مجدولة` : `تمت زيارة ${v.date}`} title={done ? "إعادتها مجدولة" : "تمت الزيارة"} onClick={() => void toggle(v)}>
                      {busy === v.id ? <Loader2 className="animate-spin" /> : done ? <Undo2 /> : <Check />}
                    </Button>
                    <Button type="button" variant="ghost" size="icon-lg" className="size-10 rounded-full text-slate-400 hover:bg-red-50 hover:text-red-600" disabled={!!busy}
                      aria-label={`حذف زيارة ${v.date}`} onClick={() => void remove(v)}><Trash2 /></Button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canEdit && (
        <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-[12rem_1fr_auto] sm:items-end">
          <div><label htmlFor="ex-visit-date" className="mb-1.5 block text-sm font-medium">التاريخ</label><DatePicker id="ex-visit-date" value={date} onChange={setDate} disabled={!!busy} /></div>
          <div><label htmlFor="ex-visit-note" className="mb-1.5 block text-sm font-medium">ملاحظة <span className="font-normal text-slate-400">(اختياري)</span></label>
            <input id="ex-visit-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} disabled={!!busy} placeholder="مثل: تركيب السكك والأبواب" className={fieldClassName} /></div>
          <Button type="button" className="h-11 rounded-xl bg-[#344e41] px-5 font-semibold text-white hover:bg-[#2b4035]" disabled={!date || !!busy} onClick={() => void add()}>
            {busy === "add" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <CalendarPlus data-icon="inline-start" />}جدولة زيارة
          </Button>
        </div>
      )}
    </section>
  );
}

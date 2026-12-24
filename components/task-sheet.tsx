"use client";

import { nameInitial } from "@/lib/arabic-search";
import { useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { cn } from "cn";
import { Check, Circle, CircleCheck, FileText, Loader2, Plus, Search, Trash, User, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { searchItems } from "@/lib/arabic-search";
import { contractNumberText } from "@/lib/serial";
import type { ContractOption, Task, TaskOption, TaskPerson } from "@/lib/tasks";

/* ورقة المهمة (جديدة أو تعديل): تنزلق من حافة النهاية (اليسار في RTL) على الشاشات الواسعة،
   وورقة سفلية على الجوال، والصفحة تبقى ظاهرة خلف خلفية زجاجية. زر الإضافة ثابت في أسفلها.
   المدير يعيّن مسؤولين متعددين للمهمة ومسؤولاً لكل مهمة فرعية؛ وغيره يرى الإسناد ولا يغيّره (يُفرض في الخادم). */

export type TaskSheetMe = { id: string; name: string; isAdmin: boolean };
type Link = { kind: "client" | "contract"; id: string } | null;
/** key ثابت للعرض؛ id = null لمهمة فرعية لم تُحفظ بعد */
type Sub = { key: string; id: string | null; title: string; done: boolean; assigneeId: string | null };

const lbl = "mb-1.5 block text-sm font-medium";
// أساس واحد لكل حقول الورقة (Apple): بلا حدود، خلفية رمادية خفيفة، زوايا ناعمة، 44px على الأقل،
// والتركيز هالة هادئة لا حدّ صلب. text-base (16px) يمنع تكبير Safari التلقائي على الجوال
const soft = "w-full min-h-[44px] rounded-xl border-0 bg-secondary/30 px-3.5 text-base outline-none transition-shadow duration-150 placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-primary/30 aria-invalid:ring-2 aria-invalid:ring-destructive/30 disabled:cursor-not-allowed disabled:opacity-60";
const optional = <span className="font-normal text-muted-foreground">(اختياري)</span>;
const errText = (x: unknown) => (x instanceof Error ? x.message : "تعذّر الحفظ");
const Spinner = () => <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />;
// الحرف الأول من الاسم، متجاوزاً «ال» التعريف (المصطفى => م)
const initial = nameInitial;
let seq = 0;
const newKey = () => `new-${++seq}`;

async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "تعذّر الاتصال بالخادم. أعد المحاولة.");
  return j;
}

export function TaskSheet({ open, task, users, clients, contracts, me, today, onOpenChange, onSaved }: {
  open: boolean; task: Task | null; users: TaskOption[]; clients: TaskOption[]; contracts: ContractOption[];
  me: TaskSheetMe; today: string; onOpenChange: (o: boolean) => void; onSaved: () => void;
}) {
  const blank = () => ({ title: "", notes: "", dueDate: today, dueTime: "", high: false, assigneeIds: [me.id], subtasks: [] as Sub[], link: null as Link });
  const fromTask = (t: Task) => ({
    title: t.title, notes: t.notes, dueDate: t.dueDate, dueTime: t.dueTime ?? "", high: t.high,
    assigneeIds: t.assignees.map((a) => a.id),
    subtasks: t.subtasks.map((s): Sub => ({ key: s.id, id: s.id, title: s.title, done: s.done, assigneeId: s.assigneeId })),
    link: (t.contractId ? { kind: "contract", id: t.contractId } : t.clientId ? { kind: "client", id: t.clientId } : null) as Link,
  });
  const [f, setF] = useState(() => (task ? fromTask(task) : blank()));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [draftSub, setDraftSub] = useState("");
  const [titleErr, setTitleErr] = useState(false);
  const title = useRef<HTMLInputElement>(null);
  // كل فتح يبدأ من بيانات المهمة (أو نموذج فارغ)؛ الإغلاق لا يمسح النموذج قبل انتهاء حركة الانزلاق
  const [seen, setSeen] = useState({ open, task });
  if (open !== seen.open || (open && task?.id !== seen.task?.id)) {
    setSeen({ open, task });
    if (open) { setF(task ? fromTask(task) : blank()); setErr(null); setDraftSub(""); setTitleErr(false); }
  }

  const canDelete = !!task && (me.isAdmin || task.createdBy === me.id);
  // كل من قد يظهر اسمه: الفريق، ومن أُسند إليه سابقاً وإن أوقف حسابه (وغير المدير لا يستلم قائمة الفريق)
  const people = useMemo(() => {
    const all = new Map<string, string>([[me.id, me.name], ...users.map((u): [string, string] => [u.id, u.name])]);
    task?.assignees.forEach((a) => { if (!all.has(a.id)) all.set(a.id, a.name); });
    task?.subtasks.forEach((s) => { if (s.assigneeId && !all.has(s.assigneeId)) all.set(s.assigneeId, s.assigneeName ?? "مستخدم سابق"); });
    return all;
  }, [users, task, me.id, me.name]);
  const nameOf = (id: string) => people.get(id) ?? "مستخدم سابق";
  // مهمة قديمة مرتبطة بعقد لم يعد في القائمة (أُلغي): يبقى ظاهراً
  const contractList = task?.contractId && !contracts.some((c) => c.id === task.contractId)
    ? [...contracts, { id: task.contractId, serial: task.contractSerial ?? "", legacy: null, internalName: null, client: task.clientName ?? "", site: "" }] : contracts;

  const setSubs = (fn: (s: Sub[]) => Sub[]) => setF((x) => ({ ...x, subtasks: fn(x.subtasks) }));
  function addSub() {
    const t = draftSub.replace(/\s+/g, " ").trim();
    if (!t) return;
    setSubs((s) => [...s, { key: newKey(), id: null, title: t.slice(0, 200), done: false, assigneeId: null }]);
    setDraftSub("");
  }

  function close(o: boolean) { if (!busy) onOpenChange(o); }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!f.title.trim()) { setTitleErr(true); title.current?.focus(); return; }
    setBusy(true); setErr(null);
    const body = {
      title: f.title, notes: f.notes, dueDate: f.dueDate, dueTime: f.dueTime || null, high: f.high, assigneeIds: f.assigneeIds,
      subtasks: f.subtasks.map((s) => ({ id: s.id, title: s.title, done: s.done, assigneeId: s.assigneeId })),
      clientId: f.link?.kind === "client" ? f.link.id : null, contractId: f.link?.kind === "contract" ? f.link.id : null,
    };
    try {
      await api(task ? `/api/tasks/${task.id}` : "/api/tasks", task ? "PATCH" : "POST", body);
      toast.success(task ? "حُفظت المهمة" : "أُضيفت المهمة");
      setBusy(false);
      onOpenChange(false);
      onSaved();
    } catch (x) { setErr(errText(x)); setBusy(false); }
  }
  async function remove() {
    if (!task) return;
    setBusy(true);
    try {
      await api(`/api/tasks/${task.id}`, "DELETE");
      toast.success("حُذفت المهمة");
      setBusy(false); setConfirmDelete(false);
      onOpenChange(false);
      onSaved();
    } catch (x) { toast.error(errText(x)); setBusy(false); }
  }
  const doneCount = f.subtasks.filter((s) => s.done).length;

  return (
    <Sheet open={open} onOpenChange={close}>
      <SheetContent showCloseButton={false} overlayClassName="bg-black/40 supports-backdrop-filter:backdrop-blur-sm" className="md:w-[30rem]"
        onOpenAutoFocus={(e) => { e.preventDefault(); title.current?.focus(); }}
        // Esc يغلق قائمة البحث المفتوحة أولاً، لا الورقة كلها
        onEscapeKeyDown={(e) => { if (busy || (e.target as HTMLElement | null)?.getAttribute?.("aria-expanded") === "true") e.preventDefault(); }}>
        {/* الرأس: العنوان في البداية (يمين)، والإغلاق في الجهة المقابلة */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/40 px-6 py-4">
          <div className="min-w-0">
            <SheetTitle className="text-xl font-bold">{task ? "تفاصيل المهمة" : "مهمة جديدة"}</SheetTitle>
            <SheetDescription className="sr-only">{task ? "عدّل المهمة أو احذفها." : "أدخل المهمة وموعدها والمسؤولين عنها."}</SheetDescription>
          </div>
          <SheetClose asChild>
            <button type="button" aria-label="إغلاق" disabled={busy}
              className="relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-secondary/50 text-foreground/70 transition-colors after:absolute after:-inset-1.5 after:content-[''] hover:bg-secondary hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50">
              <X aria-hidden="true" className="size-4" />
            </button>
          </SheetClose>
        </div>

        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <fieldset disabled={busy} className="flex min-w-0 flex-col gap-6 p-6">
              <div>
                <label htmlFor="task-title" className="sr-only">عنوان المهمة</label>
                <input ref={title} id="task-title" maxLength={200} placeholder="عنوان المهمة" autoComplete="off"
                  aria-invalid={titleErr || undefined} aria-describedby={titleErr ? "task-title-error" : undefined}
                  className={cn(soft, "h-12 text-lg font-medium placeholder:text-muted-foreground")}
                  value={f.title} onChange={(e) => { setF({ ...f, title: e.target.value }); setTitleErr(false); }} />
                {titleErr && <p id="task-title-error" role="alert" className="mt-1.5 text-sm text-red-700">اكتب عنوان المهمة.</p>}
              </div>

              <div>
                <label htmlFor="task-notes" className={lbl}>التفاصيل {optional}</label>
                <textarea id="task-notes" maxLength={2000} placeholder="أضف وصفاً أو ملاحظات…"
                  className={cn(soft, "min-h-[120px] resize-y py-3 leading-7")}
                  value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
              </div>

              {/* المهام الفرعية: إضافة سريعة بـ Enter، ولكل منها دائرة إنجاز ومسؤول */}
              <section aria-labelledby="subtasks-title">
                <h3 id="subtasks-title" className="mb-3 flex items-baseline gap-2 text-sm font-medium text-muted-foreground">
                  المهام الفرعية
                  {f.subtasks.length > 0 && <span className="text-xs tabular-nums">{doneCount}/{f.subtasks.length}</span>}
                </h3>
                {f.subtasks.length > 0 && (
                  <ul className="mb-2 space-y-0.5">
                    {f.subtasks.map((s) => (
                      <SubtaskRow key={s.key} sub={s} canAssign={me.isAdmin} users={users} meId={me.id} nameOf={nameOf}
                        onChange={(next) => setSubs((list) => list.map((x) => (x.key === s.key ? next : x)))}
                        onRemove={() => setSubs((list) => list.filter((x) => x.key !== s.key))} />
                    ))}
                  </ul>
                )}
                {/* «+» في بداية السطر (يمين) ملاصق للنص، والحقل كله منطقة الكتابة */}
                <label htmlFor="subtask-add" className={cn(soft, "flex cursor-text items-center gap-2 focus-within:ring-2 focus-within:ring-primary/30")}>
                  <Plus aria-hidden="true" className="size-4 shrink-0 text-primary" />
                  <span className="sr-only">إضافة مهمة فرعية</span>
                  <input id="subtask-add" maxLength={200} autoComplete="off" placeholder="إضافة مهمة فرعية…" aria-describedby="subtask-add-hint"
                    className="min-w-0 flex-1 bg-transparent py-2.5 text-base outline-none placeholder:text-muted-foreground/70" value={draftSub} onChange={(e) => setDraftSub(e.target.value)}
                    // Enter يضيف المهمة الفرعية ولا يرسل النموذج
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); addSub(); } }} />
                  <span id="subtask-add-hint" className="sr-only">اضغط Enter للإضافة</span>
                </label>
              </section>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="task-date" className={lbl}>تاريخ الاستحقاق</label>
                  <input id="task-date" type="date" required className={soft} value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="task-time" className={lbl}>الوقت {optional}</label>
                  <input id="task-time" type="time" className={soft} value={f.dueTime} onChange={(e) => setF({ ...f, dueTime: e.target.value })} />
                </div>
              </div>

              {me.isAdmin ? (
                <AssigneesField value={f.assigneeIds} onChange={(assigneeIds) => setF({ ...f, assigneeIds })} users={users} meId={me.id} nameOf={nameOf} />
              ) : (
                <div>
                  <p className={lbl} id="task-assignees-label">تعيين إلى</p>
                  <ul aria-labelledby="task-assignees-label" className="flex flex-wrap gap-1.5">
                    {(task ? f.assigneeIds : [me.id]).map((id) => <li key={id}><Pill name={id === me.id ? `${nameOf(id)} (أنا)` : nameOf(id)} /></li>)}
                  </ul>
                  <p className="mt-1.5 text-xs text-muted-foreground">{task ? "يغيّر المدير الإسناد فقط." : "تُسند مهامك إليك تلقائياً."}</p>
                </div>
              )}

              <div className="flex min-h-12 items-center justify-between gap-3 rounded-xl bg-secondary/30 px-3.5">
                <label htmlFor="task-high" className="text-sm font-medium">أولوية عالية</label>
                <Switch id="task-high" checked={f.high} onCheckedChange={(high) => setF({ ...f, high })} />
              </div>

              <LinkCombobox value={f.link} onChange={(link) => setF({ ...f, link })} clients={clients} contracts={contractList} />

              {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
            </fieldset>
          </div>

          {/* شريط الإجراء ثابت في أسفل الورقة، زجاجي فوق المحتوى المتمرر */}
          <div className="sticky bottom-0 mt-auto shrink-0 border-t border-border/40 bg-background/80 p-6 backdrop-blur-md">
            {/* صلب دائماً: العنوان الفارغ يُنبَّه إليه عند الضغط بدل زر باهت */}
            <Button type="submit" disabled={busy} className="h-11 w-full rounded-full bg-primary text-base font-bold text-primary-foreground hover:bg-primary/90">
              {busy && !confirmDelete ? <><Spinner />جارٍ الحفظ…</> : task ? "حفظ التعديل" : "إضافة المهمة"}
            </Button>
            {canDelete && (
              <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)}
                className="press-feedback mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full text-base font-semibold text-destructive hover:bg-red-50 disabled:opacity-50">
                <Trash aria-hidden="true" className="size-4" />حذف المهمة
              </button>
            )}
          </div>
        </form>

        <AlertDialog open={confirmDelete} onOpenChange={(o) => { if (!busy) setConfirmDelete(o); }}>
          <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
            <AlertDialogTitle className="text-lg font-bold">حذف المهمة؟</AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed text-muted-foreground">«{task?.title}» ستُحذف نهائياً مع مهامها الفرعية. لا يمكن التراجع عن هذا الإجراء.</AlertDialogDescription>
            <div className="flex flex-col gap-2">
              <AlertDialogAction asChild>
                <Button type="button" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl bg-destructive text-base font-bold text-white hover:bg-red-800"
                  onClick={(e) => { e.preventDefault(); void remove(); }}>{busy ? <><Spinner />جارٍ الحذف…</> : "حذف"}</Button>
              </AlertDialogAction>
              <AlertDialogCancel asChild>
                <Button type="button" variant="secondary" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button>
              </AlertDialogCancel>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}

/** حبّة مستخدم، من اليمين: الصورة الرمزية، ثم الاسم، ثم زر الإزالة (اليسار) */
function Pill({ name, onRemove }: { name: string; onRemove?: () => void }) {
  return (
    <span className={cn("inline-flex items-center gap-2 rounded-full bg-secondary/60 py-1 pr-1 text-sm", onRemove ? "pl-1.5" : "pl-3")}>
      <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{initial(name)}</span>
      <span className="whitespace-nowrap">{name}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`إزالة ${name}`}
          className="relative flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors after:absolute after:-inset-2 after:content-[''] hover:bg-destructive/20 hover:text-destructive focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
          <X aria-hidden="true" className="size-3.5" />
        </button>
      )}
    </span>
  );
}

/* ---------- المسؤولون (للمدير): بحث متعدد الاختيار، والمختارون حبّات تحته ---------- */
function AssigneesField({ value, onChange, users, meId, nameOf }: { value: string[]; onChange: (ids: string[]) => void; users: TaskPerson[]; meId: string; nameOf: (id: string) => string }) {
  const uid = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const results = useMemo(() => (q.trim() ? searchItems(users, q, (u) => [u.name], 20) : users), [users, q]);
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const label = (u: TaskPerson) => (u.id === meId ? `${u.name} (أنا)` : u.name);
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); if (open && results[active]) { toggle(results[active].id); setQ(""); } }
    else if (e.key === "Escape" && open) { e.preventDefault(); setOpen(false); }
    else if (e.key === "Backspace" && !q && value.length) onChange(value.slice(0, -1));
  }
  const listId = `${uid}-list`, optId = (i: number) => `${uid}-opt-${i}`;
  return (
    <div>
      <label htmlFor={`${uid}-input`} className={lbl}>تعيين إلى</label>
      <div className="relative">
        <UserPlus aria-hidden="true" className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input id={`${uid}-input`} role="combobox" aria-expanded={open && results.length > 0} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={open && results[active] ? optId(active) : undefined} aria-describedby={`${uid}-chosen`} autoComplete="off"
          placeholder={value.length ? "إضافة مسؤول آخر…" : "اختر المسؤولين"} className={cn(soft, "ps-10")}
          value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKey} />
      {/* القائمة تحت الحقل مباشرة، فوق الحبّات */}
      {open && (
        <ul id={listId} role="listbox" aria-multiselectable="true" aria-label="الفريق"
          className="absolute inset-x-0 top-full z-20 mt-1.5 max-h-60 overflow-y-auto rounded-xl bg-white p-1 shadow-lg ring-1 ring-black/10">
          {results.length === 0 ? <li className="px-3 py-2.5 text-sm text-muted-foreground">لا يوجد مستخدم بهذا الاسم.</li> : results.map((u, i) => {
            const on = value.includes(u.id);
            return (
              <li key={u.id} id={optId(i)} role="option" aria-selected={on}
                onMouseDown={(e) => { e.preventDefault(); toggle(u.id); }} onMouseEnter={() => setActive(i)}
                className={cn("flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm", i === active && "bg-muted")}>
                <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{initial(u.name)}</span>
                <span className="min-w-0 flex-1 truncate">{label(u)}</span>
                {on && <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />}
              </li>
            );
          })}
        </ul>
      )}
      </div>
      <div id={`${uid}-chosen`} className="mt-2">
        {value.length === 0
          ? <p className="text-xs text-amber-700">بلا مسؤول: لن تظهر المهمة إلا للمدير.</p>
          : <ul aria-label="المسؤولون المختارون" className="flex flex-wrap gap-1.5">{value.map((id) => <li key={id}><Pill name={id === meId ? `${nameOf(id)} (أنا)` : nameOf(id)} onRemove={() => toggle(id)} /></li>)}</ul>}
      </div>
    </div>
  );
}

/* ---------- صف مهمة فرعية: دائرة الإنجاز، العنوان، الحذف، ومسؤولها (منبثقة للمدير) ---------- */
function SubtaskRow({ sub, canAssign, users, meId, nameOf, onChange, onRemove }: {
  sub: Sub; canAssign: boolean; users: TaskPerson[]; meId: string; nameOf: (id: string) => string; onChange: (s: Sub) => void; onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const who = sub.assigneeId ? nameOf(sub.assigneeId) : null;
  const avatar = who && <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{initial(who)}</span>;
  const pick = (id: string | null) => { onChange({ ...sub, assigneeId: id }); setOpen(false); };
  return (
    <li className="group flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-secondary/30">
      <button type="button" role="checkbox" aria-checked={sub.done} aria-label={`${sub.done ? "إعادة فتح" : "إنجاز"}: ${sub.title}`} onClick={() => onChange({ ...sub, done: !sub.done })}
        className="relative flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground/60 transition-colors after:absolute after:-inset-2.5 after:content-[''] hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
        {sub.done ? <CircleCheck aria-hidden="true" className="size-5 fill-primary text-white" /> : <Circle aria-hidden="true" className="size-5" strokeWidth={1.5} />}
      </button>
      <span className={cn("min-w-0 flex-1 text-sm", sub.done && "text-muted-foreground")}>{sub.title}</span>
      {/* الحذف يظهر عند المرور أو التركيز على الشاشات الواسعة، ودائماً على الجوال */}
      <button type="button" onClick={onRemove} aria-label={`حذف المهمة الفرعية: ${sub.title}`}
        className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground/70 transition-[opacity,color,background-color] hover:bg-secondary hover:text-destructive focus-visible:opacity-100 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
        <X aria-hidden="true" className="size-4" />
      </button>
      {canAssign ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" aria-label={who ? `المسؤول عن «${sub.title}»: ${who}. تغيير` : `تعيين مسؤول لـ«${sub.title}»`} title={who ?? "تعيين مسؤول"}
              className={cn("flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                who ? "hover:ring-2 hover:ring-primary/20" : "text-muted-foreground hover:bg-secondary")}>
              {avatar || <UserPlus aria-hidden="true" className="size-4" />}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-60 rounded-2xl p-1.5">
            <p className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">المسؤول عن هذه المهمة الفرعية</p>
            <ul role="listbox" aria-label="الفريق" className="max-h-64 overflow-y-auto">
              {users.map((u) => {
                const on = u.id === sub.assigneeId;
                return (
                  <li key={u.id}>
                    <button type="button" role="option" aria-selected={on} onClick={() => pick(on ? null : u.id)}
                      className={cn("flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-sm transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none", on && "font-medium")}>
                      <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">{initial(u.name)}</span>
                      <span className="min-w-0 flex-1 truncate">{u.id === meId ? `${u.name} (أنا)` : u.name}</span>
                      {on && <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />}
                    </button>
                  </li>
                );
              })}
            </ul>
            {sub.assigneeId && (
              <button type="button" onClick={() => pick(null)}
                className="mt-1 flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-t border-border/40 px-2.5 py-2 text-start text-sm text-muted-foreground transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                <X aria-hidden="true" className="size-4" />إزالة التعيين
              </button>
            )}
          </PopoverContent>
        </Popover>
      ) : who ? (
        <span title={who} className="shrink-0">{avatar}<span className="sr-only">المسؤول: {who}</span></span>
      ) : null}
    </li>
  );
}

/* ---------- ربط بعميل أو عقد: بحث واحد في الاثنين، والمختار يظهر بطاقة صغيرة قابلة للإزالة ---------- */
type Option = { kind: "client" | "contract"; id: string; label: string; detail: string };

function LinkCombobox({ value, onChange, clients, contracts }: { value: Link; onChange: (l: Link) => void; clients: TaskOption[]; contracts: ContractOption[] }) {
  const uid = useId();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const all = useMemo<Option[]>(() => [
    ...contracts.map((c) => ({ kind: "contract" as const, id: c.id, label: `عقد ${contractNumberText(c.serial, c.legacy)}`, detail: [c.internalName, c.client, c.site].filter(Boolean).join(" · ") })),
    ...clients.map((c) => ({ kind: "client" as const, id: c.id, label: c.name, detail: "عميل" })),
  ], [clients, contracts]);
  // بلا بحث: أحدث العقود وأول العملاء؛ وبالبحث: الأقرب مطابقة (يتجاهل الهمزات والتشكيل)
  const results = useMemo(() => {
    const found = q.trim() ? searchItems(all, q, (o) => [o.label, o.detail], 12) : [...all.filter((o) => o.kind === "contract").slice(0, 4), ...all.filter((o) => o.kind === "client").slice(0, 4)];
    return [...found.filter((o) => o.kind === "contract"), ...found.filter((o) => o.kind === "client")];
  }, [all, q]);
  const selected = value ? all.find((o) => o.kind === value.kind && o.id === value.id) : null;

  function pick(o: Option) { onChange({ kind: o.kind, id: o.id }); setQ(""); setOpen(false); }
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter" && open && results[active]) { e.preventDefault(); pick(results[active]); }
    else if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
  }

  const label = <label htmlFor={`${uid}-input`} className={lbl}>ربط بعميل / عقد {optional}</label>;
  if (selected) {
    const Icon = selected.kind === "contract" ? FileText : User;
    return (
      <div>
        {label}
        <div className="flex min-h-11 items-center gap-3 rounded-xl bg-secondary/30 py-2 ps-3.5 pe-2">
          <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{selected.label}</span>
            {selected.detail && <span className="block truncate text-xs text-muted-foreground">{selected.detail}</span>}
          </span>
          <button type="button" id={`${uid}-input`} aria-label={`إزالة الربط: ${selected.label}`} onClick={() => { onChange(null); requestAnimationFrame(() => input.current?.focus()); }}
            className="relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors after:absolute after:-inset-2 after:content-[''] hover:bg-secondary hover:text-foreground">
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>
    );
  }
  const listId = `${uid}-list`;
  const optId = (i: number) => `${uid}-opt-${i}`;
  return (
    <div className="relative">
      {label}
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input ref={input} id={`${uid}-input`} role="combobox" aria-expanded={open && results.length > 0} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={open && results[active] ? optId(active) : undefined} autoComplete="off"
          placeholder="ابحث برقم العقد أو اسم العميل" className={cn(soft, "ps-10")}
          value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKey} />
      </div>
      {open && (
        <ul id={listId} role="listbox" aria-label="العملاء والعقود"
          className="absolute inset-x-0 top-full z-20 mt-1.5 max-h-64 overflow-y-auto rounded-xl bg-white p-1 shadow-lg ring-1 ring-black/10">
          {results.length === 0 ? (
            <li className="px-3 py-2.5 text-sm text-muted-foreground">لا توجد نتائج مطابقة.</li>
          ) : results.map((o, i) => {
            const Icon = o.kind === "contract" ? FileText : User;
            return (
              <li key={`${o.kind}-${o.id}`} id={optId(i)} role="option" aria-selected={i === active}
                // mousedown قبل blur الحقل: الاختيار يتم قبل أن تُغلق القائمة
                onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setActive(i)}
                className={cn("flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2", i === active && "bg-muted")}>
                <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{o.label}</span>
                  {o.detail && <span className="block truncate text-xs text-muted-foreground">{o.detail}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

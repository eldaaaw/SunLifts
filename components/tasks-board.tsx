"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { cn } from "cn";
import Link from "next/link";
import { Archive, CalendarClock, Check, CircleCheckBig, Coffee, Eye, EyeOff, Plus, Sun, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { TaskSheet, type TaskSheetMe } from "@/components/task-sheet";
import { nowRiyadh } from "@/lib/dates";
import type { ContractOption, Task, TaskOption } from "@/lib/tasks";

/* المهام بأسلوب تذكيرات Apple: قوائم ذكية (متأخرة، اليوم، مجدولة)، دائرة إنجاز، وتفاصيل في سطر واحد تحت العنوان.
   كل تغيير يُرسل إلى الخادم ويُنتظر رده، ثم router.refresh() يعيد القائمة كما حُفظت. */

type Now = { today: string; time: string };
type Me = TaskSheetMe;

const errText = (x: unknown) => (x instanceof Error ? x.message : "تعذّر الحفظ");

async function api<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "تعذّر الاتصال بالخادم. أعد المحاولة.");
  return j as T;
}

/* ---------- التواريخ: «اليوم»، «غداً»، اسم اليوم خلال الأسبوع، وإلا التاريخ ---------- */
const dayNum = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;
const WEEKDAY = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { weekday: "long", timeZone: "UTC" });
const DAY_MONTH = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "long", timeZone: "UTC" });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
function dayLabel(iso: string, today: string) {
  const diff = dayNum(iso) - dayNum(today);
  if (diff === 0) return "اليوم";
  if (diff === 1) return "غداً";
  if (diff === -1) return "أمس";
  const d = new Date(`${iso}T00:00:00Z`);
  if (diff > 1 && diff < 7) return WEEKDAY.format(d);
  return (iso.slice(0, 4) === today.slice(0, 4) ? DAY_MONTH : DAY_MONTH_YEAR).format(d);
}
/** 14:30 => 2:30 م */
function timeLabel(t: string) {
  const h = Number(t.slice(0, 2));
  return `${h % 12 || 12}:${t.slice(3, 5)} ${h < 12 ? "ص" : "م"}`;
}
/** «باسل، أحمد» وما زاد «+2» */
const people = (names: string[]) => (names.length <= 2 ? names.join("، ") : `${names.slice(0, 2).join("، ")} +${names.length - 2}`);
const isOverdue = (t: Task, now: Now) => t.dueDate < now.today || (t.dueDate === now.today && !!t.dueTime && t.dueTime < now.time);

export function TasksBoard({ initial, users, clients, contracts, me, now: serverNow }: { initial: Task[]; users: TaskOption[]; clients: TaskOption[]; contracts: ContractOption[]; me: Me; now: Now }) {
  const router = useRouter();
  const [tasks, setTasks] = useState(initial);
  // إنجاز أو إعادة فتح بانتظار الخادم: تظهر الدائرة بحالتها الجديدة فوراً
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) { setSeen(initial); setTasks(initial); setPending({}); }

  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const id = setInterval(() => setNow(nowRiyadh()), 60_000);
    return () => clearInterval(id);
  }, []);

  const [scope, setScope] = useState<"all" | "mine">("all");
  const [showDone, setShowDone] = useState(false);
  // الورقة: مهمة جديدة (taskId = null) أو تعديل. المعرّف يبقى بعد الإغلاق كي لا يتبدل محتواها أثناء انزلاقها
  const [sheet, setSheet] = useState<{ open: boolean; taskId: string | null }>({ open: false, taskId: null });
  const sheetTask = sheet.taskId ? tasks.find((t) => t.id === sheet.taskId) ?? null : null;

  const isDone = (t: Task) => pending[t.id] ?? !!t.doneAt;
  // «مهامي فقط»: مسندة إليّ، أو فيها مهمة فرعية مسندة إليّ
  const mine = (t: Task) => t.assignees.some((a) => a.id === me.id) || t.subtasks.some((s) => s.assigneeId === me.id);
  const visible = tasks.filter((t) => scope === "all" || mine(t));
  // المنجزة للتو تبقى في مكانها حتى يعيد الخادم القائمة (مثل التذكيرات: تُشطب ثم تختفي)
  const open = visible.filter((t) => !t.doneAt);
  const overdue = open.filter((t) => isOverdue(t, now));
  const today = open.filter((t) => t.dueDate === now.today && !isOverdue(t, now));
  const scheduled = open.filter((t) => t.dueDate > now.today);
  const done = visible.filter((t) => t.doneAt);

  const refresh = () => router.refresh();
  async function toggle(t: Task) {
    const next = !isDone(t);
    setPending((p) => ({ ...p, [t.id]: next }));
    try {
      await api(`/api/tasks/${t.id}`, "PATCH", { done: next });
      if (next) {
        toast.success(`أُنجزت: ${t.title}`, {
          action: { label: "تراجع", onClick: () => { void api(`/api/tasks/${t.id}`, "PATCH", { done: false }).then(refresh, (x) => toast.error(errText(x))); } },
        });
      } else toast.success(`أُعيد فتح: ${t.title}`);
      // مهلة قصيرة لترى الدائرة ممتلئة قبل أن تنتقل المهمة
      setTimeout(refresh, next ? 700 : 0);
    } catch (x) {
      setPending((p) => { const rest = { ...p }; delete rest[t.id]; return rest; });
      toast.error(errText(x));
    }
  }

  // المسؤول يظهر للمدير في «جميع المهام» فقط؛ في غيرها كل المهام له أصلاً
  const showAssignee = me.isAdmin && scope === "all";
  const row = (t: Task) => <TaskRow key={t.id} task={t} done={isDone(t)} overdue={!t.doneAt && isOverdue(t, now)} today={now.today} showAssignee={showAssignee} onToggle={() => toggle(t)} onOpen={() => setSheet({ open: true, taskId: t.id })} />;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="type-large-title">المهام</h1>
          <p className="mt-1 text-sm text-muted-foreground">{me.isAdmin ? "متابعة أعمال الفريق ومواعيدها" : "المهام المسندة إليك ومواعيدها"}</p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {/* للمدير فقط: غيره يرى مهامه وحدها من الخادم أصلاً */}
          {me.isAdmin && (
            <SegmentedControl label="عرض المهام" value={scope} onChange={setScope}
              options={[{ value: "all", label: "جميع المهام" }, { value: "mine", label: "مهامي فقط" }]} />
          )}
          <Button size="action" onClick={() => setSheet({ open: true, taskId: null })}><Plus data-icon="inline-start" />مهمة جديدة</Button>
        </div>
      </header>

      {/* الأهم أولاً: اليوم، ثم المتأخرة، ثم المجدولة */}
      <TaskSection id="today" title="اليوم" icon={Sun} empty="لا توجد مهام اليوم" tasks={today} row={row} />
      <TaskSection id="overdue" title="متأخرة" tone="text-destructive" icon={Coffee} empty="لا توجد مهام متأخرة" tasks={overdue} row={row} />
      <TaskSection id="scheduled" title="مجدولة" icon={CalendarClock} empty="لا توجد مهام مجدولة" tasks={scheduled} row={row} />

      {/* المكتملة خلال آخر 72 ساعة هنا، والأقدم في الأرشيف */}
      {showDone && done.length > 0 && (
        <TaskSection id="done" title="المكتملة" hint="خلال آخر 72 ساعة؛ الأقدم في الأرشيف." icon={CircleCheckBig} empty="" tasks={done} row={row} />
      )}

      <nav aria-label="المهام المكتملة والأرشيف" className="mt-6 flex w-full items-center justify-between px-2">
        {done.length > 0 ? (
          <button type="button" aria-expanded={showDone} aria-controls="sec-list-done" onClick={() => setShowDone((s) => !s)} className={FOOTER_LINK}>
            {showDone ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
            {showDone ? "إخفاء المكتملة" : <span>إظهار المكتملة <span className="tabular-nums">({done.length})</span></span>}
          </button>
        ) : <span />}
        <Link href="/tasks/archive" className={FOOTER_LINK}>
          <Archive aria-hidden="true" className="size-4" />أرشيف المهام
        </Link>
      </nav>

      <TaskSheet open={sheet.open} task={sheetTask} users={users} clients={clients} contracts={contracts} me={me} today={now.today}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))} onSaved={refresh} />
    </div>
  );
}

const FOOTER_LINK = "flex min-h-9 cursor-pointer items-center gap-2 rounded-md text-sm text-muted-foreground transition-colors outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/40";

/** قائمة مجمّعة بأسلوب iOS: العنوان فوق البطاقة وخارجها، والصفوف داخلها بفواصل رفيعة */
function TaskSection({ id, title, tone, hint, icon: Icon, empty, tasks, row }: { id: string; title: string; tone?: string; hint?: string; icon: LucideIcon; empty: string; tasks: Task[]; row: (t: Task) => ReactNode }) {
  return (
    <section aria-labelledby={`sec-${id}`}>
      <h2 id={`sec-${id}`} className={cn("mb-2 flex items-baseline gap-2 px-1 text-sm font-semibold text-muted-foreground", tone)}>
        {title}
        {tasks.length > 0 && <span className="text-xs font-semibold tabular-nums opacity-70">{tasks.length}</span>}
        {hint && <span className="text-xs font-normal">{hint}</span>}
      </h2>
      {/* القسم الفارغ: إطار متقطع خفيف بدل بطاقة بيضاء كبيرة، كي لا يبدو كبيانات ناقصة */}
      {tasks.length === 0 ? (
        <div id={`sec-list-${id}`} className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border/60 bg-secondary/20 py-8">
          <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Icon className="size-6" fill="currentColor" fillOpacity={0.15} />
          </span>
          <p className="text-sm font-medium text-muted-foreground">{empty}</p>
        </div>
      ) : (
        <div id={`sec-list-${id}`} className="overflow-hidden rounded-2xl bg-card shadow-sm ring-1 ring-black/5">
          <ul className="divide-y divide-border/40">{tasks.map(row)}</ul>
        </div>
      )}
    </section>
  );
}

function TaskRow({ task: t, done, overdue, today, showAssignee, onToggle, onOpen }: { task: Task; done: boolean; overdue: boolean; today: string; showAssignee: boolean; onToggle: () => void; onOpen: () => void }) {
  const due = `${dayLabel(t.dueDate, today)}${t.dueTime ? `، ${timeLabel(t.dueTime)}` : ""}`;
  return (
    <li className="group flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-muted/40">
      {/* دائرة الإنجاز في البداية (يمين)، ومساحة لمس أكبر من الدائرة نفسها */}
      <button type="button" role="checkbox" aria-checked={done} onClick={onToggle}
        aria-label={done ? `إعادة فتح: ${t.title}` : `إنجاز: ${t.title}`}
        className={cn(
          "relative mt-0.5 flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors after:absolute after:-inset-3 after:content-[''] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
          done ? "border-primary bg-primary text-white" : "border-muted-foreground/50 hover:border-primary",
        )}>
        {done && <Check aria-hidden="true" className="size-3" strokeWidth={3} />}
      </button>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 text-start outline-none focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-primary/40">
        <span className={cn("text-base font-medium", done ? "text-muted-foreground" : "text-foreground")}>
          {t.high && <><span aria-hidden="true" className="me-1 font-bold text-red-600">!</span><span className="sr-only">أولوية عالية: </span></>}
          {t.title}
        </span>
        {t.notes && <span className="line-clamp-2 text-sm whitespace-pre-line text-muted-foreground/80">{t.notes}</span>}
        <span className="text-sm text-muted-foreground">
          {[
            t.contractSerial ? <span key="c">عقد <bdi dir="ltr">{t.contractSerial}</bdi>{t.clientName && ` · ${t.clientName}`}</span> : t.clientName && <span key="c">{t.clientName}</span>,
            <span key="d" className={overdue ? "font-medium text-red-600" : undefined}>{due}</span>,
            showAssignee && (t.assignees.length ? <span key="a">المسؤول: {people(t.assignees.map((a) => a.name))}</span> : <span key="a" className="text-amber-700">بلا مسؤول</span>),
            t.subtasks.length > 0 && <span key="s"><span className="tabular-nums">{t.subtasks.filter((x) => x.done).length}/{t.subtasks.length}</span> مهام فرعية</span>,
          ].filter(Boolean).flatMap((x, i) => (i ? [<span key={`s${i}`} aria-hidden="true"> • </span>, x] : [x]))}
        </span>
      </button>
    </li>
  );
}

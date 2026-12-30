"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, CalendarCheck, CalendarClock, Check, ChevronLeft, FileText, Handshake, Loader2, MapPin, Phone, ReceiptText, Siren, Trash2, UserRound, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger, Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChoiceSelect } from "@/components/ui/choice-select";
import { fieldClassName } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { nameInitial } from "@/lib/arabic-search";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { fmtDateTime } from "@/components/archive-ui";
import { NewReportDialog, type NewReport } from "@/components/new-report-dialog";
import { EscalationBadge, SlaBadge, TicketOpsSections } from "@/components/ticket-ops";
import {
  PRIORITY_HINT, PRIORITY_LABEL, TICKET_ACTIONS, TICKET_COLUMNS, TICKET_LABEL, TICKET_STATUSES, isArchived, moveTicket, reopenLabel, stepState,
  type AssignOption, type StepState, type Ticket, type TicketClient, type TicketColumnKey, type TicketPriority, type TicketReceiver, type TicketStatus,
} from "@/lib/tickets";

type AssignOptions = { teams: AssignOption[]; freelancers: AssignOption[] };

const dateFmt = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { timeZone: "Asia/Riyadh", dateStyle: "medium" });

export function TicketStatusBadge({ status, className }: { status: TicketStatus; className?: string }) {
  return <Badge variant={status} className={className}>{TICKET_LABEL[status]}</Badge>;
}

// عادي لا يحتاج تمييزاً؛ الهام والحرج يظهران على البطاقة
const PRIORITY_TEXT: Record<TicketPriority, string> = { normal: "text-muted-foreground", high: "text-orange-700", critical: "text-red-700" };
const PRIORITY_DOT: Record<TicketPriority, string> = { normal: "bg-blue-500", high: "bg-orange-500", critical: "bg-red-500" };

/** عدّاد إعادة الفتح: لا يظهر لبلاغ لم يُعَد فتحه */
function ReopenBadge({ count, className = "" }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return <span className={`rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-800 ${className}`}>{reopenLabel(count)}</span>;
}

// ساعة بالدقيقة: تُؤرشف البلاغات المكتملة تلقائياً لحظة مرور 72 ساعة دون إعادة تحميل
const MINUTE = 60_000;
export const subscribeClock = (tick: () => void) => { const id = setInterval(tick, MINUTE); return () => clearInterval(id); };
export const minuteNow = () => Math.floor(Date.now() / MINUTE) * MINUTE;

export function PriorityLabel({ priority, withHint = false }: { priority: TicketPriority; withHint?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 font-medium ${PRIORITY_TEXT[priority]}`}>
      <span aria-hidden="true" className={`size-2 rounded-full ${PRIORITY_DOT[priority]}`} />
      {PRIORITY_LABEL[priority]}
      {withHint && <span className="font-normal text-muted-foreground">— {PRIORITY_HINT[priority]}</span>}
    </span>
  );
}

/** تبويبات الجوال: المسار كله في ثلاث حالات. «بانتظار عرض سعر» عمل لم يُغلق بعد، فيقع في «قيد المعالجة» ويظهر طوره على البطاقة */
type MobileTab = "open" | "progress" | "closed";
const MOBILE_TABS: { key: MobileTab; title: string; statuses: TicketStatus[]; empty: string }[] = [
  { key: "open", title: "مفتوحة", statuses: ["open"], empty: "لا بلاغات مفتوحة" },
  { key: "progress", title: "قيد المعالجة", statuses: ["visited", "processed", "awaiting_quote"], empty: "لا بلاغات قيد المعالجة" },
  { key: "closed", title: "مغلقة", statuses: ["resolved"], empty: "لا بلاغات مغلقة خلال آخر 3 أيام" },
];

/**
 * لوحة البلاغات بأعمدة المراحل (Kanban) على الشاشة الواسعة، وقائمة رأسية بتبويبات على الجوال. الأعمدة تتمرر أفقياً، وكل عمود يتمرر رأسياً وحده.
 * السحب والإفلات بواجهة المتصفح الأصلية (للفأرة): ترك البطاقة في عمود ينقلها لمرحلته؛ وعلى الجوال
 * أو بلوحة المفاتيح تُنقل من أزرار نافذة البلاغ. البنية (Column/Card ومعرّفات data-*) جاهزة لمكتبة سحب لاحقاً.
 */
/** طلب إلى مسارات البلاغات: يرمي برسالة الخادم إن رفض */
async function api<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "تعذّر الاتصال بالخادم. أعد المحاولة.");
  return j as T;
}
const errText = (x: unknown, fallback: string) => (x instanceof Error ? x.message : fallback);

export function TicketsBoard({ initial, openId, canQuote, canDelete, canDispatch, clients, receivers, meId, serverNow, assign }: {
  initial: Ticket[]; canQuote: boolean; /** تغيير الأهمية والتصعيد اليدوي */ canDispatch: boolean; canDelete: boolean; clients: TicketClient[]; serverNow: number;
  /** مستلمو البلاغات المؤهّلون، والمستخدم الحالي (المستلم الافتراضي) */
  receivers: TicketReceiver[]; meId: string;
  /** بلاغ يُفتح فور الدخول (من بطاقة الملخص: /tickets?ticket=) */
  openId?: string | null;
  /** خيارات التكليف لمن يدير الفرق والجهات؛ بدونها يُعرض التكليف للقراءة فقط */
  assign?: AssignOptions;
}) {
  const router = useRouter();
  // البلاغات من قاعدة البيانات؛ وتُستبدل بما يعيده الخادم بعد router.refresh()
  const [tickets, setTickets] = useState(initial);
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) { setSeen(initial); setTickets(initial); }
  const [selectedId, setSelectedId] = useState<string | null>(openId && initial.some((t) => t.id === openId) ? openId : null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  // وقت الخادم أثناء التهيئة كي يطابق العرض الأول ما رسمه الخادم، ثم ساعة المتصفح
  const now = useSyncExternalStore(subscribeClock, minuteNow, () => serverNow);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<TicketColumnKey | null>(null);
  const [tab, setTab] = useState<MobileTab>("open");
  const selected = tickets.find((t) => t.id === selectedId) ?? null;

  /** نقل مرحلة: يظهر فوراً (السحب والإفلات)، ثم يُحفظ ويُستبدل بما حفظه الخادم، ويُرجَع إن رُفض */
  async function advance(id: string, to: TicketStatus) {
    const before = tickets.find((t) => t.id === id);
    if (!before) return;
    setTickets((rows) => rows.map((t) => (t.id === id ? moveTicket(t, to, new Date().toISOString()) : t)));
    try {
      const saved = await api<Ticket>(`/api/tickets/${id}`, "PATCH", { status: to });
      setTickets((rows) => rows.map((t) => (t.id === id ? saved : t)));
    } catch (x) {
      setTickets((rows) => rows.map((t) => (t.id === id ? before : t)));
      toast.error(errText(x, "تعذّر حفظ مرحلة البلاغ"));
    }
  }
  /** الإفلات في عمود: لا شيء إن كان البلاغ فيه أصلاً */
  function drop(id: string, column: (typeof TICKET_COLUMNS)[number]) {
    const t = tickets.find((x) => x.id === id);
    if (!t || column.statuses.includes(t.status)) return;
    void advance(id, column.target);
  }

  /**
   * حذف بعد التأكيد: لا يختفي البلاغ إلا بعد أن يحذفه الخادم فعلاً، ثم تُحدَّث القائمة من القاعدة (router.refresh).
   * إن فشل الطلب يرمي الخطأ فتعرضه نافذة التأكيد وتبقى مفتوحة.
   */
  async function remove(id: string) {
    try { await api(`/api/tickets/${id}`, "DELETE"); }
    catch (x) { throw new Error(errText(x, "تعذّر حذف البلاغ")); }
    setTickets((rows) => rows.filter((t) => t.id !== id));
    setSelectedId(null);
    toast.success("تم حذف البلاغ بنجاح");
    router.refresh();
  }

  /** التكليف: يُحفظ ثم يُستبدل البلاغ بما حفظه الخادم. إن فشل يرمي الخطأ فتعرضه نافذة التكليف */
  async function assignTo(id: string, body: { teamId: string | null; freelancerId: string | null; reason: string } | { clear: true }) {
    let saved: Ticket;
    try { saved = await api<Ticket>(`/api/tickets/${id}`, "PATCH", { assign: body }); }
    catch (x) { throw new Error(errText(x, "تعذّر حفظ التكليف")); }
    setTickets((rows) => rows.map((t) => (t.id === id ? saved : t)));
    toast.success("clear" in body ? "أُلغي التكليف" : "تم تكليف البلاغ");
  }

  /** تسجيل بلاغ: الرقم والمعرّف من الخادم. إن فشل يرمي الخطأ فيبقى النموذج مفتوحاً ببياناته */
  async function create(t: NewReport) {
    const saved = await api<Ticket>("/api/tickets", "POST", t);
    setTickets((rows) => [saved, ...rows]);
    toast.success(`سُجّل البلاغ #${saved.number}`);
    router.refresh();
  }

  // المؤرشف (مكتمل منذ 72 ساعة فأكثر) يخرج من اللوحة إلى «أرشيف البلاغات»
  // ترتيب كل عمود بوقت دخول البلاغ مرحلته، فالمُعاد فتحه يظهر أعلى «المفتوحة» لا في آخرها
  const enteredAt = (t: Ticket) => t.history[t.status] ?? t.createdAt;
  const board = tickets.filter((t) => !isArchived(t, now)).sort((a, b) => enteredAt(b).localeCompare(enteredAt(a)));
  const archived = tickets.filter((t) => isArchived(t, now)).sort((a, b) => b.completedAt!.localeCompare(a.completedAt!));

  // نافذة البلاغ تُركَّب داخل الأرشيف إن فُتحت منه (نافذة فوق نافذة)، فيعود إليه المستخدم عند إغلاقها
  const details = (
    <Sheet open={selected !== null} onOpenChange={(open) => { if (!open) { setSelectedId(null); if (openId) router.replace("/tickets", { scroll: false }); } }}>
      {selected && <TicketSheet key={selected.id} ticket={selected} canQuote={canQuote} canDispatch={canDispatch} now={now} onSaved={(t) => setTickets((rows) => rows.map((x) => (x.id === t.id ? t : x)))} onAdvance={(to) => void advance(selected.id, to)} onDelete={canDelete ? () => remove(selected.id) : undefined}
        assign={assign} onAssign={(body) => assignTo(selected.id, body)} />}
    </Sheet>
  );
  return (
    <div>
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">البلاغات</h1>
        <div className="flex items-center gap-2">
          <Sheet open={archiveOpen} onOpenChange={setArchiveOpen}>
            <SheetTrigger asChild>
              <Button variant="secondary" aria-label={`أرشيف البلاغات (${archived.length})`} className="rounded-full bg-[#767680]/12 px-3 font-semibold text-primary sm:px-4">
                <Archive data-icon="inline-start" />
                <span className="hidden sm:inline">أرشيف البلاغات</span>
                {archived.length > 0 && <span aria-hidden="true" className="tabular-nums text-primary/70">{archived.length}</span>}
              </Button>
            </SheetTrigger>
            <ArchiveSheet tickets={archived} onOpen={setSelectedId}>{archiveOpen && details}</ArchiveSheet>
          </Sheet>
          <Button asChild variant="secondary" className="rounded-full bg-[#767680]/12 px-3 font-semibold text-primary sm:px-4"><Link href="/tickets/dispatch" aria-label="توزيع البلاغات"><Siren data-icon="inline-start" /><span className="hidden sm:inline">التوزيع</span></Link></Button>
          <NewReportDialog clients={clients} receivers={receivers} meId={meId} onCreate={create} />
        </div>
      </header>

      {/* الجوال: تبويبات ثابتة أسفل الشريط العلوي، وقائمة واحدة رأسية بعرض الشاشة */}
      <div className="md:hidden">
        <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-30 -mx-4 mt-4 bg-background/90 px-4 py-2 backdrop-blur-xl">
          <SegmentedControl label="حالة البلاغات" value={tab} onChange={setTab} className="w-full [&>button]:flex-1"
            options={MOBILE_TABS.map((m) => ({ value: m.key, label: <>{m.title} <span className="tabular-nums opacity-60">{board.filter((t) => m.statuses.includes(t.status)).length}</span></> }))} />
        </div>
        {(() => {
          const current = MOBILE_TABS.find((m) => m.key === tab)!;
          const items = board.filter((t) => current.statuses.includes(t.status));
          return items.length === 0 ? (
            <p className="mt-3 flex h-32 items-center justify-center rounded-2xl border border-dashed border-border/60 bg-secondary/20 text-sm font-medium text-muted-foreground">{current.empty}</p>
          ) : (
            <ul aria-label={`البلاغات: ${current.title}`} className="mt-3 space-y-3">
              {items.map((t) => <li key={t.id}><TicketCard ticket={t} onOpen={() => setSelectedId(t.id)} list /></li>)}
            </ul>
          );
        })()}
      </div>

      <div className="-mx-4 mt-5 hidden snap-x snap-mandatory gap-6 overflow-x-auto px-4 pb-4 md:-mx-6 md:flex md:px-6">
        {TICKET_COLUMNS.map((col) => {
          const items = board.filter((t) => col.statuses.includes(t.status));
          return (
            <section key={col.key} aria-labelledby={`col-${col.key}`} data-column={col.key}
              className={`flex min-w-64 flex-1 shrink-0 snap-start flex-col rounded-3xl bg-secondary/30 ring-1 ring-black/5 transition-colors ${over === col.key ? "bg-primary/5 ring-2 ring-primary/30" : ""}`}
              onDragOver={(e) => { if (dragging) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOver(col.key); } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
              onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain"); setOver(null); setDragging(null); if (id) drop(id, col); }}>
              <header className="flex items-center justify-between gap-2 px-4 pt-4 pb-3">
                <h2 id={`col-${col.key}`} className="flex items-center gap-2 font-semibold">
                  <span aria-hidden="true" className={`size-2 rounded-full ${col.dot}`} />{col.title}
                </h2>
                <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold tabular-nums text-muted-foreground ring-1 ring-black/5" aria-label={`${items.length} بلاغ`}>{items.length}</span>
              </header>
              <ul className="max-h-[calc(100dvh-14rem)] min-h-28 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 pb-3">
                {items.length === 0 ? (
                  <li className="flex h-24 items-center justify-center rounded-2xl border-2 border-dashed border-black/10 text-sm text-muted-foreground">
                    {dragging ? "أفلت البلاغ هنا" : "لا بلاغات"}
                  </li>
                ) : items.map((t) => (
                  <li key={t.id}>
                    <TicketCard ticket={t} onOpen={() => setSelectedId(t.id)} dragging={dragging === t.id}
                      onDragStart={(e) => { e.dataTransfer.setData("text/plain", t.id); e.dataTransfer.effectAllowed = "move"; setDragging(t.id); }}
                      onDragEnd={() => { setDragging(null); setOver(null); }} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      {!archiveOpen && details}
    </div>
  );
}

/** الأرشيف: قائمة مجمّعة للقراءة فقط، الأحدث إغلاقاً أولاً؛ الضغط على بلاغ يفتح تفاصيله (ومنها إعادة الفتح) */
function ArchiveSheet({ tickets, onOpen, children }: { tickets: Ticket[]; onOpen: (id: string) => void; children: React.ReactNode }) {
  return (
    <SheetContent side="start">
      <SheetHeader>
        <SheetTitle>أرشيف البلاغات</SheetTitle>
        <SheetDescription>البلاغات المكتملة منذ أكثر من 3 أيام.</SheetDescription>
      </SheetHeader>
      <SheetBody>
        {tickets.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl bg-white px-4 py-10 text-center shadow-sm ring-1 ring-black/5">
            <Archive aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
            <p className="mt-3 font-semibold">الأرشيف فارغ</p>
            <p className="mt-1 text-sm text-muted-foreground">يُنقل البلاغ المكتمل إلى هنا تلقائياً بعد 3 أيام من إغلاقه.</p>
          </div>
        ) : (
          <ul className="divide-y divide-border/40 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
            {tickets.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => onOpen(t.id)} data-archived-id={t.id}
                  className="flex w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <bdi dir="ltr" className="tabular-nums">#{t.number}</bdi>
                      <span className="flex items-center gap-1"><CalendarCheck aria-hidden="true" className="size-3.5" />أُغلق {dateFmt.format(new Date(t.completedAt!))}</span>
                    </span>
                    <span className="mt-0.5 block truncate font-semibold">{t.client}</span>
                    <span className="block truncate text-sm text-muted-foreground">{t.location}</span>
                    {t.reopenCount > 0 && <ReopenBadge count={t.reopenCount} className="mt-1.5 inline-block" />}
                  </span>
                  <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/60" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </SheetBody>
      {children}
    </SheetContent>
  );
}

/** بطاقة البلاغ: في عمود اللوحة تُسحب، وفي قائمة الجوال (list) بعرض الشاشة بلا سحب، والتاريخ والرقم على طرفي السطر الأول */
function TicketCard({ ticket: t, onOpen, dragging = false, onDragStart, onDragEnd, list = false }: {
  ticket: Ticket; onOpen: () => void; dragging?: boolean;
  onDragStart?: (e: React.DragEvent) => void; onDragEnd?: () => void; list?: boolean;
}) {
  // داخل عمود المعالجة: المرحلة الدقيقة بخط صغير بدل شارة الحالة. في قائمة الجوال تضم «بانتظار عرض سعر» أيضاً
  const stage = t.status === "visited" ? "تمت الزيارة" : t.status === "processed" ? "تمت المعالجة" : list && t.status === "awaiting_quote" ? "بانتظار عرض سعر" : null;
  return (
    <button
      type="button"
      draggable={!list}
      data-ticket-id={t.id}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      aria-label={`بلاغ رقم ${t.number}، ${t.client}، ${TICKET_LABEL[t.status]}، الأهمية: ${PRIORITY_LABEL[t.priority]}${t.reopenCount > 0 ? `، ${reopenLabel(t.reopenCount)}` : ""}`}
      className={list
        ? "press-feedback flex w-full flex-col gap-2 rounded-2xl border border-border/60 bg-card p-4 text-start shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        : `flex w-full cursor-grab flex-col rounded-2xl bg-white p-4 text-start shadow-sm ring-1 ring-black/5 transition-[box-shadow,opacity] hover:shadow-md active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${dragging ? "opacity-40" : ""}`}
    >
      {list ? (
        <p className="flex w-full items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{dateFmt.format(new Date(t.createdAt))}</span>
          <bdi dir="ltr" className="tabular-nums">#{t.number}</bdi>
        </p>
      ) : (
        <p className="flex w-full items-center justify-between gap-2 text-xs text-muted-foreground">
          <span><bdi dir="ltr" className="tabular-nums">#{t.number}</bdi><span aria-hidden="true" className="mx-1.5">·</span>{dateFmt.format(new Date(t.createdAt))}</span>
          {stage && <span className="shrink-0">{stage}</span>}
        </p>
      )}
      <p className={list ? "flex items-start justify-between gap-2" : "mt-2"}>
        <span className={list ? "min-w-0 text-lg font-bold leading-snug" : "font-bold leading-snug"}>{t.client}</span>
        {list && stage && <span className="mt-1 shrink-0 rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-muted-foreground">{stage}</span>}
      </p>
      <ReopenBadge count={t.reopenCount} className="mt-1.5 self-start" />
      {t.status !== "resolved" && t.escalation > 0 && <span className="mt-1.5 self-start"><EscalationBadge level={t.escalation} /></span>}
      <p className={`${list ? "" : "mt-1 "}flex items-start gap-1 text-sm text-muted-foreground`}>
        <MapPin aria-hidden="true" className="mt-1 size-3.5 shrink-0" />
        <span className="line-clamp-1">{t.location}</span>
      </p>
      <p className={`${list ? "" : "mt-2 "}line-clamp-2 text-sm text-foreground/80`}>{t.description}</p>
      {t.assignment && (
        <p className={`${list ? "" : "mt-2 "}flex flex-wrap items-center gap-1.5 text-xs`}>
          {t.assignment.teamId && <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 font-medium text-sky-700"><UsersRound aria-hidden="true" className="size-3" />{t.assignment.teamName}</span>}
          {t.assignment.freelancerId && <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 font-medium text-orange-700"><Handshake aria-hidden="true" className="size-3" />{t.assignment.freelancerName}</span>}
        </p>
      )}
      <div className={`${list ? "mt-2" : "mt-3"} flex w-full items-center justify-between gap-3 border-t border-border/40 pt-3 text-xs`}>
        <PriorityLabel priority={t.priority} />
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">{nameInitial(t.receiver)}</span>
          {t.receiver}
        </span>
      </div>
    </button>
  );
}

function TicketSheet({ ticket: t, canQuote, canDispatch, now, onSaved, onAdvance, onDelete, assign, onAssign }: {
  ticket: Ticket; canQuote: boolean; canDispatch: boolean; now: number; onSaved: (t: Ticket) => void; onAdvance: (to: TicketStatus) => void; onDelete?: () => Promise<void>;
  assign?: AssignOptions; onAssign: (body: { teamId: string | null; freelancerId: string | null; reason: string } | { clear: true }) => Promise<void>;
}) {
  const actions = TICKET_ACTIONS[t.status];
  const [assigning, setAssigning] = useState(false);
  const a = t.assignment;
  return (
    <SheetContent>
      <SheetHeader>
        <p className="text-xs text-muted-foreground"><bdi dir="ltr" className="tabular-nums">#{t.number}</bdi></p>
        <SheetTitle>{t.client}</SheetTitle>
        <SheetDescription className="flex items-start gap-1">
          <MapPin aria-hidden="true" className="mt-1 size-3.5 shrink-0" />
          {t.location}
        </SheetDescription>
        <div className="mt-3 flex flex-wrap items-center gap-2" aria-live="polite">
          <TicketStatusBadge status={t.status} />
          <SlaBadge ticket={t} now={now} />
          <EscalationBadge level={t.status === "resolved" ? 0 : t.escalation} />
          <ReopenBadge count={t.reopenCount} />
        </div>
      </SheetHeader>

      <SheetBody className="space-y-4">
        <section aria-labelledby="ticket-problem" className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
          <h3 id="ticket-problem" className="text-xs font-medium text-muted-foreground">وصف المشكلة</h3>
          <p className="mt-1">{t.description}</p>
          <dl className="mt-3 space-y-2 border-t border-black/5 pt-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">الأهمية</dt>
              <dd><PriorityLabel priority={t.priority} withHint /></dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-1.5 text-muted-foreground"><UserRound aria-hidden="true" className="size-4" />المستلم</dt>
              <dd className="font-medium">{t.receiver}</dd>
            </div>
            {t.reporterPhone && (
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-muted-foreground"><Phone aria-hidden="true" className="size-4" />رقم المُبلغ</dt>
                <dd><a href={`tel:${t.reporterPhone.replace(/[^\d+]/g, "")}`} dir="ltr" className="font-medium text-primary tabular-nums underline-offset-2 hover:underline">{t.reporterPhone}</a></dd>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-1.5 text-muted-foreground"><CalendarClock aria-hidden="true" className="size-4" />تاريخ البلاغ</dt>
              <dd>{fmtDateTime(t.createdAt)}</dd>
            </div>
            {t.completedAt && (
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-muted-foreground"><CalendarCheck aria-hidden="true" className="size-4" />تاريخ الإغلاق</dt>
                <dd>{fmtDateTime(t.completedAt)}</dd>
              </div>
            )}
            {/* التتبع: العقد (من المصعد) وعرض السعر الصادر من البلاغ */}
            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-1.5 text-muted-foreground"><FileText aria-hidden="true" className="size-4" />العقد</dt>
              <dd>{t.contract ? <a href={`/documents/${t.contract.docId}`} className="font-medium text-primary hover:underline"><bdi dir="ltr">{t.contract.serial ?? "مسودة"}</bdi></a>
                : <span className="text-muted-foreground">{t.elevatorId ? "المصعد غير مشمول بعقد" : "غير مرتبط بعقد"}</span>}</dd>
            </div>
            {t.quote && (
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-muted-foreground"><ReceiptText aria-hidden="true" className="size-4" />عرض السعر</dt>
                <dd><a href={`/documents/${t.quote.docId}`} className="font-medium text-primary hover:underline"><bdi dir="ltr">{t.quote.serial ?? "مسودة"}</bdi></a></dd>
              </div>
            )}
          </dl>
        </section>

        {/* التكليف: الفريق الداخلي و/أو المتعاون وسبب الاستعانة به */}
        {(a || assign) && (
          <section aria-labelledby="ticket-assign" className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            <div className="flex items-center justify-between gap-3">
              <h3 id="ticket-assign" className="text-xs font-medium text-muted-foreground">التكليف</h3>
              {assign && (
                <button type="button" onClick={() => setAssigning(true)} className="press-feedback min-h-9 rounded-full px-3 text-sm font-semibold text-primary hover:bg-primary/5">
                  {a ? "تعديل التكليف" : "تكليف"}
                </button>
              )}
            </div>
            {a ? (
              <dl className="mt-2 space-y-2 text-sm">
                {a.teamId && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="flex items-center gap-1.5 text-muted-foreground"><UsersRound aria-hidden="true" className="size-4" />الفريق</dt>
                    <dd className="font-medium">{a.teamName}</dd>
                  </div>
                )}
                {a.freelancerId && (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="flex items-center gap-1.5 text-muted-foreground"><Handshake aria-hidden="true" className="size-4" />المتعاون</dt>
                      <dd className="font-medium">{a.freelancerName}</dd>
                    </div>
                    <div className="rounded-xl bg-orange-50 px-3 py-2 text-orange-900">
                      <dt className="text-xs font-medium text-orange-800/80">سبب الاستعانة بالمتعاون</dt>
                      <dd className="mt-0.5">{a.reason}</dd>
                    </div>
                  </>
                )}
              </dl>
            ) : <p className="mt-2 text-sm text-muted-foreground">لم يُكلَّف فريق أو متعاون بعد.</p>}
          </section>
        )}
        {assign && assigning && <AssignDialog ticket={t} options={assign} onClose={() => setAssigning(false)} onSave={onAssign} />}

 <TicketOpsSections ticket={t} canDispatch={canDispatch} canQuote={canQuote} onSaved={onSaved} />

        <section aria-labelledby="ticket-timeline" className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
          <h3 id="ticket-timeline" className="mb-4 text-xs font-medium text-muted-foreground">مسار البلاغ</h3>
          <Timeline ticket={t} />
        </section>

        {/* الإجراء الهدّام في آخر المحتوى، بعيداً عن أزرار المراحل، ولا يُنفَّذ إلا بعد التأكيد */}
        {onDelete && <DeleteTicket number={t.number} onDelete={onDelete} />}
      </SheetBody>

      {(actions.length > 0 || (t.status === "awaiting_quote" && canQuote)) && (
        <SheetFooter className="flex flex-col gap-2">
          {actions.filter((a) => a.primary).map((a) => (
            <Button key={a.to} type="button" size="lg" className="w-full rounded-xl text-base font-semibold" onClick={() => onAdvance(a.to)}>{a.label}</Button>
          ))}
          {t.status === "awaiting_quote" && canQuote && (
            <Button asChild variant="secondary" size="lg" className="w-full rounded-xl bg-[#767680]/12 text-base font-semibold text-primary">
              {/* من البلاغ: عميله وعقده جاهزان، والعرض يُربط بالبلاغ عند الحفظ؛ وإن صدر من قبل يُفتح هو */}
              <Link href={t.quote ? `/documents/${t.quote.docId}` : `/documents/new?type=quote&ticket=${t.id}`}><ReceiptText data-icon="inline-start" />{t.quote ? "فتح عرض السعر" : "إصدار عرض سعر"}</Link>
            </Button>
          )}
          {actions.filter((a) => !a.primary).map((a) => (
            <Button key={a.to} type="button" variant="secondary" size="lg" className="w-full rounded-xl bg-[#767680]/12 text-base font-semibold text-primary" onClick={() => onAdvance(a.to)}>{a.label}</Button>
          ))}
        </SheetFooter>
      )}
    </SheetContent>
  );
}

/**
 * تكليف البلاغ: فريق داخلي و/أو متعاون (واحد على الأقل). اختيار متعاون يُظهر حقل سبب الاستعانة به، وهو إلزامي معه.
 */
function AssignDialog({ ticket: t, options, onClose, onSave }: {
  ticket: Ticket; options: AssignOptions; onClose: () => void;
  onSave: (body: { teamId: string | null; freelancerId: string | null; reason: string } | { clear: true }) => Promise<void>;
}) {
  const NONE = "none";
  const [teamId, setTeamId] = useState(t.assignment?.teamId ?? NONE);
  const [freelancerId, setFreelancerId] = useState(t.assignment?.freelancerId ?? NONE);
  const [reason, setReason] = useState(t.assignment?.reason ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const hasFreelancer = freelancerId !== NONE;
  const ready = (teamId !== NONE || hasFreelancer) && (!hasFreelancer || reason.trim() !== "");
  const lbl = "mb-1.5 block text-sm font-medium";

  async function run(body: Parameters<typeof onSave>[0]) {
    setBusy(true); setErr(null);
    try { await onSave(body); onClose(); } catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (teamId === NONE && !hasFreelancer) { setErr("اختر فريقاً أو متعاوناً على الأقل"); return; }
    if (hasFreelancer && !reason.trim()) { setErr("اكتب سبب الاستعانة بالمتعاون"); return; }
    void run({ teamId: teamId === NONE ? null : teamId, freelancerId: hasFreelancer ? freelancerId : null, reason: hasFreelancer ? reason : "" });
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent dir="rtl" className="max-h-[90dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md" closeDisabled={busy}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-xl font-bold">تكليف البلاغ <bdi dir="ltr" className="tabular-nums text-muted-foreground">#{t.number}</bdi></DialogTitle>
          <DialogDescription>فريق داخلي، أو متعاون خارجي، أو كلاهما.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
          <DialogBody className="flex flex-col gap-5 px-6 pb-2">
            <div>
              <label htmlFor="as-team" className={lbl}>الفريق الداخلي</label>
              {options.teams.length === 0
                ? <p className="rounded-xl bg-muted/50 px-3.5 py-3 text-sm text-muted-foreground">لا فرق بعد. أنشئها من «فريق العمل» ← الفرق.</p>
                : <ChoiceSelect id="as-team" value={teamId} onValueChange={(v) => { setTeamId(v); setErr(null); }}
                    options={[{ value: NONE, label: "بلا فريق" }, ...options.teams.map((x) => ({ value: x.id, label: x.name }))]} />}
            </div>
            <div className="flex flex-col gap-4">
              <div>
                <label htmlFor="as-free" className={lbl}>المتعاون <span className="text-xs font-normal text-muted-foreground">(من الجهات الخارجية)</span></label>
                {options.freelancers.length === 0
                  ? <p className="rounded-xl bg-muted/50 px-3.5 py-3 text-sm text-muted-foreground">لا متعاونين بعد. أضفهم من «الجهات الخارجية» ← متعاونين.</p>
                  : <ChoiceSelect id="as-free" value={freelancerId} onValueChange={(v) => { setFreelancerId(v); setErr(null); }}
                      options={[{ value: NONE, label: "بلا متعاون" }, ...options.freelancers.map((x) => ({ value: x.id, label: x.name }))]} />}
              </div>
              {hasFreelancer && (
                <div className="animate-in fade-in slide-in-from-top-2 duration-200 motion-reduce:animate-none">
                  <label htmlFor="as-reason" className={lbl}>سبب الاستعانة بالمتعاون <span aria-hidden="true" className="text-red-600">*</span></label>
                  <textarea id="as-reason" required rows={3} maxLength={500} aria-required="true"
                    className={`${fieldClassName} resize-y py-2.5 leading-relaxed`} value={reason} onChange={(e) => { setReason(e.target.value); setErr(null); }}
                    placeholder="مثال: ضغط عمل على الفرق الداخلية، أو الحاجة لخبرة متخصصة..." />
                </div>
              )}
            </div>
            {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          </DialogBody>
          <div className="flex shrink-0 flex-col gap-2 px-6 pt-4 pb-6">
            <Button type="submit" size="lg" disabled={busy || !ready} className="h-12 w-full rounded-full text-base font-bold">
              {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy ? "جارٍ الحفظ…" : "حفظ التكليف"}
            </Button>
            {t.assignment && (
              <button type="button" disabled={busy} onClick={() => void run({ clear: true })}
                className="press-feedback min-h-11 rounded-xl text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50">إلغاء التكليف</button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** «حذف البلاغ»: زر نغمي أحمر، ثم نافذة تأكيد (إلغاء محايد، وحذف نهائي أحمر). أثناء التنفيذ لا تُغلق النافذة */
function DeleteTicket({ number, onDelete }: { number: number; onDelete: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  async function confirm() {
    setIsDeleting(true);
    try { await onDelete(); setOpen(false); }
    catch (x) { toast.error(x instanceof Error && x.message ? x.message : "تعذّر حذف البلاغ"); }
    finally { setIsDeleting(false); }
  }
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!isDeleting) setOpen(o); }}>
      <AlertDialogTrigger asChild>
        <button type="button" className="press-feedback mt-6 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-red-50 py-3 font-medium text-red-600 hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40">
          <Trash2 aria-hidden="true" className="size-4" />حذف البلاغ
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
        <AlertDialogTitle className="text-lg font-bold">تأكيد حذف البلاغ</AlertDialogTitle>
        <AlertDialogDescription className="text-sm text-muted-foreground">
          هل أنت متأكد من رغبتك في حذف هذا البلاغ (<bdi dir="ltr" className="tabular-nums">#{number}</bdi>) بشكل نهائي؟ لا يمكن التراجع عن هذا الإجراء.
        </AlertDialogDescription>
        <div className="flex flex-col gap-2">
          <Button type="button" size="lg" disabled={isDeleting} onClick={() => void confirm()}
            className="min-h-11 w-full rounded-xl bg-red-600 text-base font-bold text-white hover:bg-red-700">
            {isDeleting && <Loader2 data-icon="inline-start" className="animate-spin" />}{isDeleting ? "جارٍ الحذف…" : "حذف نهائي"}
          </Button>
          <AlertDialogCancel asChild>
            <Button type="button" variant="secondary" size="lg" disabled={isDeleting} className="min-h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button>
          </AlertDialogCancel>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// لون النقطة النابضة يطابق لون شارة الحالة الحالية
const PULSE: Record<TicketStatus, string> = {
  open: "bg-red-500", visited: "bg-blue-500", processed: "bg-indigo-500", awaiting_quote: "bg-orange-500", resolved: "bg-green-500",
};
const STATE_TEXT: Record<StepState, string> = { done: "مكتملة", current: "الحالة الحالية", skipped: "لم تلزم", upcoming: "لم تبدأ" };

function Timeline({ ticket: t }: { ticket: Ticket }) {
  const states = TICKET_STATUSES.map((s) => stepState(t, s));
  return (
    <ol>
      {TICKET_STATUSES.map((s, i) => {
        const st = states[i];
        const next = states[i + 1];
        const at = t.history[s];
        return (
          <li key={s} aria-current={st === "current" ? "step" : undefined} className="relative flex gap-3 pb-6 last:pb-0">
            {next && (
              <span aria-hidden="true" className={`absolute start-[15px] top-8 bottom-0 w-0.5 ${next === "upcoming" ? "bg-black/10" : "bg-green-500"}`} />
            )}
            <StepMarker state={st} status={s} />
            <div className="min-w-0 pt-1">
              <p className={st === "upcoming" || st === "skipped" ? "text-muted-foreground" : "font-semibold"}>
                {TICKET_LABEL[s]}
                <span className="sr-only"> — {STATE_TEXT[st]}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {st === "skipped" ? "لم يلزم لهذا البلاغ" : st === "upcoming" ? "بانتظار المرحلة السابقة" : at ? fmtDateTime(at) : ""}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function StepMarker({ state, status }: { state: StepState; status: TicketStatus }) {
  if (state === "done") {
    return (
      <span aria-hidden="true" className="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full bg-green-500 text-white">
        <Check className="size-4" strokeWidth={3} />
      </span>
    );
  }
  if (state === "current") {
    return (
      <span aria-hidden="true" className="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full bg-white ring-2 ring-black/5">
        <span className={`absolute size-3 rounded-full opacity-60 animate-ping motion-reduce:animate-none ${PULSE[status]}`} />
        <span className={`relative size-3 rounded-full ${PULSE[status]}`} />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className={`relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border-2 bg-white ${state === "skipped" ? "border-dashed border-black/15" : "border-black/10"}`}>
      <span className="size-2 rounded-full bg-black/15" />
    </span>
  );
}

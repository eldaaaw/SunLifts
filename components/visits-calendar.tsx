"use client";

import { VisitSearch } from "./visit-search";
import { ChevronLeft, ChevronRight, Info, Loader2, LocateFixed, MapPin } from "lucide-react";
import Link from "next/link";
import { CompactSegment } from "@/components/ui/compact-segment";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "sonner";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import arLocale from "@fullcalendar/core/locales/ar";
import type { DatesSetArg, EventDropArg } from "@fullcalendar/core";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { VisitContactCard } from "@/components/visit-contact-card";
import { ElevatorDetailsPrompt } from "@/components/elevator-details-prompt";
import { GeoError, locateMapUrl } from "@/lib/geo";
import {
  HISTORY_LABEL,
  VISIT_LABEL,
  quoteColor,
  type Visit,
  type VisitDetail,
  type VisitFilter,
  type VisitStats,
  type VisitUpdate,
  type ElevatorChecklist,
} from "@/lib/visit-types";
import type { Support } from "@/lib/civil-defense";
import type { InstallVisit } from "@/lib/execution-types";

// زيارات التركيب (متابعة التنفيذ): لون الهوية الأخضر الداكن صريحاً، تمييزاً لها عن زيارات الصيانة بألوانها
const INSTALL = { bg: "#344e41", ink: "#ffffff" };

// Preserve Arabic labels while using Latin digits in calendar dates and counts.
const calendarLocale = { ...arLocale, code: "ar-u-nu-latn" };
const visitNumber = new Intl.NumberFormat("ar-SA", { numberingSystem: "latn" });

const titles: Record<VisitFilter, string> = {
  today: "زيارات اليوم",
  completed: "الزيارات المكتملة اليوم",
  remaining: "الزيارات المتبقية هذا الشهر",
  overdue: "زيارات لم تكتمل هذا الشهر",
};
const colors = {
  yellow: "#FEF3C7",
  blue: "#F0F9FF",
  green: "#DCFCE7",
  red: "#FEE2E2",
  neutral: "#F8FAFC",
};
const ink = {
  yellow: "#1E293B",
  blue: "#1E293B",
  green: "#1E293B",
  red: "#991B1B",
  neutral: "#1E293B",
};
const toneBorder = {
  yellow: "border-r-[#D97706]",
  blue: "border-r-[#0284C7]",
  green: "border-r-[#15803D]",
  red: "border-r-[#DC2626]",
  neutral: "border-r-slate-300",
};
function visitStripe(v: Visit) {
  if (v.status.startsWith("completed")) return "green" as const;
  if (quoteColor(v) === "yellow" || v.status === "not_completed") return "yellow" as const;
  if (v.status === "scheduled") return "blue" as const;
  return quoteColor(v);
}
/** عنوان الحدث: الاسم الداخلي إن وُجد، وإلا اسم العميل أو المبنى. */
function eventTitle(internalName: string | null | undefined, clientName: string, siteName?: string) {
  const internal = internalName?.trim();
  if (internal) return internal;
  return clientName.trim() || siteName?.trim() || "";
}
const chipBg = {
  yellow: "bg-amber-50",
  blue: "bg-sky-50",
  green: "bg-green-50",
  red: "bg-red-50",
  neutral: "bg-slate-100",
} as const;
const chipDot = {
  yellow: "bg-amber-500",
  blue: "bg-sky-600",
  green: "bg-green-600",
  red: "bg-red-500",
  neutral: "bg-slate-400",
} as const;
function EventChip({ title, tone }: { title: string; tone: keyof typeof chipBg }) {
  return (
    <div className={`flex min-w-0 items-center gap-1.5 rounded-md p-1 px-2 ${chipBg[tone]}`}>
      <span aria-hidden="true" className={`h-2 w-2 flex-shrink-0 rounded-full ${chipDot[tone]}`} />
      <span className="truncate text-sm font-medium text-slate-800">{title}</span>
    </div>
  );
}
const colorLabels = {
  yellow: "مسودة / لم يُرسل",
  blue: "أُرسل / بانتظار التنفيذ",
  green: "معتمد ومنفّذ",
  red: "المساندة",
  neutral: "بدون عرض سعر",
};
/* ---------- الجوال: جدول أعمال للشهر بدل شبكة الشهر (نفس نقطة انكسار شريط التنقل 48rem) ---------- */
const PHONE_QUERY = "(max-width: 47.99rem)";
const subscribePhone = (cb: () => void) => {
  const m = window.matchMedia(PHONE_QUERY);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const isPhoneNow = () => window.matchMedia(PHONE_QUERY).matches;
/** نطاق الشهر YYYY-MM: من أوله إلى أول الشهر التالي (حصري)، كما يرسله التقويم */
function monthSpan(month: string) {
  const [y, m] = month.split("-").map(Number);
  return { start: `${month}-01`, end: new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10) };
}
const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
const monthTitle = new Intl.DateTimeFormat("ar-u-nu-latn", { month: "long", year: "numeric", timeZone: "UTC" });
const dayTitle = new Intl.DateTimeFormat("ar-u-nu-latn", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** حالات بند فحص الزيارة بضغطة واحدة (لم يُفحص هي الحالة الأولى لكل بند) */
const VISIT_CHECK_OPTIONS: { value: "ok" | "issue" | "pending"; label: string; tone: string }[] = [
  { value: "ok", label: "سليم", tone: "text-green-700" },
  { value: "issue", label: "ملاحظة", tone: "text-amber-700" },
  { value: "pending", label: "لم يُفحص", tone: "text-slate-700" },
];
/** الملاحظة لا تُحفظ إلا مع «ملاحظة»: تبقى في الذاكرة إن ضُغط غيرها خطأً، وتُحذف عند الحفظ */
const withIssueNotesOnly = (list: ElevatorChecklist[]) =>
  list.map((e) => ({ ...e, checks: e.checks.map((c) => (c.state === "issue" ? c : { ...c, note: "" })) }));
const button =
  "rounded-xl bg-secondary px-4 py-2.5 text-sm font-medium transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50";
const field =
  "w-full rounded-xl border-0 bg-secondary px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-sky-300";
async function request<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(
    url,
    body
      ? {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? "تعذّر الاتصال بالخادم");
  return json as T;
}
type Props = {
  today: string;
  initialStats: VisitStats;
  initialVisit?: string;
  initialFilter?: VisitFilter;
  manage: boolean;
  viewContract: boolean;
  viewQuote: boolean;
  createQuote: boolean;
  /** مواعيد المساندة المجدولة (من قاعدة البيانات) */
  supports: Support[];
};

export function VisitsCalendar(props: Props) {
  const router = useRouter();
  const [stats, setStats] = useState(props.initialStats);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [installs, setInstalls] = useState<InstallVisit[]>([]);
  const [range, setRange] = useState<{ start: string; end: string } | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<string | null>(
    props.initialVisit ?? null,
  );
  const [quick, setQuick] = useState<VisitFilter | null>(props.initialFilter ?? null);
  const [quickRows, setQuickRows] = useState<Visit[] | null>(null);
  const [quickError, setQuickError] = useState("");
  const [moving, setMoving] = useState(false);
  // null قبل معرفة حجم الشاشة (العرض في الخادم وأول عرض): لا تُرسم الشبكة ولا القائمة فلا يومض الشكل الخطأ
  const phone = useSyncExternalStore(subscribePhone, isPhoneNow, () => null);
  const [month, setMonth] = useState(props.today.slice(0, 7));
  // الشاشة الواسعة: نطاق شبكة التقويم (يشمل أيام الأسابيع المجاورة)، والجوال: الشهر المعروض في القائمة
  const span = phone === null ? null : phone ? monthSpan(month) : range;
  const spanStart = span?.start, spanEnd = span?.end;
  const sequence = useRef(0);
  const refresh = useCallback(
    (signal?: AbortSignal) => {
      if (!spanStart || !spanEnd) return Promise.resolve();
      const seq = ++sequence.current;
      return request<{ visits: Visit[]; stats: VisitStats; installs?: InstallVisit[] }>(
        `/api/visits?start=${spanStart}&end=${spanEnd}`,
      )
        .then((result) => {
          if (seq === sequence.current && !signal?.aborted) {
            setVisits(result.visits);
            setInstalls(result.installs ?? []);
            setStats(result.stats);
            setError("");
          }
        })
        .catch((e) => {
          if (seq === sequence.current && !signal?.aborted) setError(e.message);
        })
        .finally(() => {
          if (seq === sequence.current && !signal?.aborted) setLoading(false);
        });
    },
    [spanStart, spanEnd],
  );
  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    const timer = setInterval(() => void refresh(controller.signal), 60000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [refresh]);
  useEffect(() => {
    if (!quick) return;
    let active = true;
    request<{ visits: Visit[] }>(`/api/visits?filter=${quick}`)
      .then((r) => {
        if (active) setQuickRows(r.visits);
      })
      .catch((e) => {
        if (active) setQuickError(e.message);
      });
    return () => {
      active = false;
    };
  }, [quick]);
  function datesSet(info: DatesSetArg) {
    const start = info.startStr.slice(0, 10),
      end = info.endStr.slice(0, 10);
    setLoading(true);
    setRange((old) =>
      old?.start === start && old?.end === end ? old : { start, end },
    );
    // الشهر المعروض في الشبكة يبقى هو نفسه إن صغرت الشاشة إلى الجوال
    setMonth(info.view.currentStart.toISOString().slice(0, 7));
  }
  function goMonth(next: string) {
    if (next === month) return;
    setLoading(true);
    setMonth(next);
  }
  function openEvent(e: AgendaItem) {
    if (e.kind === "visit") setSelected(e.visit.id);
  }
  function openQuick(filter: VisitFilter) {
    setQuickRows(null);
    setQuickError("");
    setQuick(filter);
  }
  async function drop(info: EventDropArg) {
    const visit = visits.find((v) => v.id === info.event.id);
    if (!visit || moving) {
      info.revert();
      return;
    }
    setMoving(true);
    setError("");
    setNotice("");
    try {
      const result = await request<VisitDetail>(`/api/visits/${visit.id}`, {
        action: "reschedule",
        version: visit.version,
        date: info.event.startStr.slice(0, 10),
      });
      setNotice(
        `حُفظ موعد الزيارة: ${result.visit.date}${result.visit.date !== info.event.startStr.slice(0, 10) ? " — تم ترحيل الجمعة إلى السبت" : ""}`,
      );
      await refresh();
    } catch (e) {
      info.revert();
      setError((e as Error).message);
    } finally {
      setMoving(false);
    }
  }
  return (
    <div className="visits-page space-y-7">
      <header>
        <p className="mb-2 text-xs font-medium tracking-wide text-sky-700">
          الصيانة الوقائية
        </p>
        <h1 className="type-large-title">
          الزيارات الدورية الشهرية
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          زيارة شهرية لكل عقد فعّال. مواعيد الجمعة تُرحّل تلقائياً إلى السبت.
        </p>
      </header>
      <VisitSearch today={props.today} onOpen={setSelected} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(Object.keys(titles) as VisitFilter[]).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => openQuick(key)}
            className="rounded-3xl bg-card p-4 text-start ring-1 ring-inset ring-border hover:bg-sky-50 md:p-5"
            aria-label={`${titles[key]}، ${visitNumber.format(stats[key])}`}
          >
            <h2 className="min-h-10 text-sm text-muted-foreground">{titles[key]}</h2>
            <p
              className={`my-3 text-start text-4xl font-semibold tabular-nums ${key === "overdue" ? "text-amber-700" : "text-foreground"}`}
            >
              {visitNumber.format(stats[key])}
            </p>
            <span className="text-sm text-sky-700">عرض القائمة</span>
          </button>
        ))}
      </div>
      <section
        className="rounded-3xl bg-card p-3 ring-1 ring-inset ring-border md:p-6"
        aria-label="تقويم زيارات الصيانة الوقائية"
      >
        <div className="mb-5 hidden flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground md:flex">
          {(Object.keys(colors) as (keyof typeof colors)[]).map((c) => (
            <span key={c} className="flex items-center gap-2">
              <i
                aria-hidden
                className="h-3 w-3 rounded-full"
                style={{
                  background: colors[c],
                  boxShadow: `inset 0 0 0 1px ${ink[c]}25`,
                }}
              />
              {colorLabels[c]}
            </span>
          ))}
          <span className="flex items-center gap-2">
            <i aria-hidden className="h-3 w-3 rounded-full" style={{ background: INSTALL.bg }} />
            زيارة تركيب
          </span>
          <span className="ms-auto">
            {props.manage ? "اسحب الزيارة لتغيير موعدها" : "عرض فقط"} · توقيت
            الرياض
          </span>
        </div>
        <div className="mb-3 min-h-5 text-sm" aria-live="polite">
          {error ? (
            <span role="alert" className="text-red-700">
              {error}{" "}
              <button className="underline" onClick={() => void refresh()}>
                إعادة المحاولة
              </button>
            </span>
          ) : moving ? (
            "جارٍ حفظ الموعد…"
          ) : (
            notice || (loading ? "جارٍ تحديث التقويم…" : "")
          )}
        </div>
        {phone === null ? (
          <div aria-hidden="true" className="h-96" />
        ) : phone ? (
          <MobileAgenda
            month={month}
            today={props.today}
            visits={visits}
            supports={props.supports}
            installs={installs}
            manage={props.manage}
            onMonth={goMonth}
            onOpen={openEvent}
          />
        ) : (
        <FullCalendar
          plugins={[dayGridPlugin, interactionPlugin]}
          initialView="dayGridMonth"
          initialDate={`${month}-01`}
          now={props.today}
          locale={calendarLocale}
          direction="rtl"
          timeZone="UTC"
          firstDay={6}
          headerToolbar={{ start: "prev,next today", center: "title", end: "" }}
          buttonText={{ today: "اليوم" }}
          height="auto"
          fixedWeekCount={false}
          dayMaxEvents={3}
          moreLinkText={(n) => `+${n} أخرى`}
          eventDisplay="block"
          editable={props.manage && !moving}
          eventDurationEditable={false}
          datesSet={datesSet}
          eventDrop={drop}
          eventClick={(info) => {
            if (info.event.extendedProps.support) router.push("/civil-defense");
            else if (info.event.extendedProps.install) router.push(`/executions/${(info.event.extendedProps.install as InstallVisit).quoteRootId}`);
            else setSelected(info.event.id);
          }}
          events={[
            ...visits.map((v) => ({
              id: v.id,
              title: eventTitle(v.internalName, v.clientName, v.siteName),
              start: v.date,
              allDay: true,
              editable:
                props.manage &&
                !moving &&
                v.contractActive &&
                !v.status.startsWith("completed"),
              backgroundColor: "transparent",
              borderColor: "transparent",
              extendedProps: { visit: v },
            })),
            ...props.supports.map((support) => ({
              id: `support-${support.id}`,
              title: support.agent.trim() || "المساندة",
              start: support.iso,
              allDay: true,
              editable: false,
              backgroundColor: "transparent",
              borderColor: "transparent",
              extendedProps: { support },
            })),
            ...installs.map((install) => ({
              id: `install-${install.id}`,
              title: eventTitle(install.internalName, install.clientName),
              start: install.date,
              allDay: true,
              editable: false,
              backgroundColor: "transparent",
              borderColor: "transparent",
              extendedProps: { install },
            })),
          ]}
          eventContent={(info) => {
            if (info.event.extendedProps.install) {
              const install = info.event.extendedProps.install as InstallVisit;
              return (
                <div className={install.status === "done" ? "opacity-70" : undefined}>
                  <EventChip title={eventTitle(install.internalName, install.clientName)} tone="green" />
                </div>
              );
            }
            if (info.event.extendedProps.support) {
              const support = info.event.extendedProps.support as Support;
              return <EventChip title={support.agent.trim() || "المساندة"} tone="red" />;
            }
            const v = info.event.extendedProps.visit as Visit;
            return <EventChip title={eventTitle(v.internalName, v.clientName, v.siteName)} tone={visitStripe(v)} />;
          }}
          eventDidMount={(info) => {
            if (info.event.extendedProps.install) {
              const install = info.event.extendedProps.install as InstallVisit;
              info.el.setAttribute("aria-label", `زيارة تركيب، ${install.date}، ${eventTitle(install.internalName, install.clientName)}${install.status === "done" ? "، تمت" : ""}`);
              info.el.setAttribute("tabindex", "0");
              info.el.setAttribute("role", "link");
              info.el.onkeydown = (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  router.push(`/executions/${install.quoteRootId}`);
                }
              };
              return;
            }
            if (info.event.extendedProps.support) {
              const support = info.event.extendedProps.support as Support;
              info.el.setAttribute("aria-label", `المساندة، ${support.iso}، ${support.agent}، ${support.amount} ريال`);
              info.el.setAttribute("tabindex", "0");
              info.el.setAttribute("role", "button");
              info.el.onkeydown = (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  router.push("/civil-defense");
                }
              };
              return;
            }
            const v = info.event.extendedProps.visit as Visit;
            info.el.setAttribute(
              "aria-label",
              `${eventTitle(v.internalName, v.clientName, v.siteName)}، ${v.date}، ${VISIT_LABEL[v.status]}، ${colorLabels[quoteColor(v)]}`,
            );
            info.el.setAttribute("tabindex", "0");
            info.el.setAttribute("role", "button");
            info.el.onkeydown = (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setSelected(v.id);
              }
            };
          }}
        />
        )}
      </section>
      <Dialog
        open={!!quick}
        onOpenChange={(open) => {
          if (!open) setQuick(null);
        }}
      >
        <DialogContent
          dir="rtl"
          className="max-h-[85dvh] overflow-y-auto rounded-3xl p-6 ring-0 sm:max-w-xl"
        >
          <DialogTitle className="pt-5 text-lg">
            {quick ? titles[quick] : ""}
          </DialogTitle>
          <DialogDescription>
            توقيت الرياض. اضغط الزيارة لعرض تفاصيلها.
          </DialogDescription>
          {quickError ? (
            <p role="alert" className="text-red-700">
              {quickError}
            </p>
          ) : quickRows === null ? (
            <p role="status">جارٍ التحميل…</p>
          ) : quickRows.length === 0 ? (
            <p className="py-6 text-center text-muted-foreground">
              لا توجد زيارات في هذه القائمة.
            </p>
          ) : (
            <ul className="space-y-2">
              {quickRows.map((v) => (
                <li key={v.id}>
                  <button
                    className="flex w-full items-center justify-between gap-3 rounded-2xl bg-secondary p-4 text-start hover:bg-sky-50"
                    onClick={() => {
                      setQuick(null);
                      setSelected(v.id);
                    }}
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold">{eventTitle(v.internalName, v.clientName, v.siteName)}</span>
                      <small className="mt-1 block text-muted-foreground">
                        {v.internalName?.trim() ? `${v.clientName} · ` : ""}{v.siteName} · {VISIT_LABEL[v.status]}{v.serial ? ` · ${v.serial}` : ""}
                        {v.elevatorsCount > 0 ? ` · ${v.elevatorsCount} مصاعد` : ""}
                      </small>
                    </span>
                    <time dir="ltr" className="shrink-0 tabular-nums">{v.date}</time>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
      {selected && (
        <VisitModal
          key={selected}
          id={selected}
          {...props}
          onClose={() => setSelected(null)}
          onChanged={() => void refresh()}
        />
      )}
    </div>
  );
}

type AgendaItem =
  | { kind: "visit"; key: string; date: string; visit: Visit }
  | { kind: "support"; key: string; date: string; support: Support }
  | { kind: "install"; key: string; date: string; install: InstallVisit };
const KIND_ORDER = { visit: 0, install: 1, support: 2 } as const;
const agendaCard =
  "press-feedback block w-full border-r-4 bg-white px-4 py-3 text-start outline-none transition-colors hover:bg-slate-50 focus-visible:bg-sky-50";

/** دليل الألوان (للجوال داخل نافذة منبثقة) */
function Legend({ manage }: { manage: boolean }) {
  return (
    <div className="space-y-2 text-sm">
      {(Object.keys(colors) as (keyof typeof colors)[]).map((c) => (
        <p key={c} className="flex items-center gap-2.5">
          <i aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: colors[c], boxShadow: `inset 0 0 0 1px ${ink[c]}25` }} />
          {colorLabels[c]}
        </p>
      ))}
      <p className="flex items-center gap-2.5">
        <i aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: INSTALL.bg }} />
        زيارة تركيب
      </p>
      <p className="border-t border-border/60 pt-2 text-xs text-muted-foreground">
        {manage ? "اضغط الزيارة لفتحها وتغيير موعدها" : "عرض فقط"} · توقيت الرياض
      </p>
    </div>
  );
}

/**
 * الجوال: زيارات الشهر قائمة عمودية مجمّعة باليوم (بلا أيام فارغة)، وكل زيارة بطاقة كاملة النص
 * بلون حالتها شريطاً جانبياً. التنقل بين الأشهر من الرأس، ودليل الألوان في زر المعلومات.
 */
function MobileAgenda({ month, today, visits, supports, installs, manage, onMonth, onOpen }: {
  month: string; today: string; visits: Visit[]; supports: Support[]; installs: InstallVisit[]; manage: boolean;
  onMonth: (month: string) => void; onOpen: (item: AgendaItem) => void;
}) {
  const inMonth = (d: string) => d.startsWith(month);
  const items: AgendaItem[] = [
    ...visits.filter((v) => inMonth(v.date)).map((v) => ({ kind: "visit" as const, key: v.id, date: v.date, visit: v })),
    ...installs.filter((x) => inMonth(x.date)).map((x) => ({ kind: "install" as const, key: `install-${x.id}`, date: x.date, install: x })),
    ...supports.filter((x) => inMonth(x.iso)).map((x) => ({ kind: "support" as const, key: `support-${x.id}`, date: x.iso.slice(0, 10), support: x })),
  ].sort((a, b) => a.date.localeCompare(b.date) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
  const days = [...new Set(items.map((i) => i.date))];
  const thisMonth = today.slice(0, 7);
  function goToday() {
    if (month !== thisMonth) onMonth(thisMonth);
    else document.getElementById(`agenda-${today}`)?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  const iconBtn = "press-feedback flex size-11 shrink-0 items-center justify-center rounded-full text-sky-700 hover:bg-sky-50";
  return (
    <div>
      <div className="mb-4 flex items-center gap-1">
        <h2 className="min-w-0 flex-1 truncate text-xl font-bold" aria-live="polite">{monthTitle.format(new Date(`${month}-01T00:00:00Z`))}</h2>
        {month !== thisMonth && (
          <button type="button" onClick={goToday} className="press-feedback min-h-11 rounded-full px-3 text-sm font-semibold text-sky-700 hover:bg-sky-50">اليوم</button>
        )}
        <button type="button" aria-label="الشهر السابق" className={iconBtn} onClick={() => onMonth(shiftMonth(month, -1))}><ChevronRight className="size-5" /></button>
        <button type="button" aria-label="الشهر التالي" className={iconBtn} onClick={() => onMonth(shiftMonth(month, 1))}><ChevronLeft className="size-5" /></button>
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" aria-label="دليل الألوان" className={`${iconBtn} text-muted-foreground`}><Info className="size-5" /></button>
          </PopoverTrigger>
          <PopoverContent dir="rtl" align="end" className="w-64 rounded-2xl p-4">
            <Legend manage={manage} />
          </PopoverContent>
        </Popover>
      </div>
      {days.length === 0 ? (
        <p className="rounded-2xl bg-secondary/60 px-4 py-10 text-center text-sm text-muted-foreground">لا توجد زيارات في هذا الشهر.</p>
      ) : (
        <div className="space-y-5">
          {days.map((day) => (
            <section key={day} id={`agenda-${day}`} aria-labelledby={`agenda-h-${day}`} className="scroll-mt-24">
              <h3 id={`agenda-h-${day}`} className={`mb-1.5 px-1 text-[13px] font-semibold ${day === today ? "text-sky-700" : "text-muted-foreground"}`}>
                {day === today ? "اليوم · " : ""}{dayTitle.format(new Date(`${day}T00:00:00Z`))}
              </h3>
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl ring-1 ring-black/5">
                {items.filter((i) => i.date === day).map((i) => <li key={i.key}><AgendaCard item={i} onOpen={onOpen} /></li>)}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function AgendaCard({ item, onOpen }: { item: AgendaItem; onOpen: (item: AgendaItem) => void }) {
  if (item.kind === "install") {
    const x = item.install;
    return (
      <Link href={`/executions/${x.quoteRootId}`} className={`${agendaCard} ${x.status === "done" ? "opacity-70" : ""}`} style={{ borderRightColor: INSTALL.bg }}>
        <span className="block text-[15px] font-semibold leading-snug">تركيب — {x.clientName}</span>
        {x.note && <span className="mt-0.5 block text-sm text-muted-foreground">{x.note}</span>}
        <span className="mt-1 block text-xs text-muted-foreground">
          {x.status === "done" ? "تمت" : "مجدولة"}{x.serial && <> · <bdi dir="ltr" className="tabular-nums">{x.serial}</bdi></>}
        </span>
      </Link>
    );
  }
  if (item.kind === "support") {
    const x = item.support;
    return (
      <Link href="/civil-defense" className={`${agendaCard} ${toneBorder.red}`}>
        <span className="block text-[15px] font-semibold leading-snug text-red-800">المساندة — {x.agent}</span>
        <span className="mt-0.5 block text-sm text-red-700"><bdi dir="ltr" className="tabular-nums">{x.amount}</bdi> ريال</span>
      </Link>
    );
  }
  const v = item.visit;
  return (
    <button type="button" onClick={() => onOpen(item)} className={`${agendaCard} ${toneBorder[visitStripe(v)]}`}
      aria-label={`${eventTitle(v.internalName, v.clientName, v.siteName)}، ${v.siteName}، ${VISIT_LABEL[v.status]}${v.serial ? `، العقد ${v.serial}` : ""}`}>
      {/* اسم الفندق أولاً (الاسم الداخلي)، ثم الشركة والموقع */}
      <span className="block text-[15px] font-semibold leading-snug text-slate-900">{eventTitle(v.internalName, v.clientName, v.siteName)}</span>
      {(() => {
        const title = eventTitle(v.internalName, v.clientName, v.siteName);
        const sub = [v.clientName, v.siteName].filter((x, i, a) => x && x !== title && a.indexOf(x) === i).join(" · ");
        return sub && <span className="mt-0.5 block text-sm text-slate-600">{sub}</span>;
      })()}
      <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
        <span className="rounded-full px-2 py-0.5 font-semibold" style={{ background: colors[visitStripe(v)], color: ink[visitStripe(v)] }}>{VISIT_LABEL[v.status]}</span>
        {v.serial && <span>العقد <bdi dir="ltr" className="tabular-nums">{v.serial}</bdi></span>}
        {v.quoteRootId && <span>عرض السعر {v.quoteSerial ? <bdi dir="ltr" className="tabular-nums">{v.quoteSerial}</bdi> : "(مسودة)"} · {colorLabels[quoteColor(v)]}</span>}
        {!v.contractActive && <span className="text-amber-700">عقد غير فعّال</span>}
      </span>
    </button>
  );
}

function VisitModal({
  id,
  manage,
  viewContract,
  viewQuote,
  createQuote,
  today,
  onClose,
  onChanged,
}: Props & { id: string; onClose: () => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<VisitDetail | null>(null);
  const [checklist, setChecklist] = useState<ElevatorChecklist[]>([]);
  const [date, setDate] = useState("");
  const [notes, setNotes] = useState("");
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState(false);
  const [template, setTemplate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [locating, setLocating] = useState(false);
  const [focusNote, setFocusNote] = useState<string | null>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const load = useCallback((d: VisitDetail) => {
    setDetail(d);
    setChecklist(d.visit.checklist);
    setDate(d.visit.date);
    setNotes(d.visit.notes);
    setReason(d.visit.reason);
    setDirty(false);
  }, []);
  useEffect(() => {
    let active = true;
    request<VisitDetail>(`/api/visits/${id}`)
      .then((d) => {
        if (active) load(d);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [id, load]);
  const visit = detail?.visit;
  const done = !!visit?.status.startsWith("completed");
  const editable = manage && !done && !!visit?.contractActive;
  const canFinish = editable && !!visit && visit.date <= today;
  async function save(
    input:
      | Omit<Extract<VisitUpdate, { action: "reschedule" }>, "version">
      | Omit<Extract<VisitUpdate, { action: "save" }>, "version">
      | Omit<Extract<VisitUpdate, { action: "finish" }>, "version">,
  ) {
    if (!visit) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await request<VisitDetail>(`/api/visits/${id}`, {
        ...input,
        version: visit.version,
      });
      // A date-only update must not discard unsaved checklist edits.
      if (input.action === "reschedule") {
        setDetail(result);
        setDate(result.visit.date);
      } else load(result);
      setMessage(
        input.action === "reschedule"
          ? `حُفظ الموعد: ${result.visit.date}`
          : input.action === "finish"
            ? "حُفظت نتيجة الزيارة وسجل العقد."
            : "حُفظت قائمة الفحص.",
      );
      if (input.action === "finish") setFailure(false);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  /** بعد التأكيد: موقع الجهاز يصبح رابط موقع العقد (يُحفظ فوراً ويظهر في كل زيارات العقد) */
  async function updateLocation() {
    setLocating(true);
    try {
      const { url, accuracy } = await locateMapUrl();
      const res = await fetch(`/api/visits/${id}/location`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mapUrl: url }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "تعذّر حفظ الموقع");
      setDetail((d) => (d ? { ...d, mapUrl: json.mapUrl } : d));
      toast.success("تم تحديث الموقع", { description: `الدقة ≈ ${accuracy} م. يظهر في كل زيارات هذا العقد.` });
    } catch (e) {
      (e instanceof GeoError && e.denied ? toast.warning : toast.error)((e as Error).message);
    } finally {
      setLocating(false);
    }
  }
  function editChecks(
    index: number,
    fn: (e: ElevatorChecklist) => ElevatorChecklist,
  ) {
    setDirty(true);
    setChecklist((list) => list.map((e, i) => (i === index ? fn(e) : e)));
  }
  function close() {
    if (busy) return;
    if (
      dirty &&
      !window.confirm("لديك تغييرات غير محفوظة. هل تريد إغلاق الزيارة؟")
    )
      return;
    onClose();
  }
  function finish(
    status: "completed_clear" | "completed_notes" | "not_completed",
  ) {
    if (status === "not_completed" && !reason.trim()) {
      setError("سبب عدم إتمام الزيارة مطلوب");
      reasonRef.current?.focus();
      return;
    }
    void save({ action: "finish", status, checklist: withIssueNotesOnly(checklist), notes, reason });
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        dir="rtl"
        className="max-h-[90dvh] overflow-y-auto rounded-3xl px-4 py-5 ring-0 sm:max-w-3xl sm:p-5 md:p-7"
        onInteractOutside={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <DialogTitle className="pt-5 text-xl">
          {detail?.contacts?.hotelName || visit?.siteName || "تفاصيل الزيارة"}
        </DialogTitle>
        <DialogDescription>
          {visit
            ? `${VISIT_LABEL[visit.status]} · صيانة وقائية · ${visit.date}`
            : "جارٍ تحميل الزيارة…"}
        </DialogDescription>
        {error && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        )}
        {message && (
          <p
            role="status"
            className="rounded-xl bg-sky-50 p-3 text-sm text-sky-800"
          >
            {message}
          </p>
        )}
        {visit && (
          <>
            <div className={`grid grid-cols-2 gap-3 rounded-2xl bg-secondary p-4 text-sm ${detail?.contacts ? "sm:grid-cols-3" : "sm:grid-cols-4"}`}>
              <div>
                <span className="block text-xs text-muted-foreground">العقد</span>
                {viewContract ? (
                  <a
                    className="text-sky-700"
                    href={`/documents/${visit.contractId}`}
                  >
                    {visit.serial ?? "عرض العقد"}
                  </a>
                ) : (
                  visit.serial
                )}
              </div>
              {/* العميل يظهر في بطاقة المبنى أدناه (تحت اسم الفندق)؛ يبقى هنا فقط إن لم تُحمَّل البطاقة */}
              {!detail?.contacts && (
                <div>
                  <span className="block text-xs text-muted-foreground">العميل</span>
                  {visit.clientName}
                </div>
              )}
              <div>
                <span className="block text-xs text-muted-foreground">
                  عدد الأدوار
                </span>
                {visit.floors || "غير مسجل"}
              </div>
              <div>
                <span className="block text-xs text-muted-foreground">
                  عدد المصاعد
                </span>
                {visit.elevatorsCount}
              </div>
            </div>
            {detail?.contacts && <VisitContactCard c={detail.contacts} />}
            {/* موقع العقد: فتحه في الخرائط، وتحديثه من موقع الجهاز بعد التأكيد */}
            <div className="-mt-2 flex flex-wrap items-center gap-2">
              {detail?.mapUrl ? (
                <a
                  href={detail.mapUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="press-feedback inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-sky-700 hover:bg-sky-50"
                >
                  <MapPin aria-hidden="true" className="size-4" />
                  فتح في الخرائط
                </a>
              ) : (
                <span className="px-1 text-sm text-muted-foreground">لا يوجد موقع محفوظ لهذا العقد</span>
              )}
              {manage && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <button
                      type="button"
                      disabled={locating}
                      aria-busy={locating}
                      className="press-feedback inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold text-foreground hover:bg-secondary disabled:opacity-60"
                    >
                      {locating ? (
                        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                      ) : (
                        <LocateFixed aria-hidden="true" className="size-4" />
                      )}
                      {locating ? "جارٍ تحديد الموقع…" : "تحديث الموقع"}
                    </button>
                  </AlertDialogTrigger>
                  <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
                    <AlertDialogTitle className="text-lg font-bold">تحديث الموقع الجغرافي</AlertDialogTitle>
                    <AlertDialogDescription className="text-sm leading-relaxed text-muted-foreground">
                      هل أنت متأكد من رغبتك في تحديث إحداثيات هذا الموقع لتتطابق مع موقعك الحالي؟
                    </AlertDialogDescription>
                    <div className="flex flex-col gap-2">
                      <AlertDialogAction asChild>
                        <Button type="button" size="lg" className="min-h-11 w-full rounded-xl text-base font-bold" onClick={() => void updateLocation()}>
                          تأكيد التحديث
                        </Button>
                      </AlertDialogAction>
                      <AlertDialogCancel asChild>
                        <Button type="button" variant="secondary" size="lg" className="min-h-11 w-full rounded-xl text-base font-semibold">
                          إلغاء
                        </Button>
                      </AlertDialogCancel>
                    </div>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-sm">
                موعد الزيارة
                <input
                  aria-label="موعد الزيارة"
                  type="date"
                  className={`${field} mt-1`}
                  value={date}
                  disabled={!editable || busy}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              {editable && (
                <button
                  className={button}
                  disabled={busy || date === visit.date || !date}
                  onClick={() => void save({ action: "reschedule", date })}
                >
                  حفظ الموعد
                </button>
              )}
              <span className="pb-2 text-xs text-muted-foreground">
                الموعد الأصلي: {visit.originalDate} · الجمعة تُرحّل للسبت
              </span>
            </div>
            <div className="space-y-5">
              <h3 className="font-semibold">قائمة فحص الموقع والمصاعد</h3>
              {checklist.map((elevator, ei) => {
                // مصعد البند: بمعرّفه (ترحيل 059)، وللزيارات القديمة بموضعه بين مصاعد العقد
                const unit = elevator.elevatorId ? detail?.elevators.find((x) => x.id === elevator.elevatorId) : detail?.elevators[elevator.number - 1];
                // اسم المصعد = رقمه التسلسلي من سجله؛ وإلا العنوان المحفوظ (عقد بلا مصاعد مسجلة)
                const name = unit?.serial ?? elevator.title;
                const serial = !!unit?.serial;
                return (
                <div key={elevator.number}>
                {/* بديل أُنشئ تلقائياً: طلب اختياري لإكمال بياناته (لوحة الصانع والنوع والأدوار)، لا يمنع إنهاء الزيارة */}
                {manage && unit?.needsDetails && (
                  <ElevatorDetailsPrompt elevator={{ id: unit.id, serial: unit.serial, type: unit.type, floors: unit.floors, plateSerial: unit.plateSerial }}
                    onSaved={() => setDetail((d) => (d ? { ...d, elevators: d.elevators.map((x) => (x.id === unit.id ? { ...x, needsDetails: false } : x)) } : d))} />
                )}
                <fieldset
                  disabled={!editable || busy}
                  className="min-w-0 rounded-2xl bg-slate-50 p-3 sm:p-4"
                >
                  <legend className="sr-only">{name}</legend>
                  <h3 aria-hidden="true" dir={serial ? "ltr" : undefined} className={`mb-4 text-lg font-bold text-foreground ${serial ? "text-end font-mono" : ""}`}>{name}</h3>
                  {/* قائمة مجمّعة: نص البند يميناً ومفتاح الحالة يساراً، وخانة الملاحظة تحت البند مع «ملاحظة» فقط.
                      لا حذف للبنود هنا: بنود الصيانة فحوص سلامة إلزامية */}
                  <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl bg-white shadow-sm">
                  {elevator.checks.map((check, ci) => {
                    const setCheck = (patch: Partial<typeof check>) =>
                      editChecks(ei, (v) => ({
                        ...v,
                        checks: v.checks.map((c) => (c.id === check.id ? { ...c, ...patch } : c)),
                      }));
                    const labelId = `vc-${elevator.number}-${check.id}`;
                    return (
                    <li key={check.id} className="px-3 py-2.5">
                      <div className="flex items-center gap-2.5">
                        {/* نص البند يلتف على الشاشة الضيقة بدل أن يُقص (field-sizing يكبّر الحقل مع النص)؛ سطر واحد منطقياً فلا Enter */}
                        <textarea
                          id={labelId}
                          rows={1}
                          className="min-w-0 flex-1 resize-none rounded-md bg-transparent px-1 py-1 text-[15px] leading-snug font-medium text-slate-700 outline-none [field-sizing:content] focus-visible:ring-2 focus-visible:ring-primary/30"
                          aria-label={`بند ${ci + 1} للمصعد ${name}`}
                          value={check.label}
                          maxLength={200}
                          onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                          onChange={(e) => setCheck({ label: e.target.value })}
                        />
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <CompactSegment
                            options={VISIT_CHECK_OPTIONS}
                            labelledBy={labelId}
                            value={check.state === "na" ? undefined : check.state}
                            onChange={(state) => {
                              setFocusNote(state === "issue" && check.state !== "issue" ? check.id : null);
                              setCheck({ state });
                            }}
                          />
                          {/* حالة «لا ينطبق» من زيارات سابقة لم تعد خياراً: تظهر نصاً حتى تُختار حالة أخرى */}
                          {check.state === "na" && <span className="text-xs text-muted-foreground">لا ينطبق (سابقاً)</span>}
                        </div>
                      </div>
                      {check.state === "issue" && (
                        <textarea
                          rows={2}
                          className={`${field} mt-2 resize-y leading-relaxed`}
                          aria-label={`ملاحظة ${check.label} للمصعد ${name}`}
                          placeholder="اكتب المشكلة"
                          maxLength={500}
                          autoFocus={focusNote === check.id}
                          value={check.note}
                          onChange={(e) => setCheck({ note: e.target.value })}
                        />
                      )}
                    </li>
                    );
                  })}
                  </ul>
                  {editable && (
                    <button
                      type="button"
                      className="mt-2 rounded-lg px-2 py-1 text-sm text-sky-700"
                      disabled={elevator.checks.length >= 60}
                      onClick={() =>
                        editChecks(ei, (v) => ({
                          ...v,
                          checks: [
                            ...v.checks,
                            {
                              id: crypto.randomUUID(),
                              label: "بند فحص جديد",
                              state: "pending",
                              note: "",
                            },
                          ],
                        }))
                      }
                    >
                      + إضافة بند لهذا المصعد
                    </button>
                  )}
                </fieldset>
                </div>
                );
              })}
            </div>
            {editable && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={template}
                    disabled={busy}
                    onChange={(e) => setTemplate(e.target.checked)}
                  />
                  استخدام هذه البنود للزيارات القادمة لهذا الموقع
                </label>
                <button
                  className={button}
                  disabled={busy}
                  onClick={() =>
                    void save({
                      action: "save",
                      checklist: withIssueNotesOnly(checklist),
                      saveTemplate: template,
                      notes,
                    })
                  }
                >
                  حفظ قائمة الفحص
                </button>
              </div>
            )}
            <label className="space-y-2 text-sm">
              <span className="font-medium">ملاحظات الزيارة</span>
              <textarea
                className={field}
                rows={3}
                maxLength={5000}
                value={notes}
                disabled={!editable || busy}
                placeholder="الأعمال أو الملاحظات المطلوب إدراجها في عرض السعر"
                onChange={(e) => {
                  setNotes(e.target.value);
                  setDirty(true);
                }}
              />
            </label>
            {visit.reason && (
              <p className="rounded-xl bg-amber-50 p-3 text-sm">
                سبب عدم الإتمام: {visit.reason}
              </p>
            )}
            {editable && (
              <>
                {!canFinish && (
                  <p className="text-xs text-muted-foreground">
                    يمكن إنهاء الزيارة عند حلول موعدها. يمكنك إعداد قائمة الفحص
                    مسبقاً.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    className={`${button} bg-primary text-primary-foreground hover:bg-primary/90`}
                    disabled={busy || !canFinish}
                    onClick={() => finish("completed_clear")}
                  >
                    مكتملة - لا توجد ملاحظات
                  </button>
                  <button
                    className={`${button} bg-sky-50 text-sky-800 hover:bg-sky-100`}
                    disabled={busy || !canFinish}
                    onClick={() => finish("completed_notes")}
                  >
                    مكتملة - توجد ملاحظات
                  </button>
                  <button
                    className={button}
                    disabled={busy || !canFinish}
                    onClick={() => {
                      setFailure(true);
                      setTimeout(() => reasonRef.current?.focus(), 0);
                    }}
                  >
                    لم تتم الزيارة
                  </button>
                </div>
                {failure && (
                  <form
                    className="space-y-3 rounded-2xl bg-amber-50 p-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      finish("not_completed");
                    }}
                  >
                    <label className="space-y-2 text-sm">
                      <span>
                        سبب عدم إتمام الزيارة{" "}
                        <span className="text-red-700">*</span>
                      </span>
                      <textarea
                        ref={reasonRef}
                        required
                        className={`${field} bg-card`}
                        rows={3}
                        maxLength={1000}
                        value={reason}
                        onChange={(e) => {
                          setReason(e.target.value);
                          setDirty(true);
                        }}
                      />
                    </label>
                    <button className={button} disabled={busy}>
                      حفظ كزيارة غير مكتملة
                    </button>
                  </form>
                )}
              </>
            )}
            {visit.status === "completed_notes" && (
              <div className="rounded-2xl bg-amber-50 p-4 text-sm">
                {visit.quoteId ? (
                  <>
                    <p className="mb-2">
                      حالة عرض السعر: {colorLabels[quoteColor(visit)]}
                    </p>
                    {viewQuote && (
                      <a
                        className="font-semibold text-sky-700"
                        href={`/documents/${visit.quoteId}`}
                      >
                        فتح عرض السعر {visit.quoteSerial ?? "(مسودة)"} ←
                      </a>
                    )}
                  </>
                ) : (
                  <>
                    <p>
                      تحتاج هذه الزيارة عرض سعر. بيانات العقد والموقع جاهزة،
                      والبنود والأسعار تُملأ يدوياً.
                    </p>
                    {createQuote && (
                      <a
                        className="mt-3 inline-block font-semibold text-sky-700"
                        href={`/documents/new?type=quote&visit=${visit.id}`}
                      >
                        فتح مسودة عرض سعر ←
                      </a>
                    )}
                  </>
                )}
              </div>
            )}
            <details className="text-sm">
              <summary className="cursor-pointer py-2 font-medium">
                سجل الزيارة ({detail!.history.length})
              </summary>
              <ol className="space-y-2">
                {detail!.history.map((h) => (
                  <li key={h.id} className="rounded-xl bg-secondary p-3">
                    <p>
                      {HISTORY_LABEL[h.action] ?? h.action} · {h.actor}
                    </p>
                    <time className="text-xs text-muted-foreground">
                      {new Intl.DateTimeFormat("ar-SA", {
                        numberingSystem: "latn",
                        dateStyle: "short",
                        timeStyle: "short",
                        timeZone: "Asia/Riyadh",
                      }).format(new Date(h.at))}
                    </time>
                    {h.beforeDate !== h.afterDate && (
                      <p className="text-xs">
                        {h.beforeDate && `${h.beforeDate} ← `}
                        {h.afterDate}
                      </p>
                    )}
                    {h.reason && <p className="text-xs">{h.reason}</p>}
                  </li>
                ))}
              </ol>
            </details>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

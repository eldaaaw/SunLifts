"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CalendarCheck, ClipboardCheck, HardHat, ShieldCheck, Siren, WifiOff } from "lucide-react";
import { cn } from "cn";
import type { BoardData, BoardKind, BoardRow } from "@/lib/tv-board";

/* شاشة المكتب (48 بوصة، 1920×1080): بلا أي تفاعل. تجلب البيانات كل دقيقة، والساعة بتوقيت الرياض مهما كان توقيت التلفاز،
   وتُعاد الصفحة كاملة كل 6 ساعات كي تلتقط أي تحديث للتطبيق. لوحة المواقع تتمرر وحدها إن طالت. */

const REFRESH_MS = 60_000;
const RELOAD_MS = 6 * 60 * 60_000;

/**
 * الساعة بالحساب لا بـ Intl: الرياض UTC+3 طوال السنة (بلا توقيت صيفي)، فتصح على أي متصفح تلفاز مهما قدم. 04:30 م
 * التاريخان يأتيان منسّقين من الخادم (data.today) لأن أم القرى في Intl لا تدعمه كل المتصفحات القديمة
 */
function riyadhTime(d: Date): string {
  const t = new Date(d.getTime() + 3 * 3600_000), h = t.getUTCHours(), m = t.getUTCMinutes();
  return `${String(h % 12 || 12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${h < 12 ? "ص" : "م"}`;
}
const dayNum = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;

const KIND: Record<BoardKind, { label: string; pill: string }> = {
  ticket: { label: "بلاغ", pill: "bg-red-500/15 text-red-300 ring-red-500/50 shadow-[0_0_14px_rgba(239,68,68,0.45)]" },
  support: { label: "مساندة", pill: "bg-amber-500/15 text-amber-300 ring-amber-500/50 shadow-[0_0_14px_rgba(245,158,11,0.4)]" },
  visit: { label: "زيارة", pill: "bg-sky-500/15 text-sky-300 ring-sky-500/50 shadow-[0_0_14px_rgba(14,165,233,0.4)]" },
  inspection: { label: "معاينة", pill: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/50 shadow-[0_0_14px_rgba(16,185,129,0.4)]" },
  // التركيب بلون الهوية: خلفية خضراء داكنة صريحة ونص رملي فاتح يُقرأ على الشاشة الداكنة
  install: { label: "تركيب", pill: "bg-[#344e41] text-[#dad7cd] ring-[#588157]/60 shadow-[0_0_14px_rgba(52,78,65,0.6)]" },
};
const TONE: Record<BoardRow["tone"], string> = {
  danger: "text-red-400", warning: "text-amber-300", info: "text-sky-300", success: "text-emerald-300", muted: "text-white/50",
};
const DOT: Record<BoardRow["tone"], string> = {
  danger: "bg-red-400", warning: "bg-amber-300", info: "bg-sky-300", success: "bg-emerald-300", muted: "bg-white/40",
};

/** refreshAt: وقت آخر «تحديث الشاشة الآن» عند تحميل الصفحة؛ أمر أحدث منه (فوري أو في الاستعلام الدوري) يعيد التحميل */
/** brand: اسم المنشأة وشعارها من «بيانات المنشأة» (بلا شعار يُعرض الاسم وحده) */
export function TvBoard({ initial, k, refreshAt, brand }: { initial: BoardData; k: string; refreshAt: number; brand: { name: string; logoUrl: string | null } }) {
  const [data, setData] = useState(initial);
  const [offline, setOffline] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const [now, setNow] = useState<Date | null>(null);   // بعد التحميل فقط: ساعة الخادم قد تختلف عن المتصفح فيختل الترطيب

  useEffect(() => {
    const first = setTimeout(() => setNow(new Date()), 0);
    const tick = setInterval(() => setNow(new Date()), 10_000);
    // إعادة التحميل الدورية (لالتقاط تحديثات التطبيق) لا تتم إلا والخادم يجيب: لو صادفت إعادة تشغيله أثناء تحديث
    // لعلق التلفاز على صفحة خطأ المتصفح بلا عودة. فيُسأل الخادم أولاً، وإلا تُعاد المحاولة بعد دقيقة
    let reload: ReturnType<typeof setTimeout>;
    const tryReload = async () => {
      try {
        const res = await fetch(`/api/tv/board?k=${encodeURIComponent(k)}`, { cache: "no-store" });
        if (res.ok) { location.reload(); return; }
        if (res.status === 403) { setRevoked(true); return; }
      } catch { /* الخادم لا يجيب الآن */ }
      reload = setTimeout(tryReload, 60_000);
    };
    reload = setTimeout(tryReload, RELOAD_MS);
    // «تحديث الشاشة الآن» من صفحة الإدارة: إعادة تحميل فورية بالطريقة الآمنة نفسها (بعد التأكد أن الخادم يجيب)
    const forceRefresh = () => { clearTimeout(reload); void tryReload(); };
    const events = new EventSource(`/api/tv/events?k=${encodeURIComponent(k)}`);
    events.addEventListener("force-refresh", forceRefresh);
    const poll = setInterval(async () => {
      try {
        const res = await fetch(`/api/tv/board?k=${encodeURIComponent(k)}`, { cache: "no-store" });
        if (res.status === 403) { setRevoked(true); return; }
        if (!res.ok) throw new Error(String(res.status));
        const next = await res.json() as BoardData & { refreshAt?: number };
        // احتياط: أمر تحديث فات الشاشة (كانت تعيد الاتصال لحظة إرساله)
        if ((next.refreshAt ?? 0) > refreshAt) { location.reload(); return; }
        setData(next); setOffline(false);
      } catch { setOffline(true); }      // انقطاع مؤقت: تبقى آخر بيانات ظاهرة مع تنبيه صغير
    }, REFRESH_MS);
    return () => { clearTimeout(first); clearInterval(tick); clearInterval(poll); clearTimeout(reload); events.close(); };
  }, [k, refreshAt]);

  if (revoked) return (
    <main className="flex h-full flex-col items-center justify-center gap-4 text-center">
      <h1 className="text-3xl font-bold">تغيّر رابط الشاشة</h1>
      <p className="text-xl text-white/60">انسخ الرابط الجديد من صفحة الإدارة وافتحه على هذه الشاشة.</p>
    </main>
  );

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 px-6">
        <div className="flex items-center gap-4">
          {/* الشعار بحروف داكنة: يوضع على لوح أبيض كي لا يختفي على الخلفية الداكنة */}
          {brand.logoUrl && <span className="flex h-11 items-center rounded-xl bg-white px-3"><img src={brand.logoUrl} alt="" className="h-8 w-auto" /></span>}
          <h1 className="text-2xl font-bold tracking-tight">{brand.name}</h1>
        </div>
        <div className="flex items-center gap-4">
          {offline && <span className="flex items-center gap-2 rounded-full bg-amber-500/15 px-3 py-1 text-base text-amber-300"><WifiOff aria-hidden="true" className="size-4" />غير متصل · آخر تحديث {riyadhTime(new Date(data.at))}</span>}
          {/* التاريخان من الخادم (يظهران من أول رسم بلا اختلاف ترطيب)، ثم الوقت كتلة مستقلة (فيه «م» المساء) بعد التحميل فقط:
              ساعة المتصفح وحدها تعرف الدقيقة الحالية، والخادم يرسم مكانها فراغاً بعرضها */}
          <div className="flex min-w-0 items-center gap-4 tabular-nums" aria-live="off">
            <p className="truncate text-lg text-white/70">{data.today.gregorian} - {data.today.hijri}</p>
            <span aria-hidden="true" className="h-7 w-px shrink-0 bg-white/15" />
            <p className="w-[6.5rem] shrink-0 text-2xl font-semibold text-white/90">{now && <bdi>{riyadhTime(now)}</bdi>}</p>
          </div>
        </div>
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-12 gap-5 p-6">
        {/* خمس بطاقات متساوية الارتفاع تملأ العمود (لا تنضغط إحداها لطول محتوى أخرى): المساندة أولاً */}
        <section aria-label="ملخص اليوم" className="col-span-4 grid min-h-0 grid-rows-[repeat(5,minmax(0,1fr))] gap-3">
          <SupportCard {...data.supports} today={data.today.iso} />
          <TicketsCard open={data.tickets.open} critical={data.tickets.critical} />
          <VisitsCard {...data.visits} />
          <InspectionsCard {...data.inspections} />
          <InstallsCard {...(data.installs ?? { active: 0, avg: 0, visitsToday: 0 })} />
        </section>
        <Board rows={data.rows} />
      </main>
    </div>
  );
}

// خمس بطاقات في عمود 1080p (نحو 180px لكل منها): رقم أصغر قليلاً وحشوة أقل
const card = "relative flex min-h-0 items-center justify-between gap-4 overflow-hidden rounded-2xl border px-5 py-3";
const bigNumber = "text-6xl leading-none font-bold tabular-nums";
const cardTitle = "flex items-center gap-2 text-xl font-semibold";
const cardIcon = "size-6";

function TicketsCard({ open, critical }: { open: number; critical: number }) {
  return (
    <div className={cn(card, "border-red-500/30 bg-red-500/10")}>
      {/* نبض الإطار وحده (لا الرقم) حين توجد بلاغات مفتوحة */}
      {open > 0 && <span aria-hidden="true" className="pointer-events-none absolute inset-0 animate-pulse rounded-2xl border-2 border-red-500/70" />}
      <div className="min-w-0">
        <p className={cn(cardTitle, "text-red-200")}><Siren aria-hidden="true" className={cardIcon} />البلاغات</p>
        <p className="mt-2 text-base text-white/60">{critical > 0 ? `منها ${critical} حرجة` : open > 0 ? "مفتوحة الآن" : "لا بلاغات مفتوحة"}</p>
      </div>
      <p className={cn(bigNumber, "text-red-400")}>{open}</p>
    </div>
  );
}

function VisitsCard({ today, done, overdue }: { today: number; done: number; overdue: number }) {
  const r = 66, c = 2 * Math.PI * r, frac = today ? done / today : 0;
  return (
    <div className={cn(card, "border-blue-500/30 bg-blue-500/10")}>
      <div className="min-w-0">
        <p className={cn(cardTitle, "text-blue-200")}><CalendarCheck aria-hidden="true" className={cardIcon} />الزيارات الدورية</p>
        <p className="mt-2 text-base text-white/60">{today ? `${today} زيارة اليوم` : "لا زيارات اليوم"}</p>
        {overdue > 0 && <p className="mt-1 text-base text-red-300">{overdue} متأخرة هذا الشهر</p>}
      </div>
      <div className="flex shrink-0 flex-col items-center">
        <div className="relative size-20">
          <svg viewBox="0 0 160 160" className="size-full -rotate-90" aria-hidden="true">
            <circle cx="80" cy="80" r={r} fill="none" stroke="currentColor" strokeWidth="12" className="text-white/10" />
            <circle cx="80" cy="80" r={r} fill="none" stroke="currentColor" strokeWidth="12" strokeLinecap="round" className="text-blue-400 transition-[stroke-dashoffset] duration-1000"
              strokeDasharray={c} strokeDashoffset={c * (1 - frac)} />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-xl font-bold tabular-nums" dir="ltr">{done}/{today}</span>
        </div>
        <p className="mt-1 text-sm text-white/60">إنجاز اليوم</p>
      </div>
    </div>
  );
}

/** المساندة القادمة: كم يوماً بقي (بأيام التقويم في الرياض، يُحسب على الشاشة فيبقى صحيحاً بين التحديثات) */
function SupportCard({ next, more, today }: { next: { iso: string; center: string; label: string } | null; more: number; today: string }) {
  const days = next ? dayNum(next.iso) - dayNum(today) : null;
  return (
    <div className={cn(card, "border-amber-500/30 bg-amber-500/10")}>
      <div className="min-w-0">
        <p className={cn(cardTitle, "text-amber-200")}><ShieldCheck aria-hidden="true" className={cardIcon} />المساندة القادمة</p>
        {next ? <>
          <p className="mt-2 truncate text-base text-white/70">{next.label}</p>
          <p className="mt-1 truncate text-sm text-white/50">{[next.center, more > 0 && (more === 1 ? "وموعد آخر" : more === 2 ? "وموعدان آخران" : more <= 10 ? `و${more} مواعيد أخرى` : `و${more} موعداً آخر`)].filter(Boolean).join(" · ")}</p>
        </> : <p className="mt-2 text-base text-white/60">لا موعد مجدول</p>}
      </div>
      {next && days !== null && (
        days <= 1
          ? <p className="shrink-0 text-4xl font-bold text-amber-300">{days <= 0 ? "اليوم" : "غداً"}</p>
          : <div className="flex shrink-0 flex-col items-center"><p className={cn(bigNumber, "text-amber-300")}>{days}</p><p className="mt-1 text-sm text-white/60">{days === 2 ? "يومان متبقيان" : days <= 10 ? "أيام متبقية" : "يوماً متبقياً"}</p></div>
      )}
    </div>
  );
}

function InspectionsCard({ today, overdue }: { today: number; overdue: number }) {
  return (
    <div className={cn(card, "border-emerald-500/30 bg-emerald-500/10")}>
      <div className="min-w-0">
        <p className={cn(cardTitle, "text-emerald-200")}><ClipboardCheck aria-hidden="true" className={cardIcon} />المعاينات</p>
        <p className="mt-2 text-base text-white/60">مجدولة اليوم</p>
        {overdue > 0 && <p className="mt-1 text-base text-red-300">{overdue} متأخرة لم تُنفذ</p>}
      </div>
      <p className={cn(bigNumber, "text-emerald-400")}>{today}</p>
    </div>
  );
}

/** التركيبات النشطة: عددها، ومتوسط إنجازها بشريط هادئ، وزيارات التركيب اليوم. الإطار والأيقونة بلون الهوية #344e41 */
function InstallsCard({ active, avg, visitsToday }: { active: number; avg: number; visitsToday: number }) {
  return (
    <div className={cn(card, "border-[#344e41] bg-[#344e41]/15")}>
      <div className="min-w-0 flex-1">
        <p className={cn(cardTitle, "text-[#dad7cd]")}>
          <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-full bg-[#344e41]"><HardHat className="size-5 text-[#dad7cd]" /></span>
          التركيبات النشطة
        </p>
        {active > 0 ? <>
          <div className="mt-2 flex items-center gap-3">
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-[#588157] transition-[width] duration-1000" style={{ width: `${avg}%` }} /></span>
            <span className="text-base text-white/70 tabular-nums">متوسط الإنجاز {avg}%</span>
          </div>
          {visitsToday > 0 && <p className="mt-1 text-base text-amber-300">{visitsToday === 1 ? "زيارة تركيب اليوم" : visitsToday === 2 ? "زيارتا تركيب اليوم" : `${visitsToday} زيارات تركيب اليوم`}</p>}
        </> : <p className="mt-2 text-base text-white/60">لا تركيبات جارية</p>}
      </div>
      <p className={cn(bigNumber, "text-[#dad7cd]")}>{active}</p>
    </div>
  );
}

// الحالة بعرض يتسع لأطولها («في انتظار إرسال عرض سعر») في سطر واحد
const COLS = "grid grid-cols-[6.5rem_minmax(0,1.6fr)_minmax(0,1fr)_13rem] items-center gap-4 px-5";

/** لوحة المواقع (كلوحة رحلات المطار): إن زادت الصفوف عن الارتفاع تتمرر للأعلى بلا توقف وتعود من البداية بلا قفزة */
function Board({ rows }: { rows: BoardRow[] }) {
  const box = useRef<HTMLDivElement>(null), list = useRef<HTMLUListElement>(null);
  const [overflow, setOverflow] = useState(false);
  const empty = rows.length === 0;
  useLayoutEffect(() => {
    // ResizeObserver يستدعي check فور بدء المراقبة، ثم كلما تغيّر ارتفاع اللوحة أو القائمة (صفوف جديدة بعد التحديث)
    const check = () => setOverflow(!!box.current && !!list.current && list.current.scrollHeight > box.current.clientHeight + 1);
    const ro = new ResizeObserver(check);
    if (box.current) ro.observe(box.current);
    if (list.current) ro.observe(list.current);
    return () => ro.disconnect();
  }, [empty]);
  // نحو 3 ثوانٍ لكل صف: يُقرأ الاسم من بعيد قبل أن يغادر
  const seconds = Math.max(20, rows.length * 3);

  return (
    <section aria-label="لوحة المواقع" className="col-span-8 flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/5 bg-[#151515]">
      <style>{`@keyframes tv-scroll { from { transform: translateY(0) } to { transform: translateY(-50%) } }`}</style>
      <div className={cn(COLS, "shrink-0 border-b border-white/10 py-3 text-base font-semibold text-white/50")}>
        <span>النوع</span><span>اسم الموقع / العميل</span><span>الحي / المنطقة</span><span>الحالة</span>
      </div>
      <div ref={box} className="relative min-h-0 flex-1 overflow-hidden">
        {empty ? (
          <p className="flex h-full items-center justify-center text-xl text-white/40">لا أعمال ميدانية مفتوحة الآن</p>
        ) : (
          <div style={overflow ? { animation: `tv-scroll ${seconds}s linear infinite` } : undefined}>
            <ul ref={list}>{rows.map((r) => <Row key={r.id} r={r} />)}</ul>
            {/* نسخة ثانية تتبع الأولى فيبدو التمرير متصلاً؛ مخفية عن قارئ الشاشة */}
            {overflow && <ul aria-hidden="true">{rows.map((r) => <Row key={`${r.id}-2`} r={r} />)}</ul>}
          </div>
        )}
        {/* تلاشٍ خفيف أعلى اللوحة وأسفلها أثناء التمرير */}
        {overflow && <>
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-linear-to-b from-[#151515] to-transparent" />
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-linear-to-t from-[#151515] to-transparent" />
        </>}
      </div>
    </section>
  );
}

function Row({ r }: { r: BoardRow }) {
  return (
    <li className={cn(COLS, "border-b border-white/5 py-3 text-lg", r.urgent && "bg-red-500/[0.06]")}>
      <span><span className={cn("inline-flex rounded-full px-3 py-1 text-sm font-semibold ring-1", KIND[r.kind].pill)}>{KIND[r.kind].label}</span></span>
      <span className="truncate font-semibold">{r.site}</span>
      <span className="truncate text-white/60">{r.area || "—"}</span>
      <span className={cn("flex min-w-0 items-center gap-2 font-medium whitespace-nowrap", TONE[r.tone])}><span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", DOT[r.tone], r.urgent && "animate-pulse")} />{r.status}</span>
    </li>
  );
}

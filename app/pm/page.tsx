import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, CalendarClock, ChevronLeft, UserRound } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PmSchedules } from "@/components/pm-schedules";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { slashDate, todayRiyadh } from "@/lib/dates";
import { listPmVisits, listSchedules, PM_LIST_LIMIT, pmStats, pmTargetOptions, pmTechnicians } from "@/lib/pm";
import { FREQUENCY_LABEL, isPmView, PM_STATUS_LABEL, type PmStats, type PmView, type PmVisitRow } from "@/lib/pm-types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "الصيانة الوقائية" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const TILES: { view: PmView; label: string; key: keyof PmStats; tone: string }[] = [
  { view: "overdue", label: "متأخرة", key: "overdue", tone: "text-red-700" },
  { view: "today", label: "اليوم", key: "today", tone: "text-blue-700" },
  { view: "week", label: "خلال 7 أيام", key: "week", tone: "text-foreground" },
  { view: "in_progress", label: "جارية", key: "inProgress", tone: "text-amber-700" },
  { view: "done", label: "اكتملت هذا الشهر", key: "doneMonth", tone: "text-green-700" },
];
const TITLE: Record<PmView, string> = { open: "الزيارات المفتوحة", overdue: "الزيارات المتأخرة", today: "زيارات اليوم", week: "زيارات الأيام السبعة القادمة", in_progress: "الزيارات الجارية", done: "الزيارات المكتملة" };

function pill(v: PmVisitRow, today: string): [string, string] {
  if (v.status === "completed") return v.failed ? [`مكتملة · ${v.failed} بها خلل`, "bg-amber-100 text-amber-800"] : [PM_STATUS_LABEL.completed, "bg-green-100 text-green-700"];
  if (v.date < today) return [v.status === "in_progress" ? "جارية · متأخرة" : "متأخرة", "bg-red-100 text-red-700"];
  if (v.status === "in_progress") return [PM_STATUS_LABEL.in_progress, "bg-amber-100 text-amber-800"];
  return v.date === today ? ["اليوم", "bg-blue-100 text-blue-700"] : [PM_STATUS_LABEL.scheduled, "bg-secondary text-foreground"];
}

export default async function PmPage({ searchParams }: { searchParams: Promise<SP> }) {
  const me = await pageGuard("visits.view");
  const sp = await searchParams;
  const view: PmView = isPmView(one(sp.view)) ? (one(sp.view) as PmView) : "open";
  const mine = one(sp.mine) === "1", canManage = can(me, "visits.manage"), today = todayRiyadh(), userId = mine ? me.id : undefined;
  const [stats, visits, schedules, targets, technicians] = await Promise.all([
    pmStats(today, userId), listPmVisits(view, { today, userId }), listSchedules(today),
    canManage ? pmTargetOptions() : { contract: [], building: [], elevator: [] }, canManage ? pmTechnicians() : [],
  ]);
  const link = (v: PmView, m = mine) => { const u = new URLSearchParams(); if (v !== "open") u.set("view", v); if (m) u.set("mine", "1"); const s = u.toString(); return `/pm${s ? `?${s}` : ""}`; };
  const seg = (on: boolean) => `flex min-h-9 items-center whitespace-nowrap rounded-lg px-3.5 text-sm transition-colors ${on ? "bg-white font-semibold shadow-sm" : "font-medium text-muted-foreground hover:text-foreground"}`;
  return (
    <AppShell active="pm">
      <div className="space-y-6">
        <header>
          <h1 className="type-large-title">الصيانة الوقائية</h1>
          <p className="mt-1 hidden text-sm text-muted-foreground md:block">جداول دورية للعقود والمباني والمصاعد، وتنفيذ زياراتها في الموقع.</p>
        </header>

        <nav aria-label="ملخص الزيارات" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {TILES.map((t) => (
            <Link key={t.view} href={link(view === t.view ? "open" : t.view)} aria-current={view === t.view ? "page" : undefined}
              className={`press-feedback rounded-2xl bg-white p-4 last:max-sm:col-span-2 shadow-sm ring-1 ${view === t.view ? "ring-2 ring-primary" : "ring-black/5 hover:bg-secondary/40"}`}>
              <span className={`block text-2xl font-bold tabular-nums ${stats[t.key] ? t.tone : "text-muted-foreground/60"}`}>{stats[t.key]}</span>
              <span className="text-sm text-muted-foreground">{t.label}</span>
            </Link>
          ))}
        </nav>

        <section aria-labelledby="pm-visits" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="pm-visits" className="text-lg font-bold">{TITLE[view]}</h2>
            <div className="flex items-center gap-3">
              {view !== "open" && <Link href={link("open")} className="text-sm font-medium text-primary hover:underline">كل المفتوحة</Link>}
              <nav aria-label="زيارات من" className="inline-flex gap-0.5 rounded-xl bg-secondary/50 p-1">
                <Link href={link(view, false)} aria-current={!mine ? "page" : undefined} className={seg(!mine)}>الكل</Link>
                <Link href={link(view, true)} aria-current={mine ? "page" : undefined} className={seg(mine)}>زياراتي</Link>
              </nav>
            </div>
          </div>
          {visits.length === 0 ? (
            <div className="flex flex-col items-center rounded-3xl bg-white px-4 py-10 text-center shadow-sm ring-1 ring-black/5">
              <CalendarCheck aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
              <p className="mt-3 font-semibold">لا توجد زيارات هنا</p>
            </div>
          ) : (
            <ul className="divide-y divide-border/40 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
              {visits.map((v) => {
                const [text, tone] = pill(v, today);
                return (
                  <li key={v.id} className="relative flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted/50 has-[a:focus-visible]:bg-muted/50 md:px-5">
                    <div className="min-w-0 flex-1">
                      <Link href={`/pm/visits/${v.id}`} className="block truncate font-semibold outline-none after:absolute after:inset-0 after:content-['']">{v.siteName || v.clientName || v.title}</Link>
                      <p className="truncate text-sm text-muted-foreground">{[v.clientName, v.internalName, `${v.title} (${FREQUENCY_LABEL[v.frequency]})`].filter(Boolean).join(" · ")}</p>
                      <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground [&_span]:inline-flex [&_span]:items-center [&_span]:gap-1">
                        <span><CalendarClock aria-hidden="true" className="size-3.5" />{slashDate(v.date)}</span>
                        <span><UserRound aria-hidden="true" className="size-3.5" />{v.assignedName || "بلا فني"}</span>
                      </p>
                    </div>
                    <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>{text}</span>
                    <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/60" />
                  </li>
                );
              })}
            </ul>
          )}
          {visits.length >= PM_LIST_LIMIT && <p className="text-sm text-muted-foreground">تظهر أول {PM_LIST_LIMIT} زيارة فقط.</p>}
        </section>

        <PmSchedules schedules={schedules} targets={targets} technicians={technicians} today={today} canManage={canManage} />
      </div>
    </AppShell>
  );
}

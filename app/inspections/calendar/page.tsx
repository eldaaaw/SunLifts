import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { btn, ui } from "@/components/archive-ui";
import { pageGuard } from "@/lib/auth";
import { INSPECTION_LABEL, INSPECTION_STYLE, listWeek, type WeekItem } from "@/lib/inspections";
import { slashDate, todayRiyadh } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "معاينات الأسبوع" };

const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const addDays = (s: string, n: number) => new Date(Date.parse(s + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
/** بداية الأسبوع (الأحد) لتاريخ معيّن */
const weekStart = (s: string) => addDays(s, -new Date(s + "T00:00:00Z").getUTCDay());

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ week?: string; inspector?: string }> }) {
  await pageGuard("inspections.view");
  const sp = await searchParams;
  const today = todayRiyadh();
  const start = weekStart(/^\d{4}-\d{2}-\d{2}$/.test(sp.week ?? "") && !Number.isNaN(Date.parse(sp.week!)) ? sp.week! : today);
  const all = await listWeek(start);
  const inspectors = [...new Set(all.map((x) => x.inspector.trim()).filter(Boolean))].sort();
  const insp = sp.inspector ?? "";
  const items = insp ? all.filter((x) => x.inspector.trim() === insp) : all;
  const q = (w: string) => `/inspections/calendar?week=${w}${insp ? `&inspector=${encodeURIComponent(insp)}` : ""}`;
  const conflicts = items.filter((x) => x.conflict).length;
  const byDay = (d: string) => items.filter((x) => x.day === d);
  return (
    <AppShell active="inspections">
      <div className="space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Link href="/inspections" className={`${btn.link} inline-flex items-center gap-1`}><ChevronLeft aria-hidden="true" className="size-4 stroke-2 rtl:rotate-180" />المعاينات</Link>
            <h1 className="mt-1 text-2xl font-bold">معاينات الأسبوع</h1>
            <p className="mt-1 text-sm text-[var(--brand-muted)]">من <span dir="ltr">{slashDate(start)}</span> إلى <span dir="ltr">{slashDate(addDays(start, 6))}</span> · {items.length} معاينة{conflicts ? ` · ${conflicts} متعارضة` : ""}</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <a className={btn.secondary} href={q(addDays(start, -7))}>الأسبوع السابق</a>
            <a className={btn.secondary} href={q(weekStart(today))}>هذا الأسبوع</a>
            <a className={btn.secondary} href={q(addDays(start, 7))}>الأسبوع التالي</a>
          </div>
        </header>

        <form method="get" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="week" value={start} />
          <div>
            <label htmlFor="inspector" className={ui.label}>المعاين</label>
            <select id="inspector" name="inspector" defaultValue={insp} className={`${ui.field} w-52`}>
              <option value="">الكل</option>
              {inspectors.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <button className={btn.secondary}>عرض</button>
        </form>
        {conflicts > 0 && <p role="alert" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-600/30">توجد معاينات للمعاين نفسه خلال ساعة من بعضها (معلَّمة بـ «تعارض»).</p>}

        <div className="grid gap-3 md:grid-cols-7">
          {DAYS.map((name, i) => {
            const day = addDays(start, i), list = byDay(day);
            return (
              <section key={day} aria-label={`${name} ${day}`} className={`${ui.card} min-h-24 p-2 ${day === today ? "ring-2 ring-[var(--brand)]" : ""}`}>
                <h2 className="mb-2 text-sm font-bold">{name} <span className="tabular-nums text-xs font-normal text-[var(--brand-muted)]" dir="ltr">{day.slice(5).replace("-", "/")}</span></h2>
                {list.length === 0 ? <p className="text-xs text-[var(--brand-muted)]">—</p> : (
                  <ul className="space-y-2">
                    {list.map((x: WeekItem) => (
                      <li key={x.id} className={`rounded-md border p-2 text-xs ${x.conflict ? "border-amber-500 bg-amber-50" : "border-[var(--brand-border)] bg-card"}`}>
                        <a href={`/inspections/${x.id}`} className={`${btn.link} block tabular-nums`} dir="ltr">{x.hm} · {x.serial}</a>
                        <p className="font-semibold">{x.client}</p>
                        {x.location && <p className="text-[var(--brand-muted)]">{x.location}</p>}
                        {x.inspector && <p>المعاين: {x.inspector}</p>}
                        <span className={`mt-1 inline-flex items-center rounded px-1.5 py-0.5 font-semibold ring-1 ring-inset ${INSPECTION_STYLE[x.status]}`}>{INSPECTION_LABEL[x.status]}</span>
                        {x.conflict && <span className="ms-1 font-bold text-amber-800">تعارض</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}

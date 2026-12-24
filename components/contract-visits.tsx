import { ChevronLeft } from "lucide-react";
import { contractVisits } from "@/lib/visits";
import { VISIT_LABEL, HISTORY_LABEL, type VisitStatus } from "@/lib/visit-types";
import { pool } from "@/lib/db";
import { slashDate, todayRiyadh } from "@/lib/dates";
import { gregorianLabel, hijriLabel, supportDayPhrase } from "@/lib/support-shift";

const DOT: Record<VisitStatus, string> = { scheduled: "bg-blue-500", completed_clear: "bg-green-500", completed_notes: "bg-amber-500", not_completed: "bg-red-500" };

/** «اليوم» / «غداً» / «بعد 5 أيام» بأيام التقويم في الرياض */
function inDays(date: string, today: string) {
  const n = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  return n <= 0 ? "اليوم" : n === 1 ? "غداً" : n === 2 ? "بعد يومين" : `بعد ${supportDayPhrase(n)}`;
}

/**
 * زيارات العقد: الزيارة القادمة مثبّتة أولاً ببطاقة مميّزة، ثم بقية القادمة (الأقرب أولاً) ثم المنفّذة (الأحدث أولاً)، وسجل التعديلات مطوياً.
 * «القادمة» هي موعد العقد المحفوظ (next_visit_date): أول زيارة مجدولة من اليوم فصاعداً لعقد فعّال، فلا تُثبَّت زيارة متأخرة ولا زيارة لعقد ملغي.
 */
export async function ContractVisits({ rootId }: { rootId: string }) {
  const { visits, next } = await contractVisits(rootId);
  const scheduled = visits.filter((v) => v.status === "scheduled").sort((a, b) => a.date.localeCompare(b.date));
  const pinned = next ? scheduled.find((v) => v.date === next) : undefined;
  const upcoming = scheduled.filter((v) => v !== pinned);
  const done = visits.filter((v) => v.status !== "scheduled");
  const history = (
    await pool.query<{ id: string; action: string; actor_name: string; at: Date; visit_id: string; date: string; old_date: string | null; reason: string }>(
      `select h.id::text,h.action,h.actor_name,h.at,h.visit_id,
    h.after_data->>'scheduled_date' as date,h.before_data->>'scheduled_date' as old_date,h.after_data->>'incomplete_reason' as reason
    from visit_history h join monthly_visits v on v.id=h.visit_id where v.contract_root_id=$1 order by h.id desc limit 100`,
      [rootId],
    )
  ).rows;

  const group = (title: string, list: typeof visits) => list.length > 0 && (
    <section aria-label={title} className="space-y-2">
      <h3 className="px-1 text-xs font-medium text-muted-foreground">{title} ({list.length})</h3>
      <ul className="divide-y divide-black/5 rounded-2xl bg-secondary/40">
        {list.map((v) => (
          <li key={v.id}>
            <a href={`/visits?visit=${v.id}`} className="flex min-h-12 items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-black/[0.03]">
              <bdi dir="ltr" className="font-medium tabular-nums">{slashDate(v.date)}</bdi>
              <span className="ms-auto inline-flex items-center gap-1.5 text-muted-foreground"><span aria-hidden="true" className={`size-2 rounded-full ${DOT[v.status]}`} />{VISIT_LABEL[v.status]}</span>
              <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/60" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <div className="space-y-5">
      {pinned ? (
        <a href={`/visits?visit=${pinned.id}`} aria-label={`الزيارة القادمة: ${gregorianLabel(pinned.date)}`}
          className="relative block rounded-2xl border-2 border-primary bg-white p-4 pt-11 ring-1 ring-primary/20 transition-colors hover:bg-primary/[0.03] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
          <span className="absolute top-3 right-3 rounded-full bg-primary px-2 py-1 text-xs font-medium text-white">الزيارة القادمة</span>
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-lg font-bold leading-snug">{gregorianLabel(pinned.date)}</p>
              <p className="text-sm text-muted-foreground">{hijriLabel(pinned.date)} · <bdi dir="ltr" className="tabular-nums">{slashDate(pinned.date)}</bdi></p>
              <p className="mt-2 text-sm font-semibold text-primary">{inDays(pinned.date, todayRiyadh())}</p>
            </div>
            <ChevronLeft aria-hidden="true" className="size-5 shrink-0 text-muted-foreground/60" />
          </div>
        </a>
      ) : (
        <p className="text-sm text-muted-foreground">الزيارة القادمة: <span className="font-semibold text-foreground">لا توجد</span></p>
      )}
      {visits.length === 0 ? (
        <p className="rounded-2xl bg-secondary/40 px-4 py-6 text-center text-sm text-muted-foreground">تُجدول الزيارات تلقائياً للعقد المعتمد والفعّال خلال فترة سريانه.</p>
      ) : (
        <>
          {group("القادمة", upcoming)}
          {group("المنفّذة", done)}
        </>
      )}
      {history.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer text-sm font-medium text-primary">سجل الزيارات والتعديلات (آخر {history.length} عملية)</summary>
          <ol className="mt-3 max-h-72 divide-y divide-black/5 overflow-auto rounded-2xl bg-secondary/40 text-sm">
            {history.map((h) => (
              <li key={h.id} className="px-4 py-3">
                <p>
                  <a className="font-medium text-primary hover:underline" href={`/visits?visit=${h.visit_id}`}>{HISTORY_LABEL[h.action] ?? h.action}</a>
                  <span className="text-muted-foreground"> · {h.actor_name} · <time>{new Intl.DateTimeFormat("ar-SA", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Riyadh" }).format(h.at)}</time></span>
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  موعد الزيارة: <bdi dir="ltr">{h.date}</bdi>
                  {h.old_date && h.old_date !== h.date && <> — الموعد السابق: <bdi dir="ltr">{h.old_date}</bdi></>}
                  {h.reason && <> · السبب: {h.reason}</>}
                </p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

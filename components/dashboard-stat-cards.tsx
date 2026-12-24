"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarCheck2, ChartNoAxesCombined, ChevronLeft, CircleCheck, Clock, ClockAlert, TrendingUp, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CARD_HOVER } from "@/components/dashboard-detail-card";
import { INSPECTION_LABEL, type InspectionStatus } from "@/lib/inspection-types";
import { VISIT_LABEL, type VisitFilter, type VisitStatus } from "@/lib/visit-types";

type Row = { id: string; title: string; detail: string; when: string; href?: string };

const rowLink = "group flex cursor-pointer items-center justify-between gap-3 rounded-md p-2 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:hover:bg-slate-800";
const rowChevron = "h-4 w-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100";

/** بطاقة الإحصاء المدمجة (الزيارات والمعاينات والبلاغات): عمودان على الجوال */
export const STAT_CARD = `${CARD_HOVER} flex h-28 min-w-0 flex-col justify-between rounded-2xl bg-muted/40 p-4 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`;

const WELLS = {
  sky: "bg-[#F0F9FF] text-[#0284C7]",
  green: "bg-[#DCFCE7] text-[#15803D]",
  amber: "bg-[#FEF3C7] text-[#B45309]",
  red: "bg-[#FEE2E2] text-[#B91C1C]",
};

export function VisitStatCards({ stats }: { stats: Record<VisitFilter, number> }) {
  const cards: { key: VisitFilter; label: string; Icon: LucideIcon; tone: keyof typeof WELLS }[] = [
    { key: "today", label: "زيارات اليوم", Icon: CalendarCheck2, tone: "sky" },
    { key: "completed", label: "المكتملة اليوم", Icon: CircleCheck, tone: "green" },
    { key: "remaining", label: "المتبقية هذا الشهر", Icon: Clock, tone: "amber" },
    { key: "overdue", label: "لم تكتمل هذا الشهر", Icon: ClockAlert, tone: "red" },
  ];
  return (
    <>
      {cards.map((card) => (
        <StatCard
          key={card.key}
          label={card.label}
          value={stats[card.key]}
          alert={card.key === "overdue" && stats.overdue > 0}
          Icon={card.Icon}
          tone={card.tone}
          source={{ kind: "visits", key: card.key }}
        />
      ))}
    </>
  );
}

export function InspectionStatCards({ stats }: { stats: { month: number; converted: number; today: number; overdue: number } }) {
  const cards: { key: "month" | "converted" | "today" | "overdue"; label: string; Icon: LucideIcon; tone: keyof typeof WELLS }[] = [
    { key: "month", label: "معاينات هذا الشهر", Icon: ChartNoAxesCombined, tone: "sky" },
    { key: "converted", label: "تحوّلت إلى عقود", Icon: TrendingUp, tone: "green" },
    { key: "today", label: "مجدولة اليوم", Icon: CalendarCheck2, tone: "amber" },
    { key: "overdue", label: "متأخرة", Icon: ClockAlert, tone: "red" },
  ];
  return (
    <>
      {cards.map((card) => (
        <StatCard
          key={card.key}
          label={card.label}
          value={stats[card.key]}
          alert={card.key === "overdue" && stats.overdue > 0}
          Icon={card.Icon}
          tone={card.tone}
          note={card.key === "converted" && stats.month > 0 ? `(${Math.round((stats.converted / stats.month) * 100)}%)` : undefined}
          source={{ kind: "inspections", key: card.key }}
        />
      ))}
    </>
  );
}

type VisitRow = { id: string; clientName: string; siteName: string; status: VisitStatus; serial: string | null; elevatorsCount: number; date: string };
type InspectionRow = { id: string; serial: string; status: InspectionStatus; clientName: string; projectLocation: string; scheduledAt: string; inspector: string };

function StatCard({ label, value, alert, Icon, tone, note, source }: {
  label: string; value: number; alert: boolean; Icon: LucideIcon; tone: keyof typeof WELLS; note?: string;
  source: { kind: "visits"; key: VisitFilter } | { kind: "inspections"; key: "month" | "converted" | "today" | "overdue" };
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const url = source.kind === "visits" ? `/api/visits?filter=${source.key}` : `/api/inspections?view=${source.key}`;

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch(url, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "تعذّر تحميل القائمة");
        return source.kind === "visits"
          ? ((body.visits ?? []) as VisitRow[]).map((v) => ({
            id: v.id,
            title: v.clientName,
            detail: `${v.siteName} · ${VISIT_LABEL[v.status] ?? v.status}${v.serial ? ` · ${v.serial}` : ""}${v.elevatorsCount > 0 ? ` · ${v.elevatorsCount} مصاعد` : ""}`,
            when: v.date,
          }))
          : ((body.rows ?? []) as InspectionRow[]).map((r) => ({
            id: r.id,
            title: r.clientName || r.serial,
            detail: `${r.projectLocation || "بدون موقع"} · ${INSPECTION_LABEL[r.status] ?? r.status}${r.inspector ? ` · ${r.inspector}` : ""} · ${r.serial}`,
            when: (r.scheduledAt || "").slice(0, 16).replace("T", " "),
            href: `/inspections/${r.id}`,
          }));
      })
      .then((list) => { if (active) setRows(list); })
      .catch((e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [open, url, source.kind]);

  return (
    <>
      {/* بطاقة مدمجة بارتفاع ثابت: الأيقونة الصغيرة والعنوان في الأعلى، والرقم الكبير في الأسفل من بداية السطر */}
      <button type="button" onClick={() => { setRows(null); setError(""); setOpen(true); }} className={`${STAT_CARD} hover:bg-sky-50`}>
        <span className="flex min-w-0 items-center gap-2">
          <span className={`flex size-7 shrink-0 items-center justify-center rounded-full ${WELLS[tone]}`}><Icon aria-hidden="true" className="size-4" strokeWidth={1.75} /></span>
          <span className="line-clamp-2 text-sm leading-tight font-medium text-muted-foreground">{label}</span>
        </span>
        <span className={`text-3xl leading-none font-bold tracking-tight tabular-nums ${alert ? "text-[#B91C1C]" : ""}`}>
          {value}
          {note && <span className="ms-2 text-sm font-semibold text-muted-foreground">{note}</span>}
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent dir="rtl" className="max-h-[85dvh] overflow-y-auto rounded-3xl sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>{source.kind === "inspections" ? `${value} سجل. اضغط المعاينة لفتح التنفيذ.` : `${value} سجل. التفاصيل في هذه النافذة.`}</DialogDescription>
          </DialogHeader>
          {error ? <p role="alert" className="text-sm text-[#B91C1C]">{error}</p>
            : rows === null ? <p role="status" className="text-sm text-muted-foreground">جارٍ التحميل…</p>
            : rows.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">لا توجد سجلات في هذه القائمة.</p>
            : (
              <ul className="space-y-2">
                {rows.map((row) => {
                  const body = (
                    <>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{row.title}</span>
                        <span className="mt-1 block truncate text-sm text-muted-foreground">{row.detail}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {row.when && <time dir="ltr" className="text-sm tabular-nums">{row.when}</time>}
                        {row.href && <ChevronLeft aria-hidden="true" className={rowChevron} />}
                      </span>
                    </>
                  );
                  return row.href ? (
                    <li key={row.id}>
                      <Link href={row.href} className={rowLink}>{body}</Link>
                    </li>
                  ) : (
                    <li key={row.id} className="flex items-center justify-between gap-3 rounded-2xl bg-[#F1F5F9] p-4">{body}</li>
                  );
                })}
              </ul>
            )}
        </DialogContent>
      </Dialog>
    </>
  );
}

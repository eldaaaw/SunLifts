"use client";
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, MapPin, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { pmFetch } from "./pm-client";
import { EscalationBadge, SlaBadge } from "./ticket-ops";
import { minuteNow, PriorityLabel, subscribeClock } from "./tickets-board";
import { Button } from "./ui/button";
import { pendingMilestone, slaOf, type Milestone } from "@/lib/dispatch-types";
import type { Ticket } from "@/lib/tickets";

const LANES: { key: Milestone; title: string; empty: string }[] = [
  { key: "acknowledge", title: "بانتظار الاستلام", empty: "كل البلاغات مستلمة" },
  { key: "arrive", title: "بانتظار الوصول", empty: "لا فني في الطريق" },
  { key: "resolve", title: "قيد الحل", empty: "لا بلاغات قيد الحل" },
];
type Filter = "all" | "overdue" | "escalated" | "unassigned";
const isUnassigned = (t: Ticket) => !t.assignment;

/** لوحة التوزيع: البلاغات المفتوحة بحسب المرحلة المنتظرة، الحرج (شخص محتجز) أولاً دائماً، ثم الأقرب إلى تجاوز مهلته أو الأكثر تجاوزاً */
export function DispatchBoard({ tickets, serverNow }: { tickets: Ticket[]; serverNow: number }) {
  const router = useRouter();
  const now = useSyncExternalStore(subscribeClock, minuteNow, () => serverNow);
  const [saved, setSaved] = useState<Record<string, Ticket>>({});
  const [seen, setSeen] = useState(tickets);
  if (tickets !== seen) { setSeen(tickets); setSaved({}); }
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const list = tickets.map((t) => saved[t.id] ?? t), active = list.filter((t) => pendingMilestone(t));
  const overdue = (t: Ticket) => slaOf(t, now)?.overdue ?? false;
  const test: Record<Filter, (t: Ticket) => boolean> = { all: () => true, overdue, escalated: (t) => t.escalation > 0, unassigned: isUnassigned };
  const tiles: { key: Filter; label: string; tone: string }[] = [
    { key: "all", label: "قيد العمل", tone: "text-foreground" }, { key: "overdue", label: "تجاوزت المهلة", tone: "text-red-700" },
    { key: "escalated", label: "مصعّدة", tone: "text-orange-700" }, { key: "unassigned", label: "بلا تكليف", tone: "text-blue-700" }];
  const waiting = list.filter((t) => t.status === "awaiting_quote").length;

  async function act(t: Ticket, action: "acknowledge" | "arrive") {
    setBusy(t.id);
    try {
      const next = await pmFetch<Ticket>(`/api/tickets/${t.id}/dispatch`, "POST", { action });
      setSaved((s) => ({ ...s, [t.id]: next }));
      toast.success(action === "acknowledge" ? `استُلم البلاغ #${t.number}` : `سُجّل الوصول للبلاغ #${t.number}`);
      router.refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }
  return (
    <div className="space-y-6">
      <div role="group" aria-label="تصفية البلاغات" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {tiles.map((x) => { const n = active.filter(test[x.key]).length, on = filter === x.key; return (
          <button key={x.key} type="button" aria-pressed={on} onClick={() => setFilter(on ? "all" : x.key)} className={`press-feedback rounded-2xl bg-white p-4 text-start shadow-sm ring-1 ${on ? "ring-2 ring-primary" : "ring-black/5 hover:bg-secondary/40"}`}>
            <span className={`block text-2xl font-bold tabular-nums ${n ? x.tone : "text-muted-foreground/60"}`}>{n}</span><span className="text-sm text-muted-foreground">{x.label}</span>
          </button>); })}
      </div>
      {waiting > 0 && <p className="text-sm text-muted-foreground">بانتظار عرض سعر: {waiting}. لا مهلة عليها حتى يرد العميل. <Link href="/tickets" className="font-medium text-primary hover:underline">فتح البلاغات</Link></p>}
      <div className="grid items-start gap-6 lg:grid-cols-3">
        {LANES.map((lane) => {
          const items = active.filter((t) => pendingMilestone(t) === lane.key && test[filter](t)).sort((a, b) => Number(b.priority === "critical") - Number(a.priority === "critical") || slaOf(a, now)!.minutesLeft - slaOf(b, now)!.minutesLeft || a.number - b.number);
          return (
            <section key={lane.key} aria-labelledby={`lane-${lane.key}`} className="space-y-3">
              <h2 id={`lane-${lane.key}`} className="flex items-center gap-2 font-bold">{lane.title}<span className="text-sm font-medium tabular-nums text-muted-foreground">({items.length})</span></h2>
              {!items.length ? <p className="rounded-2xl border border-dashed border-border/60 bg-secondary/20 px-4 py-6 text-center text-sm text-muted-foreground">{filter === "all" ? lane.empty : "لا بلاغات مطابقة"}</p> : (
                <ul className="space-y-3">{items.map((t) => (
                  <li key={t.id} data-dispatch-id={t.id} className={`rounded-2xl bg-white p-4 shadow-sm ring-1 ${overdue(t) ? "ring-red-300" : "ring-black/5"}`}>
                    <Link href={`/tickets?ticket=${t.id}`} className="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
                      <span className="flex items-center justify-between gap-2 text-xs"><bdi dir="ltr" className="tabular-nums text-muted-foreground">#{t.number}</bdi><PriorityLabel priority={t.priority} /></span>
                      <span className="mt-1 block font-bold leading-snug">{t.client}</span>
                      <span className="flex items-start gap-1 text-sm text-muted-foreground"><MapPin aria-hidden="true" className="mt-1 size-3.5 shrink-0" />{t.location}</span>
                      <span className="mt-1 line-clamp-2 text-sm">{t.description}</span>
                    </Link>
                    <p className="mt-2 flex flex-wrap items-center gap-1.5"><SlaBadge ticket={t} now={now} /><EscalationBadge level={t.escalation} /></p>
                    <div className="mt-3 flex items-center justify-between gap-3 border-t border-border/40 pt-3 text-sm">
                      <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground"><UsersRound aria-hidden="true" className="size-4 shrink-0" /><span className="truncate">{t.assignment ? [t.assignment.teamName, t.assignment.freelancerName].filter(Boolean).join(" + ") : "بلا تكليف"}</span></span>
                      {lane.key !== "resolve" && <Button type="button" disabled={busy !== null} className="shrink-0 rounded-full px-4 font-semibold" onClick={() => void act(t, lane.key as "acknowledge" | "arrive")}>{busy === t.id && <Loader2 data-icon="inline-start" className="animate-spin" />}{lane.key === "acknowledge" ? "استلام" : "وصل الفني"}</Button>}
                    </div>
                  </li>))}</ul>)}
            </section>
          );
        })}
      </div>
    </div>
  );
}

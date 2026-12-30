import type { Metadata } from "next";
import { cn } from "cn";
import { BreakdownForm } from "@/components/portal-forms";
import { PortalEmpty, PortalShell, portalCard } from "@/components/portal-shell";
import { slashDate, todayRiyadh } from "@/lib/dates";
import { telNumber } from "@/lib/phone";
import { portalBrand, portalPage } from "@/lib/portal-auth";
import { portalBuildings, portalTickets } from "@/lib/portal-data";
import { PORTAL_TICKET_LABEL } from "@/lib/portal-types";
import { PRIORITY_HINT } from "@/lib/tickets";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "الأعطال" };
const day = (iso: string) => slashDate(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date(iso)));

export default async function PortalBreakdowns({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams, today = slashDate(todayRiyadh());
  const { me, data: [buildings, tickets] } = await portalPage((u) => Promise.all([portalBuildings(u), portalTickets(u)])), brand = await portalBrand();
  const elevators = buildings.flatMap((b) => b.elevators.map((x) => ({ id: x.id, label: `${b.name} — ${x.name}` })));
  return (
    <PortalShell me={me} brand={brand} active="breakdowns" title="الأعطال">
      {elevators.length ? <BreakdownForm key={e ?? ""} elevators={elevators} initial={elevators.find((x) => x.id === e)?.id ?? ""} phone={telNumber(brand.phone)} /> : <PortalEmpty>لا مصاعد متاحة في حسابك للإبلاغ عنها.</PortalEmpty>}
      <h2 className="px-1 text-sm font-medium text-muted-foreground">البلاغات</h2>
      {!tickets.length ? <PortalEmpty>لا بلاغات على مصاعدك.</PortalEmpty> : (
        <ul className={cn(portalCard, "divide-y divide-black/5")}>{tickets.map((t) => (
          <li key={t.id} className="px-5 py-4 text-sm">
            <div className="flex items-start gap-3"><p className="min-w-0 flex-1 font-medium">{t.building} — {t.elevator}</p>
              <span className={cn("shrink-0 rounded-full px-3 py-1 text-xs font-semibold", t.status === "resolved" ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-800")}>{PORTAL_TICKET_LABEL[t.status]}</span></div>
            {t.description && <p className="mt-1 leading-6 whitespace-pre-wrap text-muted-foreground">{t.description}</p>}
            <p className="mt-1 text-xs text-muted-foreground">بلاغ <bdi dir="ltr">#{t.number}</bdi> · {day(t.createdAt) === today ? "اليوم" : <bdi dir="ltr" className="tabular-nums">{day(t.createdAt)}</bdi>} · {PRIORITY_HINT[t.priority]}{t.completedAt && t.status === "resolved" && <> · حُل <bdi dir="ltr" className="tabular-nums">{day(t.completedAt)}</bdi></>}</p>
          </li>))}</ul>)}
    </PortalShell>
  );
}

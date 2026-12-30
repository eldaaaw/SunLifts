import type { Metadata } from "next";
import Link from "next/link";
import { Building2, CalendarDays, Wrench } from "lucide-react";
import { PortalEmpty, PortalShell, portalCard } from "@/components/portal-shell";
import { slashDate, todayRiyadh } from "@/lib/dates";
import { portalBrand, portalPage } from "@/lib/portal-auth";
import { portalBuildings } from "@/lib/portal-data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "المباني" };

export default async function PortalHome() {
  const { me, data } = await portalPage(portalBuildings), brand = await portalBrand(), today = todayRiyadh();
  return (
    <PortalShell me={me} brand={brand} active="home" title="مبانيك">
      {!data.length ? <PortalEmpty>لا مبانٍ متاحة في حسابك. تواصل مع شركة الصيانة لإتاحة مبانيك.</PortalEmpty> : data.map((b) => (
        <article key={b.id} className={portalCard}>
          <header className="flex items-start gap-3 border-b border-black/5 px-5 py-4">
            <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-600"><Building2 className="size-5" /></span>
            <div className="min-w-0 flex-1"><h2 className="font-semibold">{b.name}</h2>{b.address && <p className="text-sm text-muted-foreground">{b.address}</p>}
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <span className="inline-flex items-center gap-1.5"><CalendarDays aria-hidden="true" className="size-4 text-muted-foreground" />{b.nextVisit ? <>{b.nextVisit < today ? "صيانة مستحقة منذ" : "الصيانة القادمة"} <bdi dir="ltr" className="tabular-nums">{slashDate(b.nextVisit)}</bdi></> : "لا صيانة وقائية مجدولة"}</span>
                {b.openTickets > 0 && <Link href="/portal/breakdowns" className="inline-flex items-center gap-1.5 font-semibold text-amber-800"><Wrench aria-hidden="true" className="size-4" />أعطال مفتوحة: {b.openTickets}</Link>}
              </p></div>
          </header>
          {!b.elevators.length ? <p className="px-5 py-4 text-sm text-muted-foreground">لا مصاعد مسجلة.</p> : (
            <ul className="divide-y divide-black/5">{b.elevators.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-5 py-3"><div className="min-w-0 flex-1"><p className="text-sm font-medium">{e.name}</p>{e.serial && <p className="text-xs text-muted-foreground"><bdi dir="ltr">{e.serial}</bdi></p>}</div>
                <Link href={`/portal/breakdowns?e=${e.id}`} aria-label={`إبلاغ عن عطل في ${e.name}`} className="inline-flex min-h-10 items-center rounded-full bg-secondary px-4 text-sm font-semibold hover:bg-muted">إبلاغ عن عطل</Link></li>))}</ul>)}
        </article>
      ))}
    </PortalShell>
  );
}

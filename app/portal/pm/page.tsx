import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { cn } from "cn";
import { PortalEmpty, PortalShell, portalCard } from "@/components/portal-shell";
import { slashDate } from "@/lib/dates";
import { PM_STATUS_LABEL } from "@/lib/pm-types";
import { portalBrand, portalPage } from "@/lib/portal-auth";
import { portalVisits } from "@/lib/portal-data";
import type { PortalVisitRow } from "@/lib/portal-types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "الصيانة الوقائية" };

function List({ title, empty, rows }: { title: string; empty: string; rows: PortalVisitRow[] }) {
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-sm font-medium text-muted-foreground">{title}</h2>
      {!rows.length ? <PortalEmpty>{empty}</PortalEmpty> : (
        <ul className={cn(portalCard, "divide-y divide-black/5 overflow-hidden")}>{rows.map((v) => (
          <li key={v.id}><Link href={`/portal/pm/${v.id}`} className="flex items-center gap-3 px-5 py-4 hover:bg-muted/40">
            <div className="min-w-0 flex-1"><p className="font-medium">{v.title}</p><p className="text-sm text-muted-foreground">{v.siteName}</p></div>
            <div className="shrink-0 text-end text-sm"><p><bdi dir="ltr" className="tabular-nums">{slashDate(v.date)}</bdi></p>
              <p className={cn("text-xs", v.failed ? "font-semibold text-red-700" : v.status === "completed" ? "text-green-700" : "text-muted-foreground")}>{v.status !== "completed" ? PM_STATUS_LABEL[v.status] : v.failed ? `بنود بها خلل: ${v.failed}` : "سليمة"}</p></div>
            <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          </Link></li>))}</ul>)}
    </section>
  );
}
export default async function PortalPm() {
  const { me, data } = await portalPage(portalVisits), brand = await portalBrand();
  return (
    <PortalShell me={me} brand={brand} active="pm" title="الصيانة الوقائية">
      <List title="القادمة والجارية" empty="لا زيارات قادمة لمبانيك." rows={data.upcoming} />
      <List title="المكتملة" empty="لا زيارات مكتملة لمبانيك." rows={data.done} />
    </PortalShell>
  );
}

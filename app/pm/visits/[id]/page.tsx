import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { PmVisitExecution } from "@/components/pm-visit-execution";
import { metadataUser, pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { todayRiyadh } from "@/lib/dates";
import { getPmVisit, pmTechnicians } from "@/lib/pm";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  if (!(await metadataUser("visits.view"))) return { title: "زيارة صيانة" };
  const v = await getPmVisit((await params).id).catch(() => null);
  return { title: v ? `${v.title} · ${v.siteName || v.clientName}` : "زيارة غير موجودة" };
}

export default async function PmVisitPage({ params }: Props) {
  const me = await pageGuard("visits.view");
  const manage = can(me, "visits.manage");
  const [visit, technicians] = await Promise.all([getPmVisit((await params).id), manage ? pmTechnicians() : []]);
  if (!visit) notFound();
  return (
    <AppShell active="pm">
      <PmVisitExecution key={`${visit.id}:${visit.status}:${visit.version}`} visit={visit} today={todayRiyadh()} technicians={technicians}
        perms={{ manage, quote: can(me, "quotes.create"), viewQuote: can(me, "quotes.view") }} />
    </AppShell>
  );
}

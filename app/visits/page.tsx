import type { Metadata } from "next";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { todayRiyadh } from "@/lib/dates";
import { generateVisits, visitStats } from "@/lib/visits";
import { upcomingSupports } from "@/lib/civil-defense";
import { AppShell } from "@/components/app-shell";
import { VisitsCalendar } from "@/components/visits-calendar";
import "./visits.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "الزيارات الدورية الشهرية" };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ visit?: string; filter?: string }>;
}) {
  const me = await pageGuard("visits.view");
  await generateVisits();
  const sp = await searchParams;
  const filter = sp.filter === "today" || sp.filter === "completed" || sp.filter === "remaining" || sp.filter === "overdue" ? sp.filter : undefined;
  return (
    <AppShell active="visits">
      <VisitsCalendar
        today={todayRiyadh()}
        initialStats={await visitStats()}
        initialVisit={sp.visit}
        initialFilter={filter}
        manage={can(me, "visits.manage")}
        viewContract={can(me, "contracts.view")}
        viewQuote={can(me, "quotes.view")}
        createQuote={can(me, "quotes.create")}
        supports={await upcomingSupports(todayRiyadh())}
      />
    </AppShell>
  );
}

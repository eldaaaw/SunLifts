import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { TeamOvertime } from "@/components/team-overtime";
import { pageGuard } from "@/lib/auth";
import { supervisedEmployees, supervisorOvertime } from "@/lib/payroll";
import { todayRiyadh } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "إضافي الفريق" };

/** المشرف يسجّل إضافي موظفي فرقه بالوقت فقط؛ لا رواتب ولا مبالغ هنا */
export default async function TeamOvertimePage() {
  const me = await pageGuard("payroll.overtime");
  const [members, entries] = await Promise.all([supervisedEmployees(me.id), supervisorOvertime(me.id)]);
  return (
    <AppShell active="team-overtime">
      <TeamOvertime members={members} entries={entries} today={todayRiyadh()} />
    </AppShell>
  );
}

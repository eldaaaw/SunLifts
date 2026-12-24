import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { Payroll } from "@/components/payroll";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { availableSupports, getPayrollSettings, listEmployees, listPendingOvertime, lockedMonths, teamCandidates } from "@/lib/payroll";
import { todayRiyadh } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "الرواتب" };

/** الرواتب: مسير الشهر (?month=YYYY-MM، الحالي افتراضياً) والرصيد المتبقي لكل موظف */
export default async function PayrollPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await pageGuard("payroll.view");
  const sp = await searchParams;
  const today = todayRiyadh();
  const m = typeof sp.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today.slice(0, 7);
  const [employees, settings, candidates, supports, locked, pending] = await Promise.all([
    listEmployees(m), getPayrollSettings(), teamCandidates(), availableSupports(), lockedMonths(), listPendingOvertime(),
  ]);
  return (
    <AppShell active="payroll">
      <Payroll perms={{ create: can(me, "payroll.create"), edit: can(me, "payroll.edit"), delete: can(me, "payroll.delete"), export: can(me, "payroll.export"), approve: can(me, "payroll.approve") }} month={m} today={today} employees={employees} settings={settings} candidates={candidates} supports={supports} locked={locked.includes(m)} pending={pending} />
    </AppShell>
  );
}

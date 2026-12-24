import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { PayrollEmployee } from "@/components/payroll-employee";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { availableSupports, getPayrollSettings, lockedMonths, statement, teamCandidates } from "@/lib/payroll";
import { todayRiyadh } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "كشف حساب موظف" };

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** كشف حساب الموظف (?from&to للفترة) */
export default async function PayrollEmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await pageGuard("payroll.view");
  const { id } = await params;
  const sp = await searchParams;
  const from = isDate(sp.from) ? sp.from : undefined, to = isDate(sp.to) ? sp.to : undefined;
  const [data, all, settings, candidates, supports, locked] = await Promise.all([
    statement(id, from, to), from || to ? statement(id) : Promise.resolve(null), getPayrollSettings(), teamCandidates(), availableSupports(), lockedMonths(),
  ]);
  return (
    <AppShell active="payroll">
      <PayrollEmployee perms={{ create: can(me, "payroll.create"), edit: can(me, "payroll.edit"), delete: can(me, "payroll.delete"), export: can(me, "payroll.export"), approve: can(me, "payroll.approve") }} data={data} balance={(all ?? data).totals.closing} from={from} to={to} today={todayRiyadh()} settings={settings} candidates={candidates} supports={supports} lockedMonths={locked} />
    </AppShell>
  );
}

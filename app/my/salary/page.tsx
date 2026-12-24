import type { Metadata } from "next";
import { Link2Off } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PayrollEmployee } from "@/components/payroll-employee";
import { pageGuard } from "@/lib/auth";
import { employeeIdForUser, getPayrollSettings, lockedMonths, statement } from "@/lib/payroll";
import { todayRiyadh } from "@/lib/dates";
import { selfCustodies } from "@/lib/accounts";
import { MyCustodies } from "@/components/my-custodies";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "راتبي" };

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const NONE = { create: false, edit: false, delete: false, export: false, approve: false };

/** راتبي: كل مستخدم يرى حسابه هو فقط (راتبه ومستحقاته وما استلمه والمتبقي له)، للقراءة */
export default async function MySalaryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await pageGuard("payroll.self");
  const id = await employeeIdForUser(me.id);
  if (!id) {
    return (
      <AppShell active="my-salary">
        <h1 className="type-large-title text-slate-900">راتبي</h1>
        <div className="mt-6 flex flex-col items-center gap-3 rounded-3xl border border-slate-200 bg-white px-6 py-14 text-center shadow-sm">
          <Link2Off aria-hidden="true" className="size-12 text-slate-200" strokeWidth={1.5} />
          <p className="max-w-md text-sm text-slate-600">حسابك غير مربوط بسجل في الرواتب بعد، فلا يظهر راتبك هنا. اطلب من المحاسب ربط سجلك بحسابك.</p>
        </div>
      </AppShell>
    );
  }
  const sp = await searchParams;
  const from = isDate(sp.from) ? sp.from : undefined, to = isDate(sp.to) ? sp.to : undefined;
  const [data, all, settings, locked, custodies] = await Promise.all([
    statement(id, from, to), from || to ? statement(id) : Promise.resolve(null), getPayrollSettings(), lockedMonths(), selfCustodies(me.id, todayRiyadh()),
  ]);
  return (
    <AppShell active="my-salary">
      <PayrollEmployee self perms={NONE} data={data} balance={(all ?? data).totals.closing} from={from} to={to} today={todayRiyadh()} settings={settings} candidates={[]} supports={[]} lockedMonths={locked} />
      {custodies.length > 0 && <div className="mt-6"><MyCustodies list={custodies} /></div>}
    </AppShell>
  );
}

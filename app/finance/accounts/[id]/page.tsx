import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { AccountParty } from "@/components/account-party";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { employeeChoices, partyStatement } from "@/lib/accounts";
import { todayRiyadh } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "كشف حساب" };

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export default async function AccountPartyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await pageGuard("accounts.view");
  const { id } = await params;
  const sp = await searchParams;
  const from = isDate(sp.from) ? sp.from : undefined, to = isDate(sp.to) ? sp.to : undefined;
  const today = todayRiyadh();
  const [st, employees] = await Promise.all([partyStatement(id, today, from, to), employeeChoices()]);
  const perms = { view: true, create: can(me, "accounts.create"), edit: can(me, "accounts.edit"), delete: can(me, "accounts.delete"), export: can(me, "accounts.export") };
  return (
    <AppShell active="accounts">
      <AccountParty perms={perms} st={st} from={from} to={to} today={today} employees={employees}
        canTax={can(me, "purchases.create")} canPayroll={can(me, "payroll.create")} />
    </AppShell>
  );
}

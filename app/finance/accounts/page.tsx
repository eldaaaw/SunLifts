import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { Accounts } from "@/components/accounts";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { employeeChoices, listCollections, listCustodies, listParties } from "@/lib/accounts";
import { todayRiyadh } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "الحسابات والعهد" };

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export default async function AccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await pageGuard("accounts.view");
  const sp = await searchParams;
  const today = todayRiyadh();
  const tab = ["parties", "custodies", "collections"].includes(String(sp.tab)) ? String(sp.tab) : "parties";
  const filter = { from: str(sp.from), to: str(sp.to), method: str(sp.method), collector: str(sp.collector) };
  const [parties, custodies, collections, employees] = await Promise.all([
    listParties(today), listCustodies({}, today), listCollections(filter), employeeChoices(),
  ]);
  const perms = { view: true, create: can(me, "accounts.create"), edit: can(me, "accounts.edit"), delete: can(me, "accounts.delete"), export: can(me, "accounts.export") };
  return (
    <AppShell active="accounts">
      <Accounts perms={perms} tab={tab} parties={parties} custodies={custodies} collections={collections} filter={filter} employees={employees} />
    </AppShell>
  );
}

import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { Inventory } from "@/components/inventory";
import { pageGuard } from "@/lib/auth";
import { listParts } from "@/lib/parts";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "قطع الغيار" };

export default async function InventoryPage() {
  const me = await pageGuard("inventory.view");
  const canCost = can(me, "costs.view");
  return <AppShell active="inventory"><Inventory parts={await listParts(canCost)} canManage={can(me, "inventory.manage")} canCost={canCost} /></AppShell>;
}

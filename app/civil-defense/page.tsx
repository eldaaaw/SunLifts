import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { CivilDefenseBoard } from "@/components/civil-defense-board";
import { pageGuard } from "@/lib/auth";
import { listSupports } from "@/lib/civil-defense";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "مساندة الدفاع المدني" };

export default async function CivilDefensePage() {
  const me = await pageGuard("contracts.view");
  return (
    <AppShell active="civil-defense">
      {/* من قاعدة البيانات في كل طلب (force-dynamic). الحذف للمدير فقط، ويُتحقق منه مرة أخرى في الخادم مع الرقم السري */}
      <CivilDefenseBoard initial={await listSupports()} isManager={me.isAdmin} canEdit={can(me, "contracts.edit")} />
    </AppShell>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { pageGuard } from "@/lib/auth";
import { installationAccess, listInstallations, withoutCosts } from "@/lib/installations";
import { LIBRARY_VIEW } from "@/lib/permissions";
import { AppShell } from "@/components/app-shell";
import { InstallationLibrary } from "@/components/installation-library";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "مكتبة التركيبات" };

export default async function InstallationsPage() {
  const me = await pageGuard(...LIBRARY_VIEW);
  const access = installationAccess(me);
  if (!access.view) redirect("/no-access");
  // بلا رؤية التكلفة: سعر البيع وحده (التكلفة والربح تُحذف هنا في الخادم)
  const items = (await listInstallations()).map((it) => (access.costs ? it : withoutCosts(it)));
  return (
    <AppShell active="installations">
      <InstallationLibrary items={items} canAdd={access.add} showCosts={access.costs} />
    </AppShell>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { pageGuard } from "@/lib/auth";
import { installationAccess, installationSuppliers } from "@/lib/installations";
import { listUnits } from "@/lib/units";
import { LIBRARY_ADD } from "@/lib/permissions";
import { AppShell } from "@/components/app-shell";
import { InstallationBuilder } from "@/components/installation-builder";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "تركيبة جديدة" };

export default async function NewInstallationPage() {
  const me = await pageGuard(...LIBRARY_ADD);
  if (!installationAccess(me).add) redirect("/no-access");
  const [units, suppliers] = await Promise.all([listUnits().then((l) => l.map((u) => u.name)), installationSuppliers()]);
  return (
    <AppShell active="installations">
      <InstallationBuilder units={units} suppliers={suppliers} />
    </AppShell>
  );
}

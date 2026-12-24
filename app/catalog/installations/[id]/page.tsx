import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { metadataUser, pageGuard } from "@/lib/auth";
import { getInstallation, installationAccess, installationSuppliers, withoutCosts } from "@/lib/installations";
import { listUnits } from "@/lib/units";
import { LIBRARY_VIEW } from "@/lib/permissions";
import { AppShell } from "@/components/app-shell";
import { InstallationBuilder } from "@/components/installation-builder";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  if (!(await metadataUser(...LIBRARY_VIEW))) return { title: "التركيبة" };
  return { title: (await getInstallation((await params).id).catch(() => null))?.name ?? "التركيبة" };
}

// صفحة التركيبة: تعديل لمن يدير المكتبة، وعرض فقط لمن يراها (وبلا التكلفة والربح لمن لا يرى التكلفة)
export default async function InstallationPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageGuard(...LIBRARY_VIEW);
  const access = installationAccess(me);
  if (!access.view) redirect("/no-access");
  const it = await getInstallation((await params).id);
  if (!it) notFound();
  // الموردون بيانات شراء: لمن يرى التكلفة فقط
  const [units, suppliers] = await Promise.all([listUnits().then((l) => l.map((u) => u.name)), access.costs ? installationSuppliers() : Promise.resolve([])]);
  return (
    <AppShell active="installations">
      <InstallationBuilder key={it.updatedAt} initial={access.costs ? it : withoutCosts(it)} units={units} suppliers={suppliers} readOnly={!access.manage} canDelete={access.manage} showCosts={access.costs} />
    </AppShell>
  );
}

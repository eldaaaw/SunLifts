import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { InspectionExecution } from "@/components/inspection-execution";
import { metadataUser, pageGuard } from "@/lib/auth";
import { getCheckItems, getInspection } from "@/lib/inspections";
import { listOptions } from "@/lib/options";
import { can } from "@/lib/permissions";
import { companyBrand } from "@/lib/company";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  if (!(await metadataUser("inspections.view"))) return { title: "معاينة" };
  const i = await getInspection((await params).id).catch(() => null);
  return { title: i ? `معاينة ${i.serial}` : "معاينة غير موجودة" };
}

// صفحة المعاينة الوحيدة: شاشة التنفيذ الميداني، وإجراءات المكتب في قائمة «المزيد» داخلها
export default async function InspectionPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageGuard("inspections.view");
  const [inspection, checkItems, options, brand] = await Promise.all([getInspection((await params).id), getCheckItems(), listOptions(), companyBrand()]);
  if (!inspection) notFound();
  const edit = can(me, "inspections.edit");
  return (
    <AppShell active="inspections">
      <InspectionExecution inspection={inspection} checkItems={checkItems} doorTypes={options.door_type} doorSizes={options.door_size}
        perms={{ edit, contract: edit && can(me, "contracts.create"), quote: edit && can(me, "quotes.create"), pdf: can(me, "inspections.export"), agents: can(me, "agents.view") }} companyName={brand.companyName} />
    </AppShell>
  );
}

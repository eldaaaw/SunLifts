import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { ExternalDirectory } from "@/components/external-directory";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listExternalContacts } from "@/lib/external-contacts";
import { listCatalog } from "@/lib/catalog";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "الجهات الخارجية" };

// الموردون والفنيون المتعاونون: جهات اتصال بلا حسابات في التطبيق، منفصلة عن فريق العمل.
// يراها من يرى فريق العمل؛ الإضافة والتعديل والمبالغ (المستحقات وتكلفة الزيارة) لمن يدير المستخدمين
export default async function ExternalPage() {
  const me = await pageGuard("team.view");
  const canAdd = can(me, "users.manage");
  const [externals, catalog] = await Promise.all([listExternalContacts(canAdd), listCatalog()]);
  // بنود المكتبة: للربط في محرر المورد، ولعرض ما يوفّره في ملفه (الاسم والفئة فقط، بلا أسعار)
  const items = catalog.map((c) => ({ id: c.id, description: c.description, category: c.category }));
  return (
    <AppShell active="external">
      <ExternalDirectory externals={externals} canAdd={canAdd} catalog={items} canCosts={can(me, "costs.view")} />
    </AppShell>
  );
}

import type { Metadata } from "next";
import { catalogUsage, listCatalog, listSupplierQuotes } from "@/lib/catalog";
import { listExternalContacts } from "@/lib/external-contacts";
import { listUnits } from "@/lib/units";
import { AppShell } from "@/components/app-shell";
import { CatalogManager } from "@/components/catalog-ui";
import { pageGuard } from "@/lib/auth";
import { can, canAny, LIBRARY_ADD, LIBRARY_VIEW } from "@/lib/permissions";
import { installationAccess } from "@/lib/installations";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "مكتبة البنود" };

export default async function CatalogPage() {
  // الوصول للمكتبة يكفي للتصفّح؛ الإضافة والإدارة ورؤية التكلفة درجات فوقه
  const me = await pageGuard(...LIBRARY_VIEW);
  const canManage = can(me, "catalog.manage"), showCosts = canManage || can(me, "costs.view");
  const [catalog, units, quotes, externals, usage] = await Promise.all([listCatalog(), listUnits(), listSupplierQuotes(), listExternalContacts(false), catalogUsage()]);
  // أسعار الموردين لكل بند (نطاق السعر في القائمة)، والموردون لاختيارهم في نافذة البند. بلا رؤية التكلفة لا تُرسَل إلى المتصفح أصلاً
  const items = catalog.map((i) => (showCosts
    ? { ...i, suppliers: quotes[i.id] ?? [], usedIn: usage[i.id] ?? 0 }
    : { ...i, unitCost: null, suppliers: [], usedIn: usage[i.id] ?? 0 }));
  const suppliers = showCosts ? externals.filter((e) => e.kind === "supplier").map((e) => ({ id: e.id, name: e.company ? `${e.name} · ${e.company}` : e.name })) : [];
  return (
    <AppShell active="catalog">
      <CatalogManager items={items} units={units} suppliers={suppliers} canAdd={canAny(me, LIBRARY_ADD)} canManage={canManage} showCosts={showCosts} installations={installationAccess(me).view} />
    </AppShell>
  );
}

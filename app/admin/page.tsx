import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ScrollText } from "lucide-react";
import { pageGuard } from "@/lib/auth";
import { listRoles, listUsers } from "@/lib/admin";
import { AppShell } from "@/components/app-shell";
import { RolesManager, UserCreateDialog, UserItem } from "@/components/admin-ui";
import { TvLinkCard } from "@/components/tv-link-card";
import { tvToken } from "@/lib/tv-board";
import { previewRedistribution } from "@/lib/visit-redistribution";
import { RedistributeVisitsButton } from "@/components/redistribute-visits-button";
import { CompanySettingsForm } from "@/components/company-settings-form";
import { loadCompany } from "@/lib/company";
import { BrandAssetsForm } from "@/components/brand-assets-form";
import { brandStatus } from "@/lib/brand-assets";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "الإدارة" };

export default async function AdminPage() {
  const me = await pageGuard("users.manage");
  const [users, roles, tvCode, pending] = await Promise.all([listUsers(), listRoles(), tvToken(), previewRedistribution()]);
  // بيانات المنشأة لمدير النظام فقط (ليس لكل من يدير المستخدمين)
  const [company, brand] = me.isAdmin ? await Promise.all([loadCompany(), brandStatus()]) : [null, null];
  return (
    <AppShell active="admin">
      <div className="space-y-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="type-large-title">الإدارة</h1>
            <p className="mt-1 text-sm text-muted-foreground">المستخدمون وأدوارهم وصلاحياتهم.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {/* مؤقت: يظهر ما دامت عقود مستوردة بلا يوم زيارة ثابت */}
            {pending.contracts > 0 && <RedistributeVisitsButton />}
            {/* سجل العمليات صفحة مستقلة */}
            <Link href="/admin/logs" className="press-feedback inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-foreground shadow-sm ring-1 ring-black/5 hover:bg-secondary">
              <ScrollText aria-hidden="true" className="size-4 text-muted-foreground" />سجل العمليات<ChevronLeft aria-hidden="true" className="size-4 text-muted-foreground" />
            </Link>
          </div>
        </header>

        {company && (
          <section id="company" aria-labelledby="co-h" className="scroll-mt-20 space-y-3">
            <div>
              <h2 id="co-h" className="text-lg font-bold">بيانات المنشأة</h2>
              <p className="mt-1 text-sm text-muted-foreground">اسم المنشأة وأرقامها النظامية وحسابها البنكي كما تُطبع في العقود والعروض والخطابات والتقارير.</p>
            </div>
            <CompanySettingsForm initial={company} />
          </section>
        )}

        {brand && (
          <section id="brand" aria-labelledby="br-h" className="scroll-mt-20 space-y-3">
            <div>
              <h2 id="br-h" className="text-lg font-bold">ملفات المنشأة</h2>
              <p className="mt-1 text-sm text-muted-foreground">الشعار والورق الرسمي والتوقيعات والختم وأيقونة التبويب. صور JPG أو PNG أو WebP (لا SVG).</p>
            </div>
            <BrandAssetsForm initial={brand} />
          </section>
        )}

        <section id="users" aria-labelledby="u-h" className="scroll-mt-20 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="u-h" className="text-lg font-bold">المستخدمون <span className="font-medium tabular-nums text-muted-foreground">({users.length})</span></h2>
            <UserCreateDialog roles={roles} />
          </div>
          <ul className="divide-y divide-border/40 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">{users.map((u) => <UserItem key={u.id} u={u} roles={roles} meId={me.id} meIsAdmin={me.isAdmin} />)}</ul>
        </section>

        <TvLinkCard code={tvCode} />

        {/* الأدوار والصلاحيات لمدير النظام فقط: من يدير المستخدمين بلا دور المدير لا يرفع صلاحيات دوره (lib/admin.ts) */}
        {me.isAdmin && <section aria-labelledby="r-h" className="space-y-3">
          <div>
            <h2 id="r-h" className="text-lg font-bold">الأدوار والصلاحيات</h2>
            <p className="mt-1 text-sm text-muted-foreground">يسري تعديل الصلاحيات فوراً على من يحملون الدور. الصفحات والأزرار التي لا صلاحية لها تختفي من واجهتهم، ويُرفض الطلب من الخادم أيضاً.</p>
          </div>
          <RolesManager roles={roles} />
        </section>}
      </div>
    </AppShell>
  );
}

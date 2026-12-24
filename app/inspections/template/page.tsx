import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { CheckTemplateEditor } from "@/components/inspection-template-ui";
import { btn } from "@/components/archive-ui";
import { pageGuard } from "@/lib/auth";
import { getCheckItems } from "@/lib/inspections";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "قائمة الفحص" };

export default async function TemplatePage() {
  await pageGuard("catalog.manage");
  return (
    <AppShell active="inspections">
      <div className="space-y-4">
        <header>
          <Link href="/inspections" className={`${btn.link} inline-flex items-center gap-1`}><ChevronLeft aria-hidden="true" className="size-4 stroke-2 rtl:rotate-180" />المعاينات</Link>
          <h1 className="mt-1 text-2xl font-bold">قائمة الفحص الميداني</h1>
          <p className="mt-1 text-sm text-[var(--brand-muted)]">عدّل البنود التي تظهر في كل معاينة. المعاينات السابقة تحتفظ بإجاباتها وبنص كل بند وقت الفحص، فلا يتغير شيء فيها.</p>
        </header>
        <CheckTemplateEditor initial={await getCheckItems()} />
      </div>
    </AppShell>
  );
}

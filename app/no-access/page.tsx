import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { pageGuard } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "لا توجد صلاحية" };

export default async function NoAccess() {
  await pageGuard();
  return (
    <AppShell>
      <div className="mx-auto max-w-md rounded-lg border border-dashed border-[var(--brand-border)] bg-card p-10 text-center">
        <h1 className="text-xl font-bold">ليست لديك صلاحية لهذه الصفحة</h1>
        <p className="mt-2 text-sm text-[var(--brand-muted)]">إن احتجتَ إليها فاطلب من المدير تعديل صلاحيات دورك.</p>
      </div>
    </AppShell>
  );
}

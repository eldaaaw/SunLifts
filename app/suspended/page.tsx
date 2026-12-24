import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requestTenant } from "@/lib/request-tenant";
import { SUSPENDED_MESSAGE } from "@/lib/db";
import { SignOutButton } from "@/components/sign-out-button";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "اشتراك المنشأة موقوف" };

// تصل إليها الصفحات (pageGuard) حين تكون منشأة الجلسة موقوفة. لا AppShell ولا بيانات منشأة: كل استعلام فيها مرفوض.
// بلا جلسة => /login، ومنشأة نشطة (أعيد تفعيلها) => الصفحة الرئيسية: فلا حلقة تحويل.
export default async function SuspendedPage() {
  const t = await requestTenant();
  if (!t) redirect("/login");
  if (t.status === "active") redirect("/");
  return (
    <main dir="rtl" className="flex min-h-svh items-center justify-center bg-background px-6 text-foreground">
      <section aria-labelledby="sus-h" className="w-full max-w-[420px] text-center">
        <h1 id="sus-h" className="text-[28px] font-semibold leading-tight">اشتراك المنشأة موقوف</h1>
        <p className="mt-3 mb-8 text-[15px] leading-relaxed text-muted-foreground">{SUSPENDED_MESSAGE} بياناتكم محفوظة، وتعود كما هي عند إعادة التفعيل.</p>
        <SignOutButton />
      </section>
    </main>
  );
}

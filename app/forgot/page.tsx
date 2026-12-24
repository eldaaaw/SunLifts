import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { currentUserForPage } from "@/lib/auth";
import { COMPANY_COOKIE, normalizeCompanyCode } from "@/lib/company-code";
import { soleTenantId } from "@/lib/tenants";
import { messagingAvailable } from "@/lib/notify";
import { RECOVERY_UNAVAILABLE } from "@/lib/recovery";
import { ForgotForm } from "@/components/forgot-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "نسيت كلمة المرور" };

// عامة (بلا pageGuard): رمز إلى جوال الحساب ثم كلمة مرور جديدة (lib/recovery.ts). بلا قناة إرسال: توجيه إلى مدير المنشأة.
export default async function ForgotPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  if (await currentUserForPage()) redirect("/");
  const sp = await searchParams;
  const companyCode = normalizeCompanyCode(sp.c) ?? normalizeCompanyCode((await cookies()).get(COMPANY_COOKIE)?.value) ?? "";
  const askCompany = !(await soleTenantId());
  return (
    <main dir="rtl" className="flex min-h-svh items-center justify-center bg-background px-6 py-14 text-foreground">
      <section aria-labelledby="fg-h" className="w-full max-w-[360px]">
        <h1 id="fg-h" className="text-center text-[30px] leading-tight font-semibold">نسيت كلمة المرور</h1>
        {messagingAvailable() ? (
          <>
            <p className="mt-3 mb-8 text-center text-[15px] leading-relaxed text-muted-foreground">نرسل رمز تحقق إلى الجوال المسجَّل في حسابك.</p>
            <ForgotForm companyCode={companyCode} askCompany={askCompany} />
          </>
        ) : (
          <p role="status" className="mt-4 text-center text-[15px] leading-relaxed text-muted-foreground">{RECOVERY_UNAVAILABLE}</p>
        )}
        <p className="mt-8 text-center text-sm"><Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">العودة لتسجيل الدخول</Link></p>
      </section>
    </main>
  );
}

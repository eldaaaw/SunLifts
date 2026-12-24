import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { currentUserForPage } from "@/lib/auth";
import { LoginForm } from "@/components/login-form";
import { companyBrand } from "@/lib/company";
import { cookies } from "next/headers";
import { COMPANY_COOKIE, normalizeCompanyCode } from "@/lib/company-code";
import { soleTenantId } from "@/lib/tenants";
import { signupEnabled } from "@/lib/signup";
import Link from "next/link";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "تسجيل الدخول" };

const safeNext = (v: string | undefined) => (v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/login") ? v : "/dashboard");

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; c?: string }> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  if (await currentUserForPage()) redirect(next);
  const brand = await companyBrand();
  // رمز المنشأة: من الرابط (/login?c=الرمز) أو المتذكَّر على الجهاز. حقله يُخفى حين في التثبيت منشأة واحدة (الدخول بدونه)
  const companyCode = normalizeCompanyCode(sp.c) ?? normalizeCompanyCode((await cookies()).get(COMPANY_COOKIE)?.value) ?? "";
  const askCompany = !(await soleTenantId());
  return (
    <main dir="rtl" className="flex min-h-svh flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[calc(1.5rem+env(safe-area-inset-left))] pr-[calc(1.5rem+env(safe-area-inset-right))] text-foreground">
      <div className="flex flex-1 items-center justify-center py-14 sm:py-20">
        <section aria-labelledby="login-title" className="w-full max-w-[360px]">
          {/* شعار المنشأة إن ضُبط، وإلا اسمها (أو اسم المنتج في التثبيت الجديد) نصاً */}
          {brand.logoHeaderUrl ? (
            <Image src={brand.logoHeaderUrl} alt={brand.name} width={720} height={273} unoptimized className="mx-auto mb-10 h-auto w-32" />
          ) : (
            <p className="mb-10 text-center text-lg font-bold text-primary">{brand.name}</p>
          )}
          <h1 id="login-title" className="text-center text-[32px] leading-tight font-semibold sm:text-4xl">
            تسجيل الدخول
          </h1>
          <p className="mt-3 mb-10 text-center text-[15px] leading-relaxed text-muted-foreground">
            أدخل بيانات حسابك للمتابعة.
          </p>
          <LoginForm next={next} companyCode={companyCode} askCompany={askCompany} />
          <p className="mt-6 text-center text-sm"><Link href="/forgot" className="font-medium text-primary underline-offset-4 hover:underline">نسيت كلمة المرور؟</Link></p>
          {signupEnabled() && (
            <p className="mt-8 text-center text-sm text-muted-foreground">
              منشأة جديدة؟ <Link href="/signup" className="font-medium text-primary underline-offset-4 hover:underline">أنشئ حساب منشأتك</Link>
            </p>
          )}
        </section>
      </div>
      <footer className="pb-7 text-center type-footnote">
        نظام إدارة العقود وعروض الأسعار
      </footer>
    </main>
  );
}

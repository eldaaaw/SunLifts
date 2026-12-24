import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { LoginForm } from "@/components/login-form";
import { companyBrand } from "@/lib/company";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "تسجيل الدخول" };

const safeNext = (v: string | undefined) => (v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/login") ? v : "/dashboard");

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  if (await currentUser()) redirect(next);
  const brand = await companyBrand();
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
          <LoginForm next={next} />
        </section>
      </div>
      <footer className="pb-7 text-center type-footnote">
        نظام إدارة العقود وعروض الأسعار
      </footer>
    </main>
  );
}

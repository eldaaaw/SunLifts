import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUserForPage } from "@/lib/auth";
import { signupEnabled } from "@/lib/signup";
import { brandName } from "@/lib/company-identity";
import { SignupForm } from "@/components/signup-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "إنشاء منشأة" };

// التسجيل الذاتي (SIGNUP_ENABLED=true فقط، وإلا 404). من سجّل الدخول يعود للنظام.
// SIGNUP_TERMS_URL: رابط صفحة الشروط وسياسة الخصوصية إن وُجدت (تُعرض في الموافقة).
export default async function SignupPage() {
  if (!signupEnabled()) notFound();
  if (await currentUserForPage()) redirect("/");
  return (
    <main dir="rtl" className="flex min-h-svh flex-col bg-background px-6 text-foreground">
      <div className="flex flex-1 items-center justify-center py-12">
        <section aria-labelledby="su-title" className="w-full max-w-[420px]">
          <p className="mb-8 text-center text-lg font-bold text-primary">{brandName("")}</p>
          <h1 id="su-title" className="text-center text-[30px] leading-tight font-semibold">إنشاء منشأة جديدة</h1>
          <p className="mt-3 mb-8 text-center text-[15px] leading-relaxed text-muted-foreground">
            أنشئ حساب منشأتك وابدأ مباشرة. تضيف موظفيك وبيانات منشأتك بعد الدخول.
          </p>
          <SignupForm termsUrl={process.env.SIGNUP_TERMS_URL || undefined} />
          <p className="mt-8 text-center text-sm text-muted-foreground">
            لديك حساب؟ <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">تسجيل الدخول</Link>
          </p>
        </section>
      </div>
    </main>
  );
}

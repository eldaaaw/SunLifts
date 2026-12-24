import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUserForPage } from "@/lib/auth";
import { PasswordForm } from "@/components/admin-ui";
import { SignOutButton } from "@/components/sign-out-button";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "تغيير كلمة المرور" };

// كلمة مرور مؤقتة (وضعها المدير): كل صفحة تحوّل إلى هنا (pageGuard) حتى يغيّرها صاحب الحساب.
// لا pageGuard ولا AppShell هنا (وإلا لحوّلت إلى نفسها). منشأة موقوفة => /suspended، وبلا جلسة => /login، وبلا حاجة => الرئيسية.
export default async function ChangePasswordPage() {
  const me = await currentUserForPage();
  if (!me) redirect("/login");
  if (!me.mustChangePassword) redirect("/");
  return (
    <main dir="rtl" className="flex min-h-svh items-center justify-center bg-background px-6 py-14 text-foreground">
      <section aria-labelledby="cp-h" className="w-full max-w-md space-y-6">
        <header className="text-center">
          <h1 id="cp-h" className="text-[28px] font-semibold leading-tight">غيّر كلمة المرور للمتابعة</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
            مرحباً {me.displayName}. كلمة مرورك الحالية وضعها مدير المنشأة، فاختر كلمة مرور خاصة بك قبل استخدام النظام.
          </p>
        </header>
        <PasswordForm afterChange="/" />
        <div className="text-center"><SignOutButton label="الخروج بدلاً من ذلك" /></div>
      </section>
    </main>
  );
}

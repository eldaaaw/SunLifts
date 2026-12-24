import type { Metadata } from "next";
import { pageGuard } from "@/lib/auth";
import { AppShell } from "@/components/app-shell";
import { PasswordForm } from "@/components/admin-ui";
import { VerifyPhoneCard } from "@/components/verify-phone-card";
import { needsPhoneVerification } from "@/lib/recovery";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "حسابي" };

export default async function AccountPage() {
  const me = await pageGuard();
  const verify = me.isAdmin && (await needsPhoneVerification().catch(() => false));
  return (
    <AppShell active="account">
      <div className="space-y-5">
        <header>
          <h1 className="type-large-title">حسابي</h1>
          <p className="mt-1 text-sm text-[var(--brand-muted)]">{me.displayName} · <span dir="ltr">{me.username}</span> · الدور: {me.roleName}</p>
        </header>
        {verify && (
          <section id="verify" aria-labelledby="vp-title" className="scroll-mt-24 space-y-2">
            <h2 id="vp-title" className="font-bold">توثيق جوال المنشأة</h2>
            <VerifyPhoneCard />
          </section>
        )}
        <section id="pw-h" aria-labelledby="pw-title" className="scroll-mt-24 space-y-2">
          <h2 id="pw-title" className="font-bold">تغيير كلمة المرور</h2>
          <PasswordForm />
        </section>
      </div>
    </AppShell>
  );
}

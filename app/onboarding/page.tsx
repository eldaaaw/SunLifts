import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, ChevronLeft, Circle } from "lucide-react";
import { pageGuard } from "@/lib/auth";
import { loadOnboarding } from "@/lib/onboarding";
import { AppShell } from "@/components/app-shell";
import { CopyLoginLink, OnboardingVisibility } from "@/components/onboarding-actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "تجهيز المنشأة" };

// أول تشغيل: خطوات تجهيز المنشأة لمديرها (بعد التسجيل الذاتي مباشرة، ومن بطاقة الرئيسية). كل خطوة تكتمل من بياناتها نفسها.
export default async function OnboardingPage() {
  const me = await pageGuard();
  if (!me.isAdmin) redirect("/");
  const o = await loadOnboarding();
  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="type-large-title">تجهيز المنشأة</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {o.complete ? "اكتملت كل الخطوات. يمكنك تعديل أي منها لاحقاً من «الإدارة»." : `أنجزت ${o.done} من ${o.total}. أكمل الباقي ليصبح النظام جاهزاً لموظفيك وعملائك.`}
            </p>
          </div>
          <OnboardingVisibility dismissed={o.dismissed} />
        </header>
        <div className="h-2 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label="تقدم التجهيز" aria-valuemin={0} aria-valuemax={o.total} aria-valuenow={o.done}>
          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.round((o.done / o.total) * 100)}%` }} />
        </div>
        <ol className="divide-y divide-border/40 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
          {o.steps.map((s) => (
            <li key={s.key} id={s.key} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
              {s.done
                ? <CheckCircle2 aria-hidden="true" className="size-6 shrink-0 text-emerald-600" />
                : <Circle aria-hidden="true" className="size-6 shrink-0 text-muted-foreground/50" />}
              <div className="min-w-0 flex-1">
                <p className="font-bold">{s.title}<span className="sr-only">{s.done ? " (مكتملة)" : " (لم تكتمل)"}</span></p>
                <p className="text-sm text-muted-foreground">{s.detail}</p>
                {s.key === "link" && o.companyCode && (
                  <p className="mt-1 text-sm">رمز المنشأة: <bdi dir="ltr" className="font-semibold">{o.companyCode}</bdi></p>
                )}
              </div>
              {s.key === "link"
                ? o.companyCode && <CopyLoginLink code={o.companyCode} />
                : <Link href={s.href} className="press-feedback inline-flex min-h-11 items-center gap-1 rounded-full px-4 text-sm font-semibold text-primary hover:bg-primary/5">
                    {s.done ? "تعديل" : "ابدأ"}<ChevronLeft aria-hidden="true" className="size-4" />
                  </Link>}
            </li>
          ))}
        </ol>
      </div>
    </AppShell>
  );
}

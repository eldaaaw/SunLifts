import Link from "next/link";
import { ChevronLeft, Rocket } from "lucide-react";
import type { Onboarding } from "@/lib/onboarding";

/** بطاقة «تجهيز المنشأة» أعلى الرئيسية لمديرها: التقدم والخطوة التالية، والتفاصيل في /onboarding */
export function OnboardingCard({ o }: { o: Onboarding }) {
  const next = o.steps.find((s) => !s.done);
  return (
    <section aria-labelledby="ob-h" className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-3xl bg-card p-6 shadow-[0_2px_10px_rgba(0,0,0,0.04)] ring-1 ring-inset ring-primary/15">
      <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Rocket className="size-6" /></span>
      <div className="min-w-0 flex-1">
        <h2 id="ob-h" className="text-lg font-bold">تجهيز المنشأة: {o.done} من {o.total}</h2>
        <p className="text-sm text-muted-foreground">{next ? <>الخطوة التالية: {next.title}</> : "اكتملت الخطوات"}</p>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label="تقدم التجهيز" aria-valuemin={0} aria-valuemax={o.total} aria-valuenow={o.done}>
          <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((o.done / o.total) * 100)}%` }} />
        </div>
      </div>
      <Link href="/onboarding" className="press-feedback inline-flex min-h-11 items-center gap-1 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-[var(--primary-hover)]">
        متابعة التجهيز<ChevronLeft aria-hidden="true" className="size-4" />
      </Link>
    </section>
  );
}

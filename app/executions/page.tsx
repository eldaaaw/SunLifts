import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, ChevronLeft, HardHat } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Progress } from "@/components/ui/progress";
import { pageGuard } from "@/lib/auth";
import { listExecutions } from "@/lib/executions";
import { slashDate } from "@/lib/dates";
import { QUOTE_LABEL, type QuoteStatus } from "@/lib/tracking-labels";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "التنفيذ" };

// التنفيذ: العروض المعمَّدة والمنفَّذة بنسبة إنجازها، وكل صف يفتح متابعة تنفيذه
export default async function ExecutionsPage() {
  await pageGuard("quotes.view");
  const rows = await listExecutions();
  return (
    <AppShell active="executions">
      <div className="space-y-6">
        <header>
          <h1 className="type-large-title">التنفيذ</h1>
          <p className="mt-1 text-sm text-muted-foreground">العروض المعمَّدة: حالة كل بند ونسبة إنجازه، وزيارات التركيب.</p>
        </header>
        {rows.length === 0 ? (
          <div className="flex flex-col items-center rounded-3xl bg-white px-4 py-12 text-center shadow-sm ring-1 ring-black/5">
            <HardHat aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
            <p className="mt-3 font-semibold">لا عروض معمَّدة بعد</p>
            <p className="mt-1 text-sm text-muted-foreground">يبدأ التنفيذ حين تُعلَّم حالة عرض السعر «تم التعميد».</p>
          </div>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {rows.map((r) => (
              <li key={r.rootId}>
                <Link href={`/executions/${r.rootId}`} className="press-feedback flex h-full items-center gap-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5 transition-shadow outline-none hover:shadow-md focus-visible:ring-2 focus-visible:ring-primary/40">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">{r.clientName}</p>
                    <p className="mt-0.5 truncate text-sm text-muted-foreground"><bdi dir="ltr" className="font-mono text-xs">{r.serial}</bdi> · {QUOTE_LABEL[r.quoteStatus as QuoteStatus] ?? r.quoteStatus}{r.title ? ` · ${r.title}` : ""}</p>
                    <div className="mt-3 flex items-center gap-2">
                      <Progress value={r.completion} aria-label={`إنجاز ${r.clientName}`} />
                      <span className="w-10 text-end text-sm font-semibold text-[#344e41] tabular-nums">{r.started ? `${r.completion}%` : "—"}</span>
                    </div>
                    <p className="mt-2 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                      <span>{r.started ? `${r.tasks} بند` : "لم يبدأ بعد"}</span>
                      {r.failed > 0 && <span className="font-medium text-red-700">{r.failed} فشل</span>}
                      {r.nextVisit && <span className="inline-flex items-center gap-1 text-[#344e41]"><CalendarClock aria-hidden="true" className="size-3.5" />زيارة تركيب <bdi dir="ltr" className="tabular-nums">{slashDate(r.nextVisit)}</bdi></span>}
                    </p>
                  </div>
                  <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/60" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}

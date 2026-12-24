import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, FileText, MapPin } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ExecutionTracker, ExecutionVisits } from "@/components/execution-tracker";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getExecution } from "@/lib/executions";
import { todayRiyadh } from "@/lib/dates";
import { QUOTE_LABEL } from "@/lib/tracking-labels";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "متابعة التنفيذ" };

const back = (
  <Link href="/executions" className="-ms-1 mb-1 inline-flex min-h-9 items-center gap-0.5 rounded-md text-sm font-medium text-primary hover:underline">
    <ChevronRight aria-hidden="true" className="size-4" />التنفيذ
  </Link>
);

/** متابعة تنفيذ عرض معمَّد (quoteId: أي مراجعة من العرض أو أصله). التعديل لمن يملك «متابعة التنفيذ» */
export default async function ExecutionPage({ params }: { params: Promise<{ quoteId: string }> }) {
  const me = await pageGuard("quotes.view");
  const ex = await getExecution((await params).quoteId, me.id);
  if (!ex) notFound();
  if ("notApproved" in ex) {
    const h = ex.notApproved;
    return (
      <AppShell active="executions">
        <div className="mx-auto max-w-lg space-y-4 py-6 text-center">
          {back}
          <h1 className="text-xl font-bold">التنفيذ متاح للعروض المعمَّدة</h1>
          <p className="text-sm text-muted-foreground">عرض السعر <bdi dir="ltr" className="font-mono">{h.serial}</bdi> لـ{h.clientName} لم يُعمَّد بعد. علّم حالته «تم التعميد» من صفحة العرض ليبدأ تنفيذه.</p>
          <Link href={`/documents/${h.docId}`} className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 font-semibold text-white">فتح عرض السعر</Link>
        </div>
      </AppShell>
    );
  }
  const canEdit = can(me, "execution.manage");
  return (
    <AppShell active="executions">
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            {back}
            <h1 className="type-large-title">{ex.clientName}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span>{ex.title}</span>
              {ex.projectLocation && <span className="inline-flex items-center gap-1"><MapPin aria-hidden="true" className="size-3.5" />{ex.projectLocation}</span>}
              <span className="rounded-full bg-[#dad7cd]/60 px-2.5 py-0.5 text-xs font-medium text-[#344e41]">{QUOTE_LABEL[ex.quoteStatus]}</span>
            </p>
          </div>
          <Link href={`/documents/${ex.docId}`} className="press-feedback inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold shadow-sm ring-1 ring-black/5 hover:bg-secondary">
            <FileText aria-hidden="true" className="size-4 text-muted-foreground" />عرض السعر <bdi dir="ltr" className="font-mono">{ex.serial}</bdi>
          </Link>
        </header>
        {!canEdit && <p className="rounded-2xl bg-[#dad7cd]/30 px-4 py-3 text-sm text-[#344e41]">عرض للمتابعة فقط. تحديث الحالات يتطلب صلاحية «متابعة التنفيذ».</p>}
        <ExecutionTracker rootId={ex.rootId} initial={ex.tasks} canEdit={canEdit} />
        <ExecutionVisits rootId={ex.rootId} initial={ex.visits} canEdit={canEdit} today={todayRiyadh()} />
      </div>
    </AppShell>
  );
}

import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { DocList } from "@/components/doc-list";
import { pageGuard } from "@/lib/auth";
import { can } from '@/lib/permissions';
import { pendingVisitQuotes } from '@/lib/visits';

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "عروض الأسعار" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me=await pageGuard("quotes.view");
  const pending=can(me,'visits.view') && can(me,'quotes.edit') ? await pendingVisitQuotes() : [];
  return (
    <AppShell active="quotes">
      {pending.length>0 && <section className="mb-6 rounded-2xl bg-amber-50 p-5" aria-labelledby="visit-quotes-title">
        <h2 id="visit-quotes-title" className="font-semibold">زيارات تحتاج عرض سعر ({pending.length})</h2>
        <p className="mt-1 text-sm text-muted-foreground">بيانات العقد والموقع جاهزة. أضف البنود والأسعار يدوياً واحفظ المسودة.</p>
        <ul className="mt-3 space-y-2">{pending.map(v=><li key={v.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card p-3 text-sm"><a href={`/visits?visit=${v.id}`}>{v.siteName} · <span dir="ltr">{v.date}</span></a><a className="rounded-lg bg-amber-100 px-4 py-2 font-medium" href={`/documents/new?type=quote&visit=${v.id}`}>فتح مسودة عرض سعر</a></li>)}</ul>
      </section>}
      <DocList type="quote" searchParams={await searchParams} />
    </AppShell>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { Download, Search } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { AgingActions } from "@/components/aging-actions";
import { Amount } from "@/components/finance-dashboard";
import { Button } from "@/components/ui/button";
import { fieldClassName } from "@/components/ui/field";
import { pageGuard } from "@/lib/auth";
import { agingReport } from "@/lib/aging";
import { AGING_BUCKETS, BUCKET_LABEL, isBucket, type AgingBucket } from "@/lib/aging-types";
import { slashDate, todayRiyadh } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "أعمار الذمم" };
const TONE: Record<AgingBucket, string> = { current: "text-slate-900", "1-30": "text-amber-800", "31-60": "text-orange-700", "61-90": "text-red-600", "90+": "text-red-800" };
const MAX = 200;

/** أعمار الذمم: المتبقي على العقود والعروض المعمَّدة موزعاً على فئات التأخير، والبطاقات هي المرشحات */
export default async function AgingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("payments.manage");
  const sp = await searchParams, today = todayRiyadh();
  const bucket = isBucket(sp.bucket) ? sp.bucket : undefined, q = typeof sp.q === "string" ? sp.q.trim() : "";
  const { rows, totals: t } = await agingReport({ bucket, q });
  const query = (b?: AgingBucket) => { const s = new URLSearchParams(); if (b) s.set("bucket", b); if (q) s.set("q", q); return s.size ? `?${s}` : ""; };
  const tile = (on: boolean) => `press-feedback block rounded-2xl bg-white p-4 shadow-sm ring-1 ${on ? "ring-2 ring-primary" : "ring-black/5 hover:bg-sky-50/40"}`;
  return (
    <AppShell active="aging">
      <div className="space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="type-large-title">أعمار الذمم</h1>
            <p className="mt-1 text-sm text-muted-foreground">المتبقي على العملاء حسب مدة التأخير عن موعد الاستحقاق، شاملاً الضريبة.</p>
          </div>
          <Button asChild variant="outline" className="min-h-11 rounded-full px-5"><a href={`/api/finance/aging${query(bucket)}`} download><Download data-icon="inline-start" />تصدير CSV</a></Button>
        </header>
        <nav aria-label="تصفية حسب مدة التأخير" className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <Link href={`/finance/aging${query()}`} scroll={false} aria-current={!bucket ? "true" : undefined} className={tile(!bucket)}>
            <span className="text-sm text-muted-foreground">الإجمالي</span><Amount n={t.total} className="mt-1 block text-lg font-bold" /><span className="text-xs text-muted-foreground">{t.count} وثيقة</span>
          </Link>
          {AGING_BUCKETS.map((b) => (
            <Link key={b} href={`/finance/aging${query(b)}`} scroll={false} aria-current={bucket === b ? "true" : undefined} className={tile(bucket === b)}>
              <span className="text-sm text-muted-foreground">{BUCKET_LABEL[b]}</span><Amount n={t.buckets[b]} className={`mt-1 block text-lg font-bold ${t.buckets[b] > 0 ? TONE[b] : "text-slate-400"}`} /><span className="text-xs text-muted-foreground">{t.counts[b]} وثيقة</span>
            </Link>
          ))}
        </nav>
        {t.unclaimed > 0 && <p className="text-sm text-muted-foreground">«الحالي» يشمل <Amount n={t.unclaimed} className="font-semibold text-foreground" /> لم تصدر بها مطالبة، فلا موعد استحقاق لها. أصدر المطالبة من صفحة العقد ليبدأ حساب عمرها.</p>}
        <form action="/finance/aging" role="search" className="flex gap-2">
          {bucket && <input type="hidden" name="bucket" value={bucket} />}
          <label htmlFor="ag-q" className="sr-only">بحث</label>
          <input id="ag-q" name="q" type="search" defaultValue={q} placeholder="اسم العميل أو رقم الوثيقة أو الجوال" className={`${fieldClassName} max-w-md`} />
          <Button type="submit" variant="outline" className="min-h-11 rounded-xl px-4"><Search data-icon="inline-start" />بحث</Button>
        </form>
        {rows.length === 0 ? (
          <p className="rounded-3xl bg-white px-4 py-10 text-center text-sm text-muted-foreground shadow-sm ring-1 ring-black/5">{q || bucket ? "لا نتائج بهذه التصفية" : "لا مبالغ متبقية على العملاء"}</p>
        ) : (
          <ul className="divide-y divide-border/40 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
            {rows.slice(0, MAX).map((r) => (
              <li key={r.rootId} className="space-y-2 px-4 py-4 md:px-5">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <Link href={`/documents/${r.docId}`} className="font-semibold hover:underline">{r.clientName}</Link>
                    <p className="text-sm text-muted-foreground">{r.kind === "contract" ? "عقد" : "عرض سعر"} <bdi dir="ltr">{r.serial}</bdi>{r.daysOverdue > 0 ? <> · متأخر {r.daysOverdue} يوماً منذ <bdi dir="ltr" className="tabular-nums">{slashDate(r.oldestDue!)}</bdi></> : r.oldestDue && <> · يستحق <bdi dir="ltr" className="tabular-nums">{slashDate(r.oldestDue)}</bdi></>}</p>
                  </div>
                  <Amount n={r.total} className="text-lg font-bold" />
                </div>
                <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                  {AGING_BUCKETS.filter((b) => r.buckets[b] > 0).map((b) => <div key={b} className="flex items-baseline gap-1.5"><dt className="text-muted-foreground">{b === "current" && r.unclaimed === r.buckets[b] ? "غير مطالَب به" : BUCKET_LABEL[b]}</dt><dd className={`font-semibold ${TONE[b]}`}><Amount n={r.buckets[b]} /></dd></div>)}
                </dl>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 flex-1 text-sm">
                    {r.lastFollowup && <><span className="line-clamp-2">{r.lastFollowup.note}</span>{r.lastFollowup.nextOn && <span className={`text-xs ${r.lastFollowup.nextOn <= today ? "font-semibold text-red-700" : "text-muted-foreground"}`}>المتابعة القادمة <bdi dir="ltr" className="tabular-nums">{slashDate(r.lastFollowup.nextOn)}</bdi></span>}</>}
                  </p>
                  <AgingActions rootId={r.rootId} clientId={r.clientId} clientName={r.clientName} serial={r.serial} today={today} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {rows.length > MAX && <p className="text-sm text-muted-foreground">يظهر أول {MAX} من {rows.length}. ملف CSV يشملها كلها.</p>}
      </div>
    </AppShell>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cn } from "cn";
import { PortalDownload } from "@/components/portal-forms";
import { PortalEmpty, PortalShell, portalCard } from "@/components/portal-shell";
import { slashDate } from "@/lib/dates";
import { HttpError } from "@/lib/errors";
import { groupItems, PM_STATUS_LABEL, RESULT_LABEL } from "@/lib/pm-types";
import { portalBrand, portalPage } from "@/lib/portal-auth";
import { portalVisit } from "@/lib/portal-data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "زيارة صيانة" };

export default async function PortalPmVisit({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { me, data: v } = await portalPage((u) => portalVisit(u, id).catch((e) => { if (e instanceof HttpError && e.status === 404) return null; throw e; }));
  if (!v) notFound();
  return (
    <PortalShell me={me} brand={await portalBrand()} active="pm" title={v.title}>
      <Link href="/portal/pm" className="inline-block text-sm font-semibold text-primary">كل الزيارات</Link>
      <section className={cn(portalCard, "space-y-3 px-5 py-4")}>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          {([["الموقع", v.siteName], ["التاريخ", <bdi key="d" dir="ltr" className="tabular-nums">{slashDate(v.date)}</bdi>], ["الحالة", PM_STATUS_LABEL[v.status]], ["الفني", v.technicianName]] as const).filter(([, x]) => x).map(([k, x]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium">{x}</dd></div>)}
        </dl>
        {v.notes && <p className="text-sm leading-6 whitespace-pre-wrap">{v.notes}</p>}
        {v.full && <PortalDownload url={`/portal/api/pm/${v.id}/pdf`} label="تحميل التقرير" />}
        {v.status === "completed" && !v.full && <p className="text-xs leading-5 text-muted-foreground">تشمل الزيارة مباني أخرى، فتظهر هنا نتائج مبانيك فقط.</p>}
      </section>
      {v.status !== "completed" ? <PortalEmpty>تظهر نتائج الفحص بعد اكتمال الزيارة.</PortalEmpty> : groupItems(v.items).map((g) => (
        <section key={g.label} className={cn(portalCard, "overflow-hidden")}>
          <h2 className="border-b border-black/5 px-5 py-3 font-semibold">{g.label || "بنود الفحص"}</h2>
          <ul className="divide-y divide-black/5">{g.items.map((i) => (
            <li key={i.id} className="px-5 py-3"><div className="flex items-start gap-3 text-sm"><p className="flex-1">{i.label}</p><span className={cn("shrink-0 font-semibold", i.result === "fail" ? "text-red-700" : "text-green-700")}>{RESULT_LABEL[i.result]}</span></div>
              {i.note && <p className="mt-1 text-sm leading-6 text-muted-foreground">{i.note}</p>}
              {i.photos.length > 0 && <ul className="mt-2 flex flex-wrap gap-2">{i.photos.map((p, n) => (
                <li key={p}><a href={`/portal/api/attachments/${p}`} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- صورة خاصة بجلسة البوابة، لا تمر بمحسّن الصور */}
                  <img src={`/portal/api/attachments/${p}`} alt={`صورة ${n + 1}: ${i.label}`} loading="lazy" className="size-20 rounded-xl object-cover ring-1 ring-black/10" /></a></li>))}</ul>}
            </li>))}</ul>
        </section>
      ))}
      {v.signatureId && (
        <section className={cn(portalCard, "px-5 py-4")}><h2 className="text-sm font-semibold">توقيع المستلم: {v.signoffName}</h2>
          {/* eslint-disable-next-line @next/next/no-img-element -- كما أعلاه */}
          <img src={`/portal/api/attachments/${v.signatureId}`} alt={`توقيع ${v.signoffName}`} className="mt-2 h-24 w-auto" /></section>
      )}
    </PortalShell>
  );
}

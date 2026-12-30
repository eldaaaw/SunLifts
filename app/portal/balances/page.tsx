import type { Metadata } from "next";
import { cn } from "cn";
import { PortalDownload } from "@/components/portal-forms";
import { PortalEmpty, PortalShell, portalCard } from "@/components/portal-shell";
import { AGING_BUCKETS, BUCKET_LABEL } from "@/lib/aging-types";
import { slashDate } from "@/lib/dates";
import { portalBrand, portalPage } from "@/lib/portal-auth";
import { portalStatement } from "@/lib/portal-data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "المستحقات" };
const Money = ({ v }: { v: number }) => <bdi dir="ltr" className="tabular-nums">{v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</bdi>;

export default async function PortalBalances() {
  const { me, data: st } = await portalPage(portalStatement, { finance: true });
  return (
    <PortalShell me={me} brand={await portalBrand()} active="balances" title="المستحقات">
      <section className={cn(portalCard, "space-y-4 px-5 py-5")}>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div><p className="text-sm text-muted-foreground">إجمالي المستحق (ريال، شامل الضريبة)</p><p className="text-3xl font-bold"><Money v={st.total} /></p>
            {st.overdue > 0 && <p className="mt-1 text-sm font-semibold text-red-700">منه متأخر: <Money v={st.overdue} /></p>}
            {st.credit > 0 && <p className="mt-1 text-sm text-green-700">رصيد دائن لك: <Money v={st.credit} /></p>}</div>
          {st.lines.length > 0 && <PortalDownload url="/portal/api/statement" label="تحميل كشف الحساب" />}
        </div>
        {st.total > 0 && <dl className="space-y-1.5 border-t border-black/5 pt-4 text-sm">{AGING_BUCKETS.filter((b) => st.buckets[b] > 0).map((b) => <div key={b} className="flex justify-between"><dt className="text-muted-foreground">{b === "current" ? "غير متأخر" : `متأخر ${BUCKET_LABEL[b]}`}</dt><dd className="font-medium"><Money v={st.buckets[b]} /></dd></div>)}</dl>}
        <p className="text-xs leading-5 text-muted-foreground">تظهر هنا العقود وعروض الأسعار التي كل مبانيها متاحة في حسابك.</p>
      </section>
      {!st.lines.length ? <PortalEmpty>لا مبالغ مستحقة على المباني المتاحة في حسابك.</PortalEmpty> : (
        <ul className={cn(portalCard, "divide-y divide-black/5")}>{st.lines.map((l, i) => (
          <li key={i} className="flex items-start gap-3 px-5 py-4 text-sm">
            <div className="min-w-0 flex-1"><p className="font-medium"><bdi dir="ltr">{l.serial}</bdi></p>
              <p className="text-muted-foreground">{l.claim ? <>مطالبة <bdi dir="ltr">{l.claim}</bdi></> : "لم تصدر به مطالبة بعد"}{l.dueOn && <> · تستحق <bdi dir="ltr" className="tabular-nums">{slashDate(l.dueOn)}</bdi></>}</p></div>
            <div className="shrink-0 text-end"><p className="font-semibold"><Money v={l.amount} /></p>{l.daysOverdue > 0 && <p className="text-xs font-semibold text-red-700">أيام التأخر: {l.daysOverdue}</p>}</div>
          </li>))}</ul>
      )}
    </PortalShell>
  );
}

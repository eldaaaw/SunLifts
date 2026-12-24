import { claimLabel } from "@/lib/ledger-labels";
import type { Metadata } from "next";
import type { LucideIcon } from "lucide-react";
import { Receipt, Wallet } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { pool } from "@/lib/db";
import { SIGNED_SQL } from "@/lib/accounts";
import Link from "next/link";
import { FINANCE_LOG_LIMIT, financeLog, financeSummary } from "@/lib/ledger";
import { financeActivity, financeKpis } from "@/lib/finance";
import { Amount, FinanceActivityTable, FinanceKpiGrid } from "@/components/finance-dashboard";
import { FinanceTransactionsTable } from "@/components/finance-transactions-table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { INVOICE_STATUS } from "@/lib/ledger-labels";
import { slashDate } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "المالية" };

// بطاقة بيضاء نظيفة بحد خافت (والداكنة جاهزة لمظهر داكن صريح، انظر globals.css)
const card = "rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900";
const row = "flex items-center gap-3 rounded-2xl px-3 py-3 -mx-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60";
const day = (iso: string) => slashDate(iso.slice(0, 10));


function Empty({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-12 text-center">
      <Icon aria-hidden="true" className="size-12 text-slate-200 dark:text-slate-700" strokeWidth={1.5} />
      <p className="text-sm text-slate-500">{text}</p>
    </div>
  );
}

/**
 * المالية: مركز الأرقام. الإيرادات المؤكدة من العقود والعروض المعمَّدة، والمحصّل والمتبقي، والعروض النشطة (lib/finance.ts)،
 * ثم أحدث الحركات المالية، ثم المطالبات والتكاليف الخارجية وأحدث المطالبات والتحصيلات (lib/ledger.ts)، كلها من قاعدة البيانات مباشرة.
 * للمدير والمحاسب (payments.manage)؛ غيرهما يُحوَّل إلى /no-access. التسجيل من «السجل المالي» في صفحة كل عقد.
 */
export default async function FinancePage() {
  const me = await pageGuard("payments.manage");
  // نظرة عامة (الإجماليات وأحدث الحركات) وسجل المعاملات الموحّد، معاً من قاعدة البيانات
  const [k, activity, f, log] = await Promise.all([financeKpis(), financeActivity(5), financeSummary(), financeLog()]);
  // الحسابات الجارية: على الأشخاص لنا / علينا لهم (لمن يراها)
  const acc = can(me, "accounts.view") ? (await pool.query(
    `select coalesce(sum(b) filter (where b > 0), 0)::float8 owes, coalesce(-sum(b) filter (where b < 0), 0)::float8 owed
       from (select sum(${SIGNED_SQL()}) b from party_entries e group by e.party_id) x`)).rows[0] as { owes: number; owed: number } : null;
  const contractLink = (docId: string | null, serial: string | null) =>
    docId && <> · <a href={`/documents/${docId}`} className="font-medium text-primary hover:underline"><bdi dir="ltr">{serial ?? "مسودة"}</bdi></a></>;

  return (
    <AppShell active="finance">
      <div className="space-y-6">
        <header className="flex flex-col items-start">
          <h1 className="type-large-title text-slate-900 dark:text-white">المالية</h1>
          <p className="mt-1 text-sm text-slate-500">إيرادات العقود وعروض الأسعار، وما حُصِّل منها وما بقي، ومطالبات العملاء وتكاليف الجهات الخارجية.</p>
        </header>

        <Tabs defaultValue="overview" className="space-y-6">
          <div className="flex justify-center">
            <TabsList aria-label="عرض المالية" className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white/60 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/60 [&>button]:flex-1 [&>button]:justify-center">
              <TabsTrigger value="overview">نظرة عامة</TabsTrigger>
              <TabsTrigger value="ledger">سجل المعاملات</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="ledger">
            <FinanceTransactionsTable entries={log} limit={FINANCE_LOG_LIMIT} />
          </TabsContent>

          <TabsContent value="overview" className="space-y-6">
        <FinanceKpiGrid k={k} />
        <FinanceActivityTable rows={activity} />

        {/* المطالبات الصادرة وغير المسددة منها، والتكاليف الخارجية: شريط هادئ بأرقام ثانوية */}
        <section aria-labelledby="fin-claims" className={`${card} py-4`}>
          <h2 id="fin-claims" className="sr-only">المطالبات والتكاليف</h2>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <div className="flex items-baseline justify-between gap-3 sm:block"><dt className="text-slate-500">المطالبات الصادرة</dt><dd className="font-semibold text-slate-900 sm:mt-0.5 dark:text-white"><Amount n={f.totalInvoices} /></dd></div>
            <div className="flex items-baseline justify-between gap-3 sm:block"><dt className="text-slate-500">مطالبات غير مسددة</dt><dd className={`font-semibold sm:mt-0.5 ${f.outstanding > 0.004 ? "text-orange-700" : "text-slate-900 dark:text-white"}`}><Amount n={f.outstanding} /></dd></div>
            <div className="flex items-baseline justify-between gap-3 sm:block"><dt className="text-slate-500">تكاليف الجهات الخارجية</dt><dd className="font-semibold text-slate-900 sm:mt-0.5 dark:text-white"><Amount n={f.totalExternalCosts} /></dd></div>
          </dl>
        </section>

        {acc && (
          <Link href="/finance/accounts" className={`${card} block py-4 transition-colors hover:bg-sky-50/40`}>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              <div className="flex items-baseline justify-between gap-3 sm:block"><dt className="text-slate-500">على الأشخاص لنا</dt><dd className="font-semibold text-amber-800 sm:mt-0.5"><Amount n={acc.owes} /></dd></div>
              <div className="flex items-baseline justify-between gap-3 sm:block"><dt className="text-slate-500">علينا للأشخاص</dt><dd className="font-semibold text-violet-800 sm:mt-0.5"><Amount n={acc.owed} /></dd></div>
              <div className="flex items-baseline justify-between gap-3 sm:block"><dt className="text-slate-500">الحسابات الجارية والعهد</dt><dd className="font-semibold text-primary sm:mt-0.5">عرض الحسابات ←</dd></div>
            </dl>
          </Link>
        )}

        {/* grid-cols-1 + min-w-0: على الجوال لا يوسّع سطرٌ طويل البطاقة خارج الشاشة (عنصر الشبكة لا ينكمش تحت محتواه افتراضياً) */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section aria-labelledby="fin-inv" className={`${card} min-w-0`}>
            <h2 id="fin-inv" className="mb-4 text-lg font-semibold text-slate-900 dark:text-white">أحدث المطالبات</h2>
            {f.recentInvoices.length === 0 ? <Empty icon={Receipt} text="لا توجد مطالبات مسجلة حتى الآن" /> : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {f.recentInvoices.map((i) => (
                  <li key={i.id} className={row}>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">{i.clientName}</span>
                        <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${INVOICE_STATUS[i.status][1]}`}>{INVOICE_STATUS[i.status][0]}</span>
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        <bdi dir="ltr" className="font-mono tabular-nums">{claimLabel(i.number, i.issuedAt)}</bdi> · <bdi dir="ltr" className="tabular-nums">{day(i.issuedAt)}</bdi>{contractLink(i.contractDocId, i.contractSerial)}
                      </p>
                    </div>
                    <Amount n={i.amount} className="shrink-0 text-sm font-semibold text-slate-900 dark:text-white" />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="fin-pay" className={`${card} min-w-0`}>
            <h2 id="fin-pay" className="mb-4 text-lg font-semibold text-slate-900 dark:text-white">أحدث التحصيلات</h2>
            {f.recentPayments.length === 0 ? <Empty icon={Wallet} text="لا توجد حركات مالية مسجلة حتى الآن" /> : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {f.recentPayments.map((p) => (
                  <li key={p.id} className={row}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{p.clientName}</p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {p.method || "طريقة غير محددة"} · <bdi dir="ltr" className="tabular-nums">{day(p.paidAt)}</bdi>
                        {p.invoiceNumber != null && <> · الفاتورة <bdi dir="ltr" className="font-mono tabular-nums">#{p.invoiceNumber}</bdi></>}{contractLink(p.contractDocId, p.contractSerial)}
                      </p>
                    </div>
                    <Amount n={p.amount} className="shrink-0 text-sm font-semibold text-emerald-700 dark:text-emerald-400" />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
          </TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { BadgeCheck, CircleDollarSign, Clock4, FileSignature, ReceiptText, Wallet } from "lucide-react";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import type { FinanceActivity, FinanceKpis } from "@/lib/finance";

/** المبلغ بأرقام متساوية العرض، والريال بعده أصغر وأخفت */
export const Amount = ({ n, className = "" }: { n: number; className?: string }) => (
  <span className={`whitespace-nowrap ${className}`}><bdi dir="ltr" className="tabular-nums">{money(n)}</bdi> <span className="text-[0.6em] font-medium text-slate-400">⃁</span></span>
);
const card = "rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900";
// العدّ بالعربية: 1 عقد، عقدان، 3–10 عقود، 11+ عقداً
const fmt = (n: number) => `${money(n)} ⃁`;
const count = (n: number, [one, two, few, many]: [string, string, string, string]) => (n === 2 ? two : `${n} ${n === 1 ? one : n <= 10 ? few : many}`);
const riyadhTime = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
const riyadhDay = (iso: string) => slashDate(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date(iso)));

// لون الأيقونة وحدها في دائرة ناعمة؛ والرقم داكن إلا المحصّل (أخضر) والمتبقي (أحمر برتقالي)
const TONE = {
  sage: "bg-[#dad7cd]/60 text-[#344e41]",
  green: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400",
  rose: "bg-orange-50 text-orange-600 dark:bg-orange-500/10 dark:text-orange-400",
  blue: "bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400",
} as const;

function Kpi({ icon: Icon, label, tone, value, valueClass = "text-slate-900 dark:text-white", children }: {
  icon: LucideIcon; label: string; tone: keyof typeof TONE; value: number; valueClass?: string; children?: ReactNode;
}) {
  return (
    <div className={`${card} flex flex-col`}>
      <dt className="flex items-center gap-2.5 text-sm font-medium text-slate-600 dark:text-slate-400">
        <span aria-hidden="true" className={`rounded-full p-2 ${TONE[tone]}`}><Icon className="size-[18px]" /></span>
        {label}
      </dt>
      <dd className={`mt-4 text-[1.7rem] leading-tight font-bold tracking-tight tabular-nums ${valueClass}`}><Amount n={value} /></dd>
      {children && <dd className="mt-1.5 text-sm text-slate-500">{children}</dd>}
    </div>
  );
}

/**
 * البطاقات الأربع: الإيرادات المؤكدة (شاملة الضريبة، ومعها قبل الضريبة)، والمحصّل (أخضر، مع شريط نسبة التسديد من المؤكدة:
 * المقبوض + المسدَّد خارج النظام)، والمتبقي (برتقالي، ومعه الرصيد الدائن إن وُجد)، والعروض النشطة. التعريفات في lib/finance.ts.
 */
export function FinanceKpiGrid({ k }: { k: FinanceKpis }) {
  const rate = k.confirmed > 0 ? Math.min(100, Math.round(((k.collectedOnConfirmed + k.settledOutside) / k.confirmed) * 1000) / 10) : null;
  const parts = [k.contractsCount && count(k.contractsCount, ["عقد", "عقدان", "عقود", "عقداً"]), k.quotesCount && count(k.quotesCount, ["عرض معمَّد", "عرضان معمَّدان", "عروض معمَّدة", "عرضاً معمَّداً"])].filter(Boolean);
  return (
    <section aria-labelledby="fin-kpi">
      <h2 id="fin-kpi" className="sr-only">الملخص المالي</h2>
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={BadgeCheck} tone="sage" label="الإيرادات المؤكدة (شاملة الضريبة)" value={k.confirmed}>
          {parts.length ? <>{parts.join(" · ")}<span className="block">قبل الضريبة <bdi dir="ltr" className="tabular-nums">{fmt(k.confirmedNet)}</bdi></span></> : "لا عقود معتمدة بعد"}
        </Kpi>
        <Kpi icon={Wallet} tone="green" label="المبالغ المحصلة" value={k.collected} valueClass="text-emerald-700 dark:text-emerald-400">
          {rate === null ? "ما حُصِّل من العملاء" : (
            <span className="block">
              <span className="flex items-center justify-between gap-2"><span>نسبة التسديد من المؤكدة</span><bdi dir="ltr" className="font-semibold text-[#344e41] tabular-nums">{rate}%</bdi></span>
              {k.settledOutside > 0 && <span className="block">ومسدَّد خارج النظام <bdi dir="ltr" className="tabular-nums">{fmt(k.settledOutside)}</bdi></span>}
              {/* شريط هادئ: المسار بلون رملي والتعبئة خضراء داكنة */}
              <span role="progressbar" aria-label="نسبة التحصيل من الإيرادات المؤكدة" aria-valuenow={rate} aria-valuemin={0} aria-valuemax={100}
                className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-[#dad7cd]">
                {/* flex: التعبئة تبدأ من بداية السطر (اليمين في RTL) */}
                <span className="h-full rounded-full bg-[#344e41] transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${rate}%` }} />
              </span>
            </span>
          )}
        </Kpi>
        <Kpi icon={Clock4} tone="rose" label="الدفعات المستحقة والمتبقية" value={k.outstanding}
          valueClass={k.outstanding > 0 ? "text-orange-700 dark:text-orange-400" : "text-slate-900 dark:text-white"}>
          {k.outstanding > 0 ? `على ${count(k.outstandingCount, ["عقد أو عرض", "عقدين أو عرضين", "عقود وعروض", "عقداً وعرضاً"])}` : "لا مبالغ متبقية على العملاء"}
          {k.credit > 0 && <span className="block text-sky-700 dark:text-sky-400">رصيد دائن (دفعات زائدة) <bdi dir="ltr" className="tabular-nums">{fmt(k.credit)}</bdi> على {count(k.creditCount, ["وثيقة", "وثيقتين", "وثائق", "وثيقة"])}</span>}
        </Kpi>
        <Kpi icon={ReceiptText} tone="blue" label="عروض الأسعار النشطة" value={k.pipeline}>
          {k.pipelineCount ? `${count(k.pipelineCount, ["عرض", "عرضان", "عروض", "عرضاً"])} بانتظار قرار العميل` : "لا عروض بانتظار القرار"}
        </Kpi>
      </dl>
    </section>
  );
}

const KIND: Record<FinanceActivity["kind"], { label: string; icon: LucideIcon; badge: string }> = {
  contract: { label: "عقد جديد", icon: FileSignature, badge: "bg-[#dad7cd]/60 text-[#344e41]" },
  quote: { label: "عرض معمَّد", icon: BadgeCheck, badge: "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300" },
  payment: { label: "تحصيل", icon: CircleDollarSign, badge: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" },
};
function Ref({ a }: { a: FinanceActivity }) {
  if (!a.docId) return <span className="text-slate-400">دفعة غير مرتبطة</span>;
  return <Link href={`/documents/${a.docId}`} className="font-medium text-primary hover:underline"><bdi dir="ltr" className="font-mono text-[13px]">{a.serial ?? "مسودة"}</bdi></Link>;
}
function KindBadge({ a }: { a: FinanceActivity }) {
  const k = KIND[a.kind], Icon = k.icon;
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${k.badge}`}><Icon aria-hidden="true" className="size-3.5" />{k.label}</span>;
}

/** أحدث الحركات المالية: جدول على الشاشة العريضة، وقائمة مكدّسة على الجوال */
export function FinanceActivityTable({ rows }: { rows: FinanceActivity[] }) {
  return (
    <section aria-labelledby="fin-act" className={card}>
      <h2 id="fin-act" className="text-lg font-semibold text-slate-900 dark:text-white">أحدث الحركات المالية</h2>
      <p className="mt-0.5 text-sm text-slate-500">عقود اعتُمدت، وعروض عُمِّدت، ومبالغ حُصِّلت.</p>
      {rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-12 text-center">
          <CircleDollarSign aria-hidden="true" className="size-12 text-slate-200 dark:text-slate-700" strokeWidth={1.5} />
          <p className="text-sm text-slate-500">لا حركات مالية بعد</p>
        </div>
      ) : (
        <>
          <table className="mt-4 hidden w-full text-sm md:table">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800">
                <th scope="col" className="py-2.5 text-start font-medium">التاريخ</th>
                <th scope="col" className="py-2.5 text-start font-medium">الحركة</th>
                <th scope="col" className="py-2.5 text-start font-medium">المرجع</th>
                <th scope="col" className="py-2.5 text-start font-medium">العميل</th>
                <th scope="col" className="py-2.5 text-end font-medium">المبلغ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((a) => (
                <tr key={a.key} className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60">
                  <td className="py-3 pe-3 whitespace-nowrap text-slate-600 dark:text-slate-400">
                    <bdi dir="ltr" className="tabular-nums">{riyadhDay(a.at)}</bdi> <span className="text-xs text-slate-400 tabular-nums">{riyadhTime(a.at)}</span>
                  </td>
                  <td className="py-3 pe-3"><KindBadge a={a} /></td>
                  <td className="py-3 pe-3 whitespace-nowrap"><Ref a={a} /></td>
                  <td className="max-w-64 truncate py-3 pe-3 font-medium text-slate-900 dark:text-white" title={a.clientName}>{a.clientName}</td>
                  <td className="py-3 text-end font-semibold"><Amount n={a.amount} className={a.kind === "payment" ? "text-emerald-700 dark:text-emerald-400" : "text-slate-900 dark:text-white"} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="mt-3 divide-y divide-slate-100 md:hidden dark:divide-slate-800">
            {rows.map((a) => (
              <li key={a.key} className="flex items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{a.clientName}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    <KindBadge a={a} /><Ref a={a} /><bdi dir="ltr" className="tabular-nums">{riyadhDay(a.at)}</bdi>
                  </p>
                </div>
                <Amount n={a.amount} className={`shrink-0 text-sm font-semibold ${a.kind === "payment" ? "text-emerald-700 dark:text-emerald-400" : "text-slate-900 dark:text-white"}`} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

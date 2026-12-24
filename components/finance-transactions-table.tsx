"use client";

import { useState } from "react";
import { Receipt, Scale, TrendingDown, Wallet, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { ChoiceSelect } from "@/components/ui/choice-select";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import type { FinanceEntry, FinanceEntryType } from "@/lib/ledger";

/**
 * سجل المعاملات المالية: كل الحركات في جدول واحد (قائمة مكدّسة على الجوال)، بتصفية حسب النوع.
 * المبلغ: الداخل (تحصيل) أخضر هادئ، والخارج (تكلفة) وردي هادئ، والمطالبة بلون النص؛ والتسوية بإشارتها.
 */
const TYPE: Record<FinanceEntryType, { label: string; icon: LucideIcon; badge: string; amount: string; sign: (n: number) => string }> = {
  invoice: { label: "مطالبة", icon: Receipt, badge: "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400", amount: "text-slate-900 dark:text-white", sign: () => "" },
  payment: { label: "تحصيل", icon: Wallet, badge: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400", amount: "text-emerald-700 dark:text-emerald-400", sign: () => "+" },
  external: { label: "تكلفة خارجية", icon: TrendingDown, badge: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400", amount: "text-rose-700 dark:text-rose-400", sign: () => "−" },
  adjustment: { label: "تسوية عمولة", icon: Scale, badge: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400", amount: "text-amber-700 dark:text-amber-400", sign: (n) => (n > 0 ? "+" : "−") },
};
type Filter = "all" | FinanceEntryType;
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "الكل" }, { value: "payment", label: "تحصيلات" }, { value: "external", label: "تكاليف" },
  { value: "invoice", label: "مطالبات" }, { value: "adjustment", label: "تسويات العمولة" },
];

const Amount = ({ e }: { e: FinanceEntry }) => (
  <span className={cn("whitespace-nowrap font-bold tabular-nums", TYPE[e.type].amount)}>
    <bdi dir="ltr">{TYPE[e.type].sign(e.amount)}{money(Math.abs(e.amount))}</bdi> <span className="text-[0.75em] font-medium text-slate-400">⃁</span>
  </span>
);
function TypeBadge({ type }: { type: FinanceEntryType }) {
  const t = TYPE[type];
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap", t.badge)}><t.icon aria-hidden="true" className="size-3.5" />{t.label}</span>;
}
const day = (iso: string) => slashDate(iso.slice(0, 10));
const contract = (e: FinanceEntry) => e.contractDocId && (
  <a href={`/documents/${e.contractDocId}`} className="font-medium text-primary hover:underline"><bdi dir="ltr">{e.contractSerial ?? "مسودة"}</bdi></a>
);

export function FinanceTransactionsTable({ entries, limit }: { entries: FinanceEntry[]; limit: number }) {
  const [filter, setFilter] = useState<Filter>("all");
  const shown = filter === "all" ? entries : entries.filter((e) => e.type === filter);
  const total = shown.reduce((t, e) => t + e.amount, 0);

  return (
    <section aria-labelledby="ledger-h" className="rounded-2xl border border-slate-200 bg-white/60 p-4 shadow-sm backdrop-blur-xl sm:p-6 dark:border-slate-800 dark:bg-slate-900/60">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="ledger-h" className="text-lg font-semibold text-slate-900 dark:text-white">سجل المعاملات المالية</h2>
          <p className="mt-0.5 text-sm text-slate-500" aria-live="polite">
            {shown.length} حركة{filter !== "all" && shown.length > 0 && <> · المجموع <bdi dir="ltr" className="font-semibold tabular-nums text-slate-700 dark:text-slate-300">{money(Math.abs(total))}</bdi> ⃁</>}
            {entries.length >= limit && <> · أحدث {limit} حركة</>}
          </p>
        </div>
        <div className="w-44">
          <label htmlFor="ledger-filter" className="sr-only">نوع الحركة</label>
          <ChoiceSelect id="ledger-filter" value={filter} onValueChange={setFilter} options={FILTERS} className="min-h-10 rounded-xl text-sm" />
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-12 text-center">
          <Receipt aria-hidden="true" className="size-12 text-slate-200 dark:text-slate-700" strokeWidth={1.5} />
          <p className="text-sm text-slate-500">{entries.length === 0 ? "لا توجد حركات مالية مسجلة حتى الآن" : "لا توجد حركات من هذا النوع"}</p>
        </div>
      ) : (
        <>
          {/* الشاشة الواسعة: جدول بأعمدة ثابتة والمبالغ مصطفّة */}
          <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 md:block dark:border-slate-800">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60">
                <tr className="[&>th]:px-4 [&>th]:py-2.5 [&>th]:text-start [&>th]:font-medium">
                  <th scope="col">التاريخ</th><th scope="col">نوع الحركة</th><th scope="col">البيان / الجهة</th>
                  <th scope="col" className="!text-end">المبلغ</th><th scope="col">المرجع / طريقة الدفع</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {shown.map((e) => (
                  <tr key={`${e.type}-${e.id}`} className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40 [&>td]:px-4 [&>td]:py-3">
                    <td className="whitespace-nowrap text-slate-500"><bdi dir="ltr" className="tabular-nums">{day(e.date)}</bdi></td>
                    <td><TypeBadge type={e.type} /></td>
                    <td className="max-w-80">
                      <p className="truncate font-semibold text-slate-900 dark:text-white">{e.party}</p>
                      <p className="truncate text-xs text-slate-500">{e.description}{e.contractDocId && <> · {contract(e)}</>}</p>
                    </td>
                    <td className="text-end"><Amount e={e} /></td>
                    <td className="max-w-48 truncate text-slate-500">{e.reference || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* الجوال: صفوف مكدّسة (خمسة أعمدة لا تتسع للشاشة) */}
          <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
            {shown.map((e) => (
              <li key={`${e.type}-${e.id}`} className="flex items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2"><TypeBadge type={e.type} /><bdi dir="ltr" className="text-xs tabular-nums text-slate-500">{day(e.date)}</bdi></div>
                  <p className="mt-1.5 truncate text-sm font-semibold text-slate-900 dark:text-white">{e.party}</p>
                  <p className="truncate text-xs text-slate-500">{e.description}{e.reference && <> · {e.reference}</>}{e.contractDocId && <> · {contract(e)}</>}</p>
                </div>
                <Amount e={e} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

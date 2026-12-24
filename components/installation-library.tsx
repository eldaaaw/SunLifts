import Link from "next/link";
import { ChevronRight, Layers, Plus, Truck, Wrench } from "lucide-react";
import { money } from "@/lib/totals";
import type { InstallationSummary } from "@/lib/installation-types";

const stopsLabel = (n: number) => `${n} ${n >= 3 && n <= 10 ? "وقفات" : "وقفة"}`;
const sar = (n: number) => <><bdi dir="ltr" className="tabular-nums">{money(n)}</bdi> ⃁</>;

/** شارة الربح: أخضر للربح، أحمر للخسارة. وبلا سعر بيع بعد (بنود مستوردة بصفر) لا ربح يُحسب، فتُذكر الحالة بدل خسارة مضللة */
function ProfitBadge({ it }: { it: InstallationSummary }) {
  if (it.totalPrice === 0) return <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">لم يُحدَّد سعر البيع</span>;
  if (it.profit === null) return null;
  const loss = it.profit < 0;
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${loss ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>
      <bdi dir="ltr" className="tabular-nums">{loss ? "−" : "+"} {money(Math.abs(it.profit))}</bdi> ⃁ {loss ? "خسارة" : "ربح"}
    </span>
  );
}

/**
 * بطاقة تركيبة: الاسم، ثم النوع والوقفات، ثم الأرقام المالية. البطاقة كلها رابط لصفحة التركيبة.
 * لمن يرى التكلفة: المورد والتكلفة والبيع وشارة الربح. ولغيره: سعر البيع وحده (التكلفة والمورد لا تصل إليه أصلاً، null).
 */
export function InstallationCard({ it }: { it: InstallationSummary }) {
  const costs = it.totalCost !== null;
  return (
    <li>
      <Link href={`/catalog/installations/${it.id}`}
        className="press-feedback flex h-full flex-col gap-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5 transition-shadow outline-none hover:shadow-md focus-visible:ring-2 focus-visible:ring-primary/40">
        <div className="min-w-0">
          <h2 className="line-clamp-2 text-lg font-bold leading-snug">{it.name}</h2>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">{it.type}</span>
            <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">{stopsLabel(it.stops)}</span>
          </div>
        </div>
        <div className="space-y-1 text-sm text-muted-foreground">
          <p><span className="tabular-nums">{it.stages}</span> مراحل · <span className="tabular-nums">{it.items}</span> بند</p>
          {it.supplierName && (
            <p className="flex min-w-0 items-center gap-1.5 text-xs"><Truck aria-hidden="true" className="size-3.5 shrink-0" /><span className="truncate">المورد: {it.supplierName}</span></p>
          )}
        </div>
        <div className="mt-auto border-t border-border/50 pt-4">
          <dl className={`grid gap-3 ${costs ? "grid-cols-2" : "grid-cols-1"}`}>
            {costs && <div><dt className="text-xs text-muted-foreground">التكلفة</dt><dd className="mt-0.5 font-semibold text-slate-700">{sar(it.totalCost!)}</dd></div>}
            <div><dt className="text-xs text-muted-foreground">البيع</dt>
              <dd className="mt-0.5 text-lg font-bold text-slate-900">{it.totalPrice === 0 ? <span className="text-muted-foreground" aria-label="غير محدد">—</span> : sar(it.totalPrice)}</dd></div>
          </dl>
          {(costs || it.totalPrice === 0) && <div className="mt-3"><ProfitBadge it={it} /></div>}
        </div>
      </Link>
    </li>
  );
}

/** مكتبة التركيبات: شبكة بطاقات، والإضافة صفحة كاملة (النموذج طويل: مراحل وبنود) */
export function InstallationLibrary({ items, canAdd, showCosts }: { items: InstallationSummary[]; canAdd: boolean; showCosts: boolean }) {
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <Link href="/catalog" className="-ms-1 mb-1 inline-flex min-h-9 items-center gap-0.5 rounded-md text-sm font-medium text-primary hover:underline">
            <ChevronRight aria-hidden="true" className="size-4" />مكتبة البنود
          </Link>
          <h1 className="type-large-title">مكتبة التركيبات</h1>
          <p className="mt-1 text-sm text-muted-foreground">{showCosts
            ? "تركيب مصعد كامل مقسّماً على مراحل، ولكل بند تكلفته (كما في فواتير الموردين) وسعر بيعه، فيظهر الربح في كل مرحلة وفي التركيبة كلها."
            : "تركيب مصعد كامل مقسّماً على مراحل، ولكل مرحلة بنودها بكمياتها وأسعار بيعها."}</p>
        </div>
        {canAdd && (
          <Link href="/catalog/installations/new" className="press-feedback inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-base font-bold text-white hover:bg-[var(--primary-hover)] focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 outline-none">
            <Plus aria-hidden="true" className="size-4" />إضافة تركيبة جديدة
          </Link>
        )}
      </header>

      {items.length === 0 ? (
        <div className="flex flex-col items-center rounded-3xl bg-white px-4 py-12 text-center shadow-sm ring-1 ring-black/5">
          <Wrench aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
          <p className="mt-3 font-semibold">لا توجد تركيبات بعد</p>
          <p className="mt-1 text-sm text-muted-foreground">{canAdd ? "أضف أول تركيبة بمراحلها وبنودها لتعرف تكلفة المصعد الكامل وربحه." : "ستظهر التركيبات هنا بعد إضافتها."}</p>
        </div>
      ) : (
        <>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Layers aria-hidden="true" className="size-4" /><span className="tabular-nums">{items.length}</span> تركيبة</p>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{items.map((it) => <InstallationCard key={it.id} it={it} />)}</ul>
        </>
      )}
    </div>
  );
}

import Link from "next/link";

export type DonutSlice = { key: string; label: string; count: number; color: string; href?: string; title?: string };

// قطر داخلي 60 وخارجي 80 (سُمك 20 على نصف قطر 70) ضمن مربع 180؛ يُصغَّر بالحجم المعروض لا بالأبعاد
const R = 70, STROKE = 20, C = 2 * Math.PI * R, GAP = 2;

/**
 * حلقة SVG خفيفة تُرسم في الخادم (بلا مكتبة ولا JavaScript في المتصفح): فاصل 2px بين الشرائح،
 * تلميح لكل شريحة، والإجمالي في المنتصف تماماً. المفتاح منفصل (LegendGrid) ليُثبَّت أسفل البطاقة.
 * center: محتوى مخصّص للمنتصف (مثل مبلغ) بدل الإجمالي والوحدة.
 */
export function DonutRing({ slices, unit, label, center }: { slices: DonutSlice[]; unit?: (n: number) => string; label: string; center?: React.ReactNode }) {
  const total = slices.reduce((t, s) => t + s.count, 0);
  const shown = slices.filter((s) => s.count > 0);
  const gap = shown.length > 1 ? GAP : 0;
  // بداية كل شريحة على المحيط = مجموع ما قبلها (يُحسب مسبقاً بلا تعديل أثناء العرض)
  const starts = shown.map((_, i) => (shown.slice(0, i).reduce((t, x) => t + x.count, 0) / total) * C);
  return (
    <div className="relative mx-auto size-36">
      <svg viewBox="0 0 180 180" className="size-full -rotate-90" role="img" aria-label={`${label}: ${shown.map((s) => `${s.label} ${s.count}`).join("، ") || "لا بيانات"}`}>
        <circle cx="90" cy="90" r={R} fill="none" stroke="var(--secondary)" strokeWidth={STROKE} />
        {shown.map((s, i) => (
          <circle key={s.key} cx="90" cy="90" r={R} fill="none" stroke={s.color} strokeWidth={STROKE}
            strokeDasharray={`${Math.max(0.5, (s.count / total) * C - gap)} ${C}`} strokeDashoffset={-(starts[i] + gap / 2)}
            className="transition-opacity duration-150 hover:opacity-75 motion-reduce:transition-none">
            <title>{s.title ?? `${s.label}: ${s.count}`}</title>
          </circle>
        ))}
      </svg>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        {center ?? (
          <>
            <span className="text-2xl font-bold leading-none tracking-tight tabular-nums">{total}</span>
            {unit && <span className="mt-1 text-xs text-muted-foreground">{unit(total)}</span>}
          </>
        )}
      </div>
    </div>
  );
}

export type LegendItem = { key: string; label: string; value: React.ReactNode; color: string; href?: string; title?: string; dim?: boolean };

/** مفتاح موحّد لكل بطاقات الصف: نقطة اللون بجانب التسمية في البداية، والقيمة في النهاية */
export function LegendGrid({ items, cols = 2 }: { items: LegendItem[]; cols?: 1 | 2 }) {
  return (
    <ul className={`grid gap-x-4 gap-y-2 text-sm ${cols === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
      {items.map((it) => {
        const body = (
          <>
            <span className="flex min-w-0 items-center gap-1.5">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: it.color }} />
              <span className="truncate text-muted-foreground">{it.label}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums">{it.value}</span>
          </>
        );
        const cls = `flex min-h-6 items-center justify-between gap-2 rounded-md ${it.dim ? "opacity-50" : ""}`;
        return (
          <li key={it.key}>
            {it.href
              ? <Link href={it.href} title={it.title} className={`${cls} -mx-1 px-1 transition-colors hover:bg-secondary`}>{body}</Link>
              : <span title={it.title} className={cls}>{body}</span>}
          </li>
        );
      })}
    </ul>
  );
}

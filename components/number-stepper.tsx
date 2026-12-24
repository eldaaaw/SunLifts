"use client";
import { Minus, Plus } from "lucide-react";

/**
 * حقل رقمي بزرّي + و −. القيمة نص ("" = فارغ) ليناسب الحقول المخزَّنة نصاً.
 * الكتابة المباشرة تبقى ممكنة. − لا ينزل عن الحد الأدنى، وعند الفراغ يبدأ + من 1 (أو الحد الأدنى إن كان أكبر).
 * عنصر واحد بحد النظام وارتفاع الحقول (44px): الزران داخله بأيقونات محايدة، وهالة التركيز على الإطار كله.
 */
export function NumberStepper({ id, value, onChange, min = 1, max, placeholder, label }: {
  id: string; value: string; onChange: (v: string) => void; min?: number; max?: number; placeholder?: string; label: string;
}) {
  const n = value.trim() === "" ? NaN : Number(value);
  const clamp = (x: number) => Math.min(max ?? Infinity, Math.max(min, x));
  const step = (d: 1 | -1) => onChange(String(Number.isNaN(n) ? (d === 1 ? clamp(Math.max(min, 1)) : min) : clamp(Math.trunc(n) + d)));
  const btn = "flex w-11 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-visible:text-foreground focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40";
  return (
    <div dir="ltr" className="flex h-11 items-stretch overflow-hidden rounded-xl border border-border bg-card transition-[border-color,box-shadow] duration-150 focus-within:border-ring focus-within:ring-1 focus-within:ring-ring">
      <button type="button" className={`${btn} border-e border-border`} aria-label={`إنقاص ${label}`}
        disabled={!Number.isNaN(n) && n <= min} onClick={() => step(-1)}><Minus aria-hidden="true" className="size-4" /></button>
      {/* الحدود والهالة للإطار الخارجي؛ ! تتقدّم على أنماط .form-fields العامة للحقول */}
      <input id={id} type="number" inputMode="numeric" min={min} max={max} step={1} placeholder={placeholder}
        className="h-full! min-h-0! w-full min-w-0 flex-1 rounded-none! border-0! bg-transparent! px-2 text-center text-base tabular-nums shadow-none! outline-none [appearance:textfield] md:text-sm [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className={`${btn} border-s border-border`} aria-label={`زيادة ${label}`}
        disabled={max != null && !Number.isNaN(n) && n >= max} onClick={() => step(1)}><Plus aria-hidden="true" className="size-4" /></button>
    </div>
  );
}

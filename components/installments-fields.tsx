"use client";

import { fieldClassName } from "@/components/ui/field";
import { INSTALLMENTS_MAX, installmentsPhrase } from "@/lib/tracking-labels";
import { money } from "@/lib/totals";

/**
 * خطة الدفعات (اختيارية): عددها فقط. ما سُدِّد منها يُحسب من المبالغ المسجَّلة في السجل المالي
 * (المسدَّد ÷ المستحق × العدد)، فلا يُدخل يدوياً. billable = المستحق شامل الضريبة (0 = لم يُعتمد العقد بعد).
 */
export function InstallmentsFields({ idPrefix, total, billable, covered, disabled, onChange, labelClass = "mb-1.5 block text-sm font-medium" }: {
  idPrefix: string; total: number; billable: number; covered?: number | null; disabled?: boolean;
  onChange: (total: number) => void; labelClass?: string;
}) {
  return (
    <div className="grid grid-cols-2 gap-4 rounded-2xl bg-amber-50/60 p-4 ring-1 ring-amber-100 sm:col-span-2 md:col-span-3">
      <div>
        <label className={labelClass} htmlFor={`${idPrefix}-it`}>عدد الدفعات <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label>
        <input id={`${idPrefix}-it`} type="number" inputMode="numeric" min={0} max={INSTALLMENTS_MAX} dir="ltr" disabled={disabled}
          className={`${fieldClassName} text-right tabular-nums`} placeholder="بلا خطة" value={total || ""}
          onChange={(e) => onChange(Math.min(INSTALLMENTS_MAX, Math.max(0, Math.trunc(Number(e.target.value) || 0))))} />
      </div>
      <p className="self-end pb-2 text-sm" aria-live="polite">
        {total === 1 ? <span className="text-red-700">الدفعات من 2 فأكثر (أو اتركه فارغاً بلا خطة).</span>
          : total < 2 ? <span className="text-muted-foreground">بلا خطة دفعات.</span>
          : <>{installmentsPhrase(total)}{billable > 0 && <> · الدفعة <bdi dir="ltr" className="font-semibold tabular-nums">{money(billable / total)}</bdi> <span className="text-muted-foreground">شاملة الضريبة</span></>}
              {covered != null && <span className="block text-muted-foreground">المغطّى بما سُدِّد: <span className="tabular-nums">{Math.min(covered, total)}</span> من {installmentsPhrase(total)}</span>}</>}
      </p>
    </div>
  );
}

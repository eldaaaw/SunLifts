// يُستخدم في الواجهة (للمعاينة) وفي الخادم (المرجع الوحيد المعتمد للأرقام).
export type LineLike = { quantity: number; unitPrice: number };

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** عرض السعر يعرض الضريبة لكل سطر: الإجمالي | مقدار الضريبة | المجموع شامل الضريبة */
export function lineAmounts(item: LineLike, vatRate: number) {
  const total = round2((item.quantity || 0) * (item.unitPrice || 0));
  const tax = round2((total * (vatRate || 0)) / 100);
  return { total, tax, withVat: round2(total + tax) };
}

/**
 * إجماليات عرض السعر. gross = مجموع البنود قبل الخصم، subtotal = الصافي بعد الخصم (وهو ما يُخزَّن ويُحتسب في اللوحة).
 * بلا خصم: الضريبة مجموع ضريبة كل سطر كما كانت (فلا تتغير أرقام العروض القائمة بفروق التقريب).
 * بخصم (مبلغ لا نسبة): الضريبة على الصافي بعد الخصم، والخصم لا يتجاوز الإجمالي.
 */
export function computeTotals(items: LineLike[], vatRate: number, discount?: number | null) {
  let gross = 0, lineVat = 0;
  for (const it of items) { const l = lineAmounts(it, vatRate); gross += l.total; lineVat += l.tax; }
  gross = round2(gross);
  const d = round2(Math.min(Math.max(Number(discount) || 0, 0), gross));
  const subtotal = round2(gross - d);
  const vatAmount = d > 0 ? round2((subtotal * (vatRate || 0)) / 100) : round2(lineVat);
  return { gross, discount: d, subtotal, vatAmount, total: round2(subtotal + vatAmount) };
}

/** العقد: قيمة المصعد × عدد المصاعد، "غير شامل الضريبة" كما في نص العقد */
export function contractTotals(meta: { elevatorsCount?: number; pricePerElevator?: number }) {
  const subtotal = round2((meta.elevatorsCount || 0) * (meta.pricePerElevator || 0));
  return { subtotal, vatAmount: 0, total: subtotal };
}

/** عرض الأرقام المالية كما في عرض السعر: 1,200.00 */
export const money = (n: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

/**
 * الربح (قبل الضريبة): سعر البيع − التكلفة. البند بلا تكلفة مُدخلة (unitCost غير معرَّف) لا يُحتسب في الربح
 * (وإلا عُدّ تكلفته صفراً فتضخم الربح)، ويُعدّ في unknown. الأرقام قبل ضريبة القيمة المضافة (بيع وشراء).
 */
export type CostLine = { quantity: number; unitPrice: number; unitCost?: number | null };
export function lineProfit(it: CostLine) {
  const sale = round2((it.quantity || 0) * (it.unitPrice || 0));
  if (it.unitCost == null || Number.isNaN(it.unitCost)) return { sale, cost: null as number | null, profit: null as number | null, margin: null as number | null };
  const cost = round2((it.quantity || 0) * it.unitCost);
  const profit = round2(sale - cost);
  return { sale, cost, profit, margin: sale > 0 ? profit / sale : null };
}
/** الخصم يُوزَّع على البنود بنسبة قيمتها، فينقص بيع البنود المعروفة التكلفة بالنسبة نفسها (البيع والربح بعد الخصم) */
export function profitTotals(items: CostLine[], discount?: number | null) {
  let sale = 0, knownSale = 0, knownCost = 0, unknown = 0;
  for (const it of items) {
    const l = lineProfit(it); sale += l.sale;
    if (l.cost == null) unknown++; else { knownSale += l.sale; knownCost += l.cost; }
  }
  const d = Math.min(Math.max(Number(discount) || 0, 0), sale);
  const factor = sale > 0 ? (sale - d) / sale : 1;
  knownSale = round2(knownSale * factor);
  const profit = round2(knownSale - knownCost);
  return { sale: round2(sale - d), knownSale, cost: round2(knownCost), profit, margin: knownSale > 0 ? profit / knownSale : null, unknown };
}

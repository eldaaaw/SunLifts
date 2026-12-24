import type { DocumentData } from "./types";
import { sectionTitles } from "./quote-sections";
import { computeTotals, contractTotals, money } from "./totals";
import { slashDate } from "./dates";

/** تغيير واحد بين مراجعتين، بصياغة تُعرض للمستخدم مباشرة */
export type Change = {
  type: "field" | "added" | "removed" | "modified";
  label: string;
  from?: string;
  to?: string;
  detail?: string;
};

const show = (v: unknown) => (v === undefined || v === null || v === "" ? "—" : String(v));
const excerpt = (s: string, n = 70) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };

type Getter = (d: DocumentData) => unknown;
const FIELDS: { label: string; get: Getter; fmt?: (v: unknown) => string; long?: boolean }[] = [
  { label: "العنوان", get: (d) => d.title },
  { label: "اسم العميل", get: (d) => d.client.name },
  { label: "المالك", get: (d) => (d.meta.hasOwner ? d.meta.ownerName : undefined) },
  { label: "جوال العميل", get: (d) => d.client.phone },
  { label: "عنوان العميل", get: (d) => d.client.address },
  { label: "موقع المبنى", get: (d) => d.projectLocation },
  { label: "رقم العقد القديم", get: (d) => d.legacyContractNumber },
  { label: "اسم الفندق / الاسم الداخلي", get: (d) => d.internalName },
  { label: "إظهار اسم المبنى في العقد", get: (d) => (d.docType === "contract" ? (d.meta.showBuildingName ? "نعم" : "لا") : undefined) },
  { label: "رقم الترخيص السياحي", get: (d) => d.meta.tourismLicense },
  { label: "اسم الحارس", get: (d) => d.meta.guardName },
  { label: "جوال الحارس", get: (d) => d.meta.guardPhone },
  { label: "تاريخ الإصدار", get: (d) => d.issueDate, fmt: (v) => slashDate(String(v ?? "")) || "—" },
  { label: "الوصف تحت العنوان", get: (d) => d.meta.subtitle },
  { label: "انه في يوم", get: (d) => d.meta.agreementDay },
  { label: "عدد المصاعد", get: (d) => d.meta.elevatorsCount },
  { label: "نوع المصعد", get: (d) => d.meta.elevatorType },
  { label: "عدد الوقفات", get: (d) => d.meta.stops },
  { label: "نوع الأبواب", get: (d) => d.meta.doorType },
  { label: "حجم الأبواب", get: (d) => d.meta.doorSize },
  { label: "الحمولة", get: (d) => d.meta.capacity },
  { label: "بداية العقد", get: (d) => d.meta.startDate, fmt: (v) => slashDate(String(v ?? "")) || "—" },
  { label: "نهاية العقد", get: (d) => d.meta.endDate, fmt: (v) => slashDate(String(v ?? "")) || "—" },
  { label: "قيمة المصعد الواحد", get: (d) => d.meta.pricePerElevator },
  { label: "نسبة الضريبة", get: (d) => (d.docType === "quote" ? d.vatRate : undefined), fmt: (v) => `${v}%` },
  { label: "الخصم", get: (d) => (d.docType === "quote" && d.meta.discount ? d.meta.discount : undefined), fmt: (v) => money(Number(v)) },
  { label: "الملاحظات", get: (d) => d.meta.notes, long: true },
];

const totalOf = (d: DocumentData) =>
  d.docType === "contract" ? contractTotals(d.meta).subtotal : computeTotals(d.items, d.vatRate, d.meta.discount).total;

/**
 * يقارن تسلسلين نصيين (LCS) ويعيد: حُذف / أُضيف / عُدّل.
 * عنصر محذوف يقابله مضاف في الموضع نفسه يُعدّ "عُدّل" لا حذفاً وإضافة.
 */
function diffSeq(a: string[], b: string[]) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);

  const res: { type: "removed" | "added" | "modified"; ai?: number; bi?: number }[] = [];
  let dels: number[] = [], adds: number[] = [];
  const flush = () => {
    const k = Math.min(dels.length, adds.length);
    for (let x = 0; x < k; x++) res.push({ type: "modified", ai: dels[x], bi: adds[x] });
    dels.slice(k).forEach((ai) => res.push({ type: "removed", ai }));
    adds.slice(k).forEach((bi) => res.push({ type: "added", bi }));
    dels = []; adds = [];
  };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { flush(); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) dels.push(i++);
    else adds.push(j++);
  }
  while (i < n) dels.push(i++);
  while (j < m) adds.push(j++);
  flush();
  return res;
}

export function diffRevisions(prev: DocumentData, next: DocumentData): Change[] {
  const changes: Change[] = [];

  // 1) الحقول
  for (const f of FIELDS) {
    const a = f.get(prev), b = f.get(next);
    if (show(a) === show(b)) continue;
    const fmt = f.fmt ?? show;
    changes.push(f.long ? { type: "field", label: f.label, detail: "عُدّلت" }
      : { type: "field", label: f.label, from: a == null || a === "" ? "—" : fmt(a), to: b == null || b === "" ? "—" : fmt(b) });
  }

  // 2) الإجمالي
  const ta = totalOf(prev), tb = totalOf(next);
  if (ta !== tb) changes.push({ type: "field", label: next.docType === "contract" ? "إجمالي العقد" : "الإجمالي شامل الضريبة", from: money(ta), to: money(tb) });

  // 3) بنود العقد
  const sig = (c: DocumentData["clauses"][number]) => JSON.stringify([c.kind, c.body, c.rows ?? null, c.groups ?? null]);
  for (const op of diffSeq(prev.clauses.map(sig), next.clauses.map(sig))) {
    if (op.type === "removed") changes.push({ type: "removed", label: `حُذف البند ${op.ai! + 1}`, detail: excerpt(prev.clauses[op.ai!].body) });
    else if (op.type === "added") changes.push({ type: "added", label: `أُضيف البند ${op.bi! + 1}`, detail: excerpt(next.clauses[op.bi!].body) });
    else {
      const o = prev.clauses[op.ai!], n = next.clauses[op.bi!];
      const listOnly = o.body === n.body;
      changes.push({ type: "modified", label: `عُدّل البند ${op.bi! + 1}`, detail: listOnly ? (n.kind === "specs" ? "تغيّرت المواصفات" : "تغيّرت القائمة") : excerpt(n.body) });
    }
  }

  // 4) أصناف عرض السعر
  const isig = (it: DocumentData["items"][number]) => JSON.stringify([it.description, it.unit, it.quantity, it.unitPrice]);
  for (const op of diffSeq(prev.items.map(isig), next.items.map(isig))) {
    if (op.type === "removed") changes.push({ type: "removed", label: `حُذف الصنف ${op.ai! + 1}`, detail: excerpt(prev.items[op.ai!].description) });
    else if (op.type === "added") changes.push({ type: "added", label: `أُضيف الصنف ${op.bi! + 1}`, detail: excerpt(next.items[op.bi!].description) });
    else {
      const o = prev.items[op.ai!], n = next.items[op.bi!];
      const parts: string[] = [];
      if (o.description !== n.description) parts.push("تغيّر الوصف");
      if (o.unit !== n.unit) parts.push(`الوحدة ${o.unit} ← ${n.unit}`);
      if (o.quantity !== n.quantity) parts.push(`الكمية ${o.quantity} ← ${n.quantity}`);
      if (o.unitPrice !== n.unitPrice) parts.push(`السعر ${money(o.unitPrice)} ← ${money(n.unitPrice)}`);
      changes.push({ type: "modified", label: `عُدّل الصنف ${op.bi! + 1}`, detail: parts.join("، ") });
    }
  }
  // مراحل الأصناف (عناوينها بترتيبها): تغيير اسم مرحلة أو تقسيمها لا يُعدّ تعديلاً في كل صنف تحتها
  const [ps, ns] = [sectionTitles(prev.items), sectionTitles(next.items)];
  if (JSON.stringify(ps) !== JSON.stringify(ns))
    changes.push({ type: "modified", label: "تغيّرت مراحل الأصناف", detail: ns.length ? excerpt(ns.join(" · ")) : "أُزيلت المراحل" });
  return changes;
}

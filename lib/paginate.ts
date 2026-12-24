/**
 * تقسيم الوثيقة إلى صفحات A4 (خوارزمية طمّاعة greedy، بدون DOM فتُختبر وحدها).
 *
 * المدخل: عناصر مقيسة بالبكسل بعد رسمها خارج الشاشة. المخرج: أي العناصر في أي صفحة.
 *  - block : عنصر لا ينقسم (فقرة، جدول توقيع، مجموعة قائمة فحص ...)
 *  - table : جدول يُقسَّم بين الصفحات صفاً صفاً، ويتكرر رأسه في كل صفحة،
 *            وآخر `tailRows` صفوف (الإجماليات) تبقى مع آخر صف بيانات.
 *  - keepWithNext : العنصر لا يُترك وحيداً في آخر صفحة؛ يلتصق بما بعده (العنوان مع أول فقرة).
 *    وفي الجدول: keepWithNext أرقام صفوف تلتصق بالصف بعدها (عنوان مرحلة مع أول صنف فيها).
 * المعاينة والـ PDF يستخدمان هذه الدالة نفسها، فيتطابق تقسيم الصفحات بالضرورة.
 */
export type Measure =
  | { kind: "block"; h: number; keepWithNext?: boolean }
  | { kind: "table"; headH: number; rows: number[]; tailRows: number; keepWithNext?: number[] };

/** مدخل في صفحة: عنصر كامل، أو مجال صفوف [from, to) من جدول */
export type Entry = { i: number; from?: number; to?: number };
export type Page = Entry[];

type Group = { from: number; to: number; h: number };

/** وحدات وضع الصفوف: كل صف وحده (والصف الملتصق مع ما بعده)، إلا آخر صف بيانات مع صفوف الإجماليات فوحدة واحدة */
function rowGroups(m: Extract<Measure, { kind: "table" }>): Group[] {
  const n = m.rows.length;
  if (n === 0) return [];
  const tailStart = Math.max(0, n - m.tailRows - 1);
  const keep = new Set(m.keepWithNext ?? []);
  const sum = (from: number, to: number) => m.rows.slice(from, to).reduce((a, b) => a + b, 0);
  const groups: Group[] = [];
  for (let r = 0; r < tailStart;) {
    let to = r + 1;
    while (keep.has(to - 1) && to < tailStart) to++;
    groups.push({ from: r, to, h: sum(r, to) });
    r = to;
  }
  // صف ملتصق قبل الإجماليات مباشرة: يلحق بها
  const tailFrom = groups.length && keep.has(groups[groups.length - 1].to - 1) ? groups.pop()!.from : tailStart;
  groups.push({ from: tailFrom, to: n, h: sum(tailFrom, n) });
  return groups;
}

/** ارتفاع أول قطعة من العنصر (ما يلزم ليبدأ العنصر في الصفحة) */
function firstPiece(m: Measure): number {
  if (m.kind === "block") return m.h;
  const g = rowGroups(m);
  return m.headH + (g[0]?.h ?? 0);
}

export function paginate(items: Measure[], bodyH: number, tolerance = 0.5): Page[] {
  const pages: Page[] = [[]];
  let used = 0;
  const cur = () => pages[pages.length - 1];
  const newPage = () => { pages.push([]); used = 0; };
  const fits = (x: number) => used + x <= bodyH + tolerance;

  for (let i = 0; i < items.length; i++) {
    const m = items[i];

    // سلسلة keepWithNext: نحسب ما يلزم لبدء هذا العنصر مع ما يلتصق به
    let need = 0;
    for (let j = i; j < items.length; j++) {
      const mj = items[j];
      const last = j === items.length - 1 || mj.kind === "table" || !mj.keepWithNext;
      need += last ? firstPiece(mj) : (mj as Extract<Measure, { kind: "block" }>).h;
      if (last) break;
    }
    if (used > 0 && !fits(need)) newPage();       // وإن لم تتسع حتى في صفحة فارغة نضعها كما هي

    if (m.kind === "block") {
      cur().push({ i });
      used += m.h;
      continue;
    }

    let entry: Entry | null = null;                // قطعة هذا الجدول في الصفحة الحالية
    for (const g of rowGroups(m)) {
      const extra = g.h + (entry ? 0 : m.headH);
      if (used > 0 && !fits(extra)) { newPage(); entry = null; }
      if (!entry) { entry = { i, from: g.from, to: g.from }; cur().push(entry); used += m.headH; }
      entry.to = g.to;
      used += g.h;
    }
  }

  // لا نُبقي صفحة أخيرة فارغة (إلا إن كانت الوثيقة كلها فارغة)
  if (pages.length > 1 && pages[pages.length - 1].length === 0) pages.pop();
  return pages;
}

/** مقارنة نتيجتين (لتفادي إعادة الرسم بلا تغيير) */
export const samePages = (a: Page[] | null, b: Page[]) => !!a && JSON.stringify(a) === JSON.stringify(b);

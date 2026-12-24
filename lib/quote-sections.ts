/**
 * مراحل أصناف عرض السعر (آمنة للمتصفح): المرحلة اسمٌ على الصنف (section)، والأصناف المتتالية بالاسم نفسه
 * تُرسم تحت عنوان واحد. يستعملها المحرر والـ PDF (العميل والنسخة الداخلية) فيتطابق التقسيم في كل مكان.
 *  - عنوان قبل كل صنف تختلف مرحلته عن الصنف السابق.
 *  - صنف بلا مرحلة بعد مرحلة: عنوان «بنود أخرى» (فلا يبدو جزءاً من المرحلة قبله). وفي أول العرض بلا عنوان.
 */
export const OTHER_SECTION = "بنود أخرى";
export const sectionOf = (it: { section?: string | null }) => it.section?.trim() || "";

export type SectionRow<T> = { kind: "header"; title: string; other: boolean; start: number; end: number } | { kind: "item"; item: T; i: number };

export function withSections<T extends { section?: string | null }>(items: T[]): SectionRow<T>[] {
  const out: SectionRow<T>[] = [];
  let header: Extract<SectionRow<T>, { kind: "header" }> | null = null;
  items.forEach((item, i) => {
    const s = sectionOf(item);
    if (i > 0 ? s !== sectionOf(items[i - 1]) : s !== "") {
      header = { kind: "header", title: s || OTHER_SECTION, other: !s, start: i, end: i };
      out.push(header);
    }
    if (header) header.end = i;
    out.push({ kind: "item", item, i });
  });
  return out;
}

/** عناوين المراحل بترتيبها (لمقارنة المراجعات) */
export const sectionTitles = (items: { section?: string | null }[]) =>
  withSections(items).flatMap((r) => (r.kind === "header" && !r.other ? [r.title] : []));

import type { Clause } from "./schemas";

type Rows = NonNullable<Clause["rows"]>;
type Groups = NonNullable<Clause["groups"]>;

/* تحرير القوائم كنص عادي (أسهل للمستخدم من عشرات الحقول) ------------------- */

/** مواصفات: كل سطر "الوصف : القيمة" */
export const specsToText = (rows: Rows = []) => rows.map((r) => `${r.label} : ${r.value}`).join("\n");
export function textToSpecs(text: string): Rows {
  return text.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const k = l.indexOf(":");
    return k < 0 ? { label: l, value: "" } : { label: l.slice(0, k).trim(), value: l.slice(k + 1).trim() };
  });
}

/** قوائم الفحص: سطر يبدأ بـ • عنوان مجموعة، وما بعده بنودها */
export const groupsToText = (groups: Groups = []) =>
  groups.map((g) => [`• ${g.title}`, ...g.items].join("\n")).join("\n");
export function textToGroups(text: string): Groups {
  const groups: Groups = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("•")) groups.push({ title: line.replace(/^•\s*/, ""), items: [] });
    else if (groups.length) groups[groups.length - 1].items.push(line);
    else groups.push({ title: "", items: [line] });
  }
  return groups;
}

/** سنة عقدية كاملة: 2026-09-10 => 2027-09-09 */
export function contractEnd(start: string): string {
  if (!start) return "";
  const d = new Date(`${start}T12:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

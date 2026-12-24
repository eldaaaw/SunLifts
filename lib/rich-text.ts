// تنسيق خفيف لملاحظات عرض السعر، يُخزَّن نصاً عادياً (لا HTML) فلا يمرّ أي وسم من المحرر أو اللصق إلى الوثيقة.
//   **غامق**   [i]مائل[/i]   [u]تحته خط[/u]   [c=red]ملوّن[/c]
// «**» صيغة الملاحظات القديمة وتبقى كما هي. يستعمله المحرر (للعرض والحفظ) وورقة الوثيقة (المعاينة وPDF).

export const RICH_COLORS = { red: "#B91C1C", blue: "#0284C7", green: "#15803D" } as const;
export type RichColor = keyof typeof RICH_COLORS;
export type RichNode = string | { tag: "b" | "i" | "u"; children: RichNode[] } | { tag: "c"; color: RichColor; children: RichNode[] };
type Open = { tag: "b" | "i" | "u" | "c"; color?: RichColor; raw: string; children: RichNode[] };

const TOKEN = /(\*\*|\[i\]|\[\/i\]|\[u\]|\[\/u\]|\[c=(?:red|blue|green)\]|\[\/c\])/g;
const isColor = (v: string): v is RichColor => v in RICH_COLORS;
const COLOR_OPEN = /^\[c=(red|blue|green)\]$/;

/** يحلل النص إلى عُقد. الوسم المفتوح بلا إغلاق يبقى نصاً كما كُتب، والإغلاق بلا فتح (من تداخل غير مرتب) يُسقط */
export function parseRich(text: string): RichNode[] {
  const root: RichNode[] = [];
  const stack: Open[] = [];
  const out = () => (stack.length ? stack[stack.length - 1].children : root);
  // أقرب وسم مفتوح من النوع نفسه (المتداخل من النوع نفسه يُغلق الأحدث أولاً)
  const lastOpen = (tag: Open["tag"]) => { for (let k = stack.length - 1; k >= 0; k--) if (stack[k].tag === tag) return k; return -1; };
  const close = (idx: number) => {
    // يغلق حتى الوسم المطلوب؛ ما فوقه يُغلق معه (التداخل غير المرتب يُصحَّح)
    while (stack.length > idx) {
      const o = stack.pop()!;
      const node: RichNode = o.tag === "c" ? { tag: "c", color: o.color!, children: o.children } : { tag: o.tag, children: o.children };
      out().push(node);
    }
  };
  for (const part of text.split(TOKEN)) {
    if (!part) continue;
    const opener = part === "**" ? "b" : part === "[i]" ? "i" : part === "[u]" ? "u" : COLOR_OPEN.test(part) ? "c" : null;
    const closer = part === "[/i]" ? "i" : part === "[/u]" ? "u" : part === "[/c]" ? "c" : null;
    if (part === "**") {
      const idx = lastOpen("b");
      if (idx >= 0) { close(idx); continue; }
    }
    if (closer) {
      const idx = lastOpen(closer);
      if (idx >= 0) close(idx);
      continue;
    }
    if (opener) {
      const color = part.slice(3, -1);
      stack.push({ tag: opener, color: opener === "c" && isColor(color) ? color : undefined, raw: part, children: [] });
      continue;
    }
    out().push(part);
  }
  // ما بقي مفتوحاً يعود نصاً حرفياً بمحتواه
  while (stack.length) {
    const o = stack.pop()!;
    out().push(o.raw, ...o.children);
  }
  return root;
}

/** هل في النص تنسيق؟ (الملاحظات بلا تنسيق تُطبع كما كانت: غامقة كلها) */
export const hasRich = (text: string) => /\*\*|\[(?:i|u|c=(?:red|blue|green))\]/.test(text);

/** نص بلا تنسيق (للبحث أو الطول) */
export const plainRich = (text: string): string => {
  const walk = (n: RichNode[]): string => n.map((x) => (typeof x === "string" ? x : walk(x.children))).join("");
  return walk(parseRich(text));
};

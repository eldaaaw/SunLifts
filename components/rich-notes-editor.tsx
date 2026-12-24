"use client";

import { useEffect, useRef, useState } from "react";
import { Bold, Italic, Underline } from "lucide-react";
import { parseRich, RICH_COLORS, type RichColor, type RichNode } from "@/lib/rich-text";

/* محرر ملاحظات بتنسيق مرئي (WYSIWYG): غامق، مائل، تحته خط، ولون من ثلاثة.
   يحفظ نصاً عادياً بصيغة lib/rich-text.ts (لا HTML)، فاللصق والتنسيق الغريب لا يصلان إلى الوثيقة. */

const COLOR_LABEL: Record<RichColor, string> = { red: "أحمر", blue: "أزرق", green: "أخضر" };

/** عُقد التنسيق => DOM (بلا innerHTML: كل نص يُضاف عقدة نصية) */
function build(nodes: RichNode[]): Node[] {
  return nodes.flatMap((n): Node[] => {
    if (typeof n === "string") {
      return n.split("\n").flatMap((line, i) => (i ? [document.createElement("br"), document.createTextNode(line)] : [document.createTextNode(line)]));
    }
    const el = document.createElement(n.tag === "c" ? "font" : n.tag);
    if (n.tag === "c") el.setAttribute("color", RICH_COLORS[n.color]);
    el.append(...build(n.children));
    return [el];
  });
}

const hex = (c: string) => {
  const m = c.match(/rgb\((\d+),\s*(\d+),\s*(\d+)/);
  return (m ? `#${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, "0")).join("")}` : c).toLowerCase();
};
const paletteOf = (c: string | null): RichColor | null => {
  if (!c) return null;
  const h = hex(c);
  return (Object.keys(RICH_COLORS) as RichColor[]).find((k) => RICH_COLORS[k].toLowerCase() === h) ?? null;
};

type Ctx = { b: boolean; i: boolean; u: boolean; c: RichColor | null };
const BLOCK = /^(DIV|P|LI|H\d)$/;

/** DOM المحرر => نص بالصيغة. يُعرف التنسيق من الوسم أو من style (المتصفحات تختلف)، وكل ما عداه نص */
function serialize(node: Node, ctx: Ctx): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replace(/ /g, " ");
  if (!(node instanceof HTMLElement)) return "";
  if (node.tagName === "BR") return "\n";
  const st = node.style, tag = node.tagName;
  const b = !ctx.b && (/^(B|STRONG)$/.test(tag) || st.fontWeight === "bold" || Number(st.fontWeight) >= 600);
  const i = !ctx.i && (/^(I|EM)$/.test(tag) || st.fontStyle === "italic");
  const u = !ctx.u && (tag === "U" || /underline/.test(`${st.textDecorationLine} ${st.textDecoration}`));
  const raw = tag === "FONT" ? node.getAttribute("color") : st.color || null;
  const c = raw ? paletteOf(raw) : ctx.c;          // لون خارج اللوحة (مثل الأسود) يُلغي اللون الموروث
  const next: Ctx = { b: ctx.b || b, i: ctx.i || i, u: ctx.u || u, c };
  let inner = "";
  for (const child of node.childNodes) {
    // سطر جديد قبل كل كتلة (div/p) لا تبدأ سطراً أصلاً
    if (child instanceof HTMLElement && BLOCK.test(child.tagName) && inner && !inner.endsWith("\n")) inner += "\n";
    inner += serialize(child, next);
  }
  if (!inner.trim()) return inner;
  if (u) inner = `[u]${inner}[/u]`;
  if (i) inner = `[i]${inner}[/i]`;
  if (b) inner = `**${inner}**`;
  if (c !== ctx.c && c) inner = `[c=${c}]${inner}[/c]`;
  return inner;
}

export function RichNotesEditor({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<string | null>(null);   // آخر قيمة أرسلها المحرر: لا يُعاد بناء المحتوى بسببها (يحفظ موضع المؤشر)
  const [active, setActive] = useState({ bold: false, italic: false, underline: false });
  const [colorOpen, setColorOpen] = useState(false);
  const [color, setColor] = useState<RichColor | null>(null);

  // بناء المحتوى أول مرة، أو إن تغيّرت القيمة من خارج المحرر (مثل إعادة ضبط النموذج)
  useEffect(() => {
    const el = ref.current;
    if (!el || value === last.current) return;
    el.replaceChildren(...build(parseRich(value)));
    last.current = value;
  }, [value]);

  // حالة الأزرار تتبع موضع المؤشر داخل المحرر
  useEffect(() => {
    const sync = () => {
      const sel = document.getSelection();
      if (!ref.current || !sel?.anchorNode || !ref.current.contains(sel.anchorNode)) return;
      setActive({ bold: document.queryCommandState("bold"), italic: document.queryCommandState("italic"), underline: document.queryCommandState("underline") });
      const v = document.queryCommandValue("foreColor");
      setColor(paletteOf(String(v)));
    };
    document.addEventListener("selectionchange", sync);
    return () => document.removeEventListener("selectionchange", sync);
  }, []);

  const emit = () => {
    if (!ref.current) return;
    const v = serialize(ref.current, { b: false, i: false, u: false, c: null }).replace(/\n+$/, "");
    last.current = v;
    onChange(v);
  };
  const exec = (cmd: string, arg?: string) => {
    ref.current?.focus();
    document.execCommand("styleWithCSS", false, "false");
    document.execCommand(cmd, false, arg);
    emit();
  };

  const btn = (on: boolean) =>
    `flex size-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-secondary hover:text-foreground ${on ? "bg-secondary text-foreground" : "text-muted-foreground"}`;
  // الضغط على الأزرار لا يأخذ التركيز من المحرر فيبقى التحديد كما هو
  const keep = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div className="overflow-hidden rounded-xl bg-secondary/30 focus-within:ring-2 focus-within:ring-primary/30">
      <div role="toolbar" aria-label="تنسيق الملاحظات" className="flex items-center gap-1 rounded-t-xl border-b border-border/50 bg-secondary/50 p-2">
        <button type="button" onMouseDown={keep} onClick={() => exec("bold")} aria-label="غامق" aria-pressed={active.bold} title="غامق (⌘B)" className={btn(active.bold)}><Bold aria-hidden="true" className="size-4" strokeWidth={2.25} /></button>
        <button type="button" onMouseDown={keep} onClick={() => exec("italic")} aria-label="مائل" aria-pressed={active.italic} title="مائل (⌘I)" className={btn(active.italic)}><Italic aria-hidden="true" className="size-4" /></button>
        <button type="button" onMouseDown={keep} onClick={() => exec("underline")} aria-label="تحته خط" aria-pressed={active.underline} title="تحته خط (⌘U)" className={btn(active.underline)}><Underline aria-hidden="true" className="size-4" /></button>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-border/70" />
        <div className="relative">
          <button type="button" onMouseDown={keep} onClick={() => setColorOpen((o) => !o)} aria-label="لون النص" aria-haspopup="true" aria-expanded={colorOpen} title="لون النص" className={btn(colorOpen)}>
            <span className="flex flex-col items-center leading-none">
              <span className="text-[13px] font-bold">A</span>
              <span aria-hidden="true" className="mt-0.5 h-[3px] w-4 rounded-full" style={{ backgroundColor: color ? RICH_COLORS[color] : "currentColor" }} />
            </span>
          </button>
          {colorOpen && (
            <div role="menu" aria-label="لون النص" className="absolute top-full start-0 z-20 mt-1.5 flex items-center gap-1.5 rounded-xl bg-white p-2 shadow-lg ring-1 ring-black/10">
              <button type="button" role="menuitem" onMouseDown={keep} onClick={() => { exec("foreColor", "#000000"); setColorOpen(false); }} aria-label="بلا لون"
                className="flex size-7 cursor-pointer items-center justify-center rounded-full ring-1 ring-black/15 hover:scale-110 motion-reduce:hover:scale-100">
                <span aria-hidden="true" className="size-4 rounded-full bg-[#1b1f23]" />
              </button>
              {(Object.keys(RICH_COLORS) as RichColor[]).map((k) => (
                <button key={k} type="button" role="menuitem" onMouseDown={keep} onClick={() => { exec("foreColor", RICH_COLORS[k]); setColorOpen(false); }} aria-label={COLOR_LABEL[k]}
                  className={`flex size-7 cursor-pointer items-center justify-center rounded-full hover:scale-110 motion-reduce:hover:scale-100 ${color === k ? "ring-2 ring-offset-1 ring-black/30" : ""}`}>
                  <span aria-hidden="true" className="size-5 rounded-full" style={{ backgroundColor: RICH_COLORS[k] }} />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div ref={ref} role="textbox" aria-multiline="true" aria-label={label} contentEditable suppressContentEditableWarning dir="rtl"
        onInput={emit}
        onBlur={() => setColorOpen(false)}
        // اللصق نص عادي فقط: لا ينتقل تنسيق المواقع أو Word
        onPaste={(e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); }}
        className="min-h-[120px] resize-y overflow-auto rounded-b-xl px-3.5 py-3 text-right text-base leading-7 whitespace-pre-wrap outline-none" />
    </div>
  );
}

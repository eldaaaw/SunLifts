"use client";
import { Library, Minus, Plus, Settings, X } from "lucide-react";
import { useMemo, useState } from "react";
import { SearchBar } from "@/components/ui/search-bar";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { searchItems } from "@/lib/arabic-search";
import { money } from "@/lib/totals";

type Item = { id: string; description: string; unit: string; unitPrice: number; unitCost: number | null; category: string };
type Line = { description?: string; unit?: string; quantity?: number };

/** سطر العرض المنسوخ من بند المكتبة: الوصف والوحدة نفسهما (يبقى صحيحاً بعد إعادة فتح المسودة) */
const lineOf = (lines: Line[], it: Item) => lines.findIndex((l) => (l.description ?? "").trim() === it.description.trim() && (l.unit ?? "") === it.unit);
const qtyText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ""));

/**
 * اختيار بنود جاهزة من المكتبة داخل عرض السعر، بتدفق متواصل: النافذة تبقى مفتوحة بعد الإضافة،
 * والبند المضاف يتحول زره إلى عدّاد كمية (− 2 +) يحدّث النموذج فوراً؛ الإنقاص إلى صفر يحذف السطر.
 * البند يُنسخ (وصف + وحدة + سعر) ويبقى قابلاً للتعديل الحر في العرض.
 */
export function CatalogPicker({ items, lines, onAdd, onQuantity }: {
  items: Item[]; lines: Line[];
  onAdd: (i: Item) => void;
  /** كمية سطر العرض رقم index؛ 0 = حذفه */
  onQuantity: (index: number, quantity: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [said, setSaid] = useState("");   // إعلان لقارئات الشاشة عند الإضافة/التغيير
  const inQuote = items.filter((it) => lineOf(lines, it) >= 0).length;
  const list = useMemo(() => (q.trim() ? searchItems(items, q, (i) => [i.description, i.category], 30) : items.slice(0, 30)), [items, q]);

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(""); }}>
      <DialogTrigger asChild>
        <button type="button" className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-secondary/40 px-4 text-sm font-medium text-primary transition-colors hover:bg-secondary/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
          <Library aria-hidden="true" className="size-4" />إضافة من المكتبة
        </button>
      </DialogTrigger>
      <DialogContent dir="rtl" placement="center" showCloseButton={false} overlayClassName="bg-black/40 backdrop-blur-sm"
        className="flex max-h-[80dvh] w-full flex-col gap-0 overflow-hidden rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-xl">
        <DialogTitle className="sr-only">مكتبة البنود</DialogTitle>
        <DialogDescription className="sr-only">ابحث واختر بنداً لإضافته إلى عرض السعر.</DialogDescription>

        {/* الرأس: البحث ثم الإغلاق في النهاية (يسار) */}
        <div className="flex items-center justify-between gap-3 border-b border-border/40 p-4">
          <SearchBar autoFocus label="بحث في المكتبة" placeholder="ابحث في المكتبة…" value={q} onChange={setQ} />
          <DialogClose asChild>
            <button type="button" aria-label="إغلاق"
              className="relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-secondary/50 text-foreground/70 transition-colors after:absolute after:-inset-1.5 after:content-[''] hover:bg-secondary hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              <X aria-hidden="true" className="size-4" />
            </button>
          </DialogClose>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {items.length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-muted-foreground">المكتبة فارغة. <a href="/catalog" className="font-medium text-primary hover:underline">أضف بنوداً</a></p>
          ) : list.length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-muted-foreground">لا توجد بنود مطابقة.</p>
          ) : (
            <ul>
              {list.map((i) => {
                const profit = i.unitCost == null ? null : i.unitPrice - i.unitCost;
                const idx = lineOf(lines, i);
                const qty = idx >= 0 ? Number(lines[idx].quantity) || 0 : 0;
                const add = () => { onAdd(i); setSaid(`أُضيف: ${i.description}`); };
                const setQty = (n: number) => { onQuantity(idx, n); setSaid(n > 0 ? `${i.description}: الكمية ${qtyText(n)}` : `حُذف: ${i.description}`); };
                return (
                  // الصف كله يضيف البند بالنقر (إن لم يكن مضافاً)، والتحكم الفعلي زر + أو عدّاد الكمية في نهايته
                  <li key={i.id} onClick={() => { if (idx < 0) add(); }}
                    className={`flex items-center justify-between gap-4 border-b border-border/40 p-4 transition-colors last:border-0 ${idx < 0 ? "cursor-pointer hover:bg-muted/50" : "bg-primary/[0.04]"}`}>
                    {/* هوية البند */}
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="line-clamp-2 text-sm font-bold text-foreground">{i.description}</span>
                      <span className="text-xs text-muted-foreground">{i.unit}{i.category && <> • {i.category}</>}</span>
                    </span>
                    {/* الأرقام في عمود ثابت: البيع بارز، والشراء والربح تحته بخط أصغر */}
                    <span className="flex w-32 shrink-0 flex-col items-end gap-0.5">
                      <span className="text-sm font-semibold tabular-nums text-foreground"><bdi dir="ltr">{money(i.unitPrice)}</bdi> <span className="text-xs font-normal text-muted-foreground">⃁</span></span>
                      {profit !== null && (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          شراء <bdi dir="ltr">{money(i.unitCost!)}</bdi> · ربح <bdi dir="ltr" className={profit < 0 ? "text-red-600" : ""}>{money(profit)}</bdi>
                        </span>
                      )}
                    </span>
                    {/* عرض ثابت للتحكم فلا تتحرك الأعمدة عند تحوّل + إلى عدّاد */}
                    <span className="flex w-[6.5rem] shrink-0 justify-end" onClick={(e) => e.stopPropagation()}>
                      {idx < 0 ? (
                        <button type="button" onClick={add} aria-label={`إضافة: ${i.description}`}
                          className="flex size-8 cursor-pointer items-center justify-center rounded-full border border-primary/30 text-primary transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                          <Plus aria-hidden="true" className="size-4" />
                        </button>
                      ) : (
                        <span role="group" aria-label={`كمية ${i.description}`} className="flex h-8 items-center gap-3 rounded-full bg-secondary/40 px-2">
                          {/* الإنقاص في البداية (يمين) والزيادة في النهاية؛ الإنقاص من 1 يحذف السطر */}
                          <button type="button" onClick={() => setQty(Math.max(0, qty - 1))} aria-label={qty <= 1 ? `حذف ${i.description} من العرض` : `إنقاص كمية ${i.description}`}
                            className="flex size-6 cursor-pointer items-center justify-center rounded-full text-foreground/70 transition-colors hover:bg-white hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                            <Minus aria-hidden="true" className="size-3.5" />
                          </button>
                          <span className="min-w-5 text-center text-sm font-semibold tabular-nums" aria-live="off">{qtyText(qty)}</span>
                          <button type="button" onClick={() => setQty(qty + 1)} aria-label={`زيادة كمية ${i.description}`}
                            className="flex size-6 cursor-pointer items-center justify-center rounded-full text-primary transition-colors hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                            <Plus aria-hidden="true" className="size-3.5" />
                          </button>
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border/40 bg-secondary/10 p-4">
          <p className="text-sm text-muted-foreground">{inQuote === 0 ? "اختر بنوداً لإضافتها" : `${inQuote === 1 ? "بند واحد" : inQuote === 2 ? "بندان" : `${inQuote} ${inQuote <= 10 ? "بنود" : "بنداً"}`} من المكتبة في العرض`}</p>
          <p role="status" className="sr-only">{said}</p>
          <a href="/catalog" className="press-feedback inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium text-primary transition-colors hover:bg-primary/5">
            <Settings aria-hidden="true" className="size-4" />إدارة المكتبة
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}

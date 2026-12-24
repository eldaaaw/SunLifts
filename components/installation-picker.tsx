"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ChevronLeft, Layers, Loader2, Settings, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchBar } from "@/components/ui/search-bar";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { searchItems } from "@/lib/arabic-search";
import { money } from "@/lib/totals";
import type { Installation, InstallationSummary } from "@/lib/installation-types";

const stopsLabel = (n: number) => `${n} ${n >= 3 && n <= 10 ? "وقفات" : "وقفة"}`;
async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "تعذّر الاتصال بالخادم. أعد المحاولة.");
  return j as T;
}

/**
 * «إدراج تركيبة جاهزة» في عرض السعر: نافذة بحث في مكتبة التركيبات (البحث متسامح مع الهمزات والتشكيل كمنتقي البنود).
 * اختيار تركيبة يجلب مراحلها وبنودها ويسلّمها كاملة لـ onInsert (يفكّها المحرر أصنافاً تحت عناوين مراحلها)، ثم تُغلق النافذة.
 * القائمة تُجلب عند أول فتح فقط؛ ولمن لا يرى التكلفة تصل بلا تكلفة من الخادم.
 */
export function InstallationPicker({ onInsert }: { onInsert: (it: Installation) => void }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<InstallationSummary[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [picking, setPicking] = useState<string | null>(null);
  const shown = useMemo(() => (!list ? [] : q.trim() ? searchItems(list, q, (i) => [i.name, i.type, `${i.stops}`], 50) : list), [list, q]);

  function openPicker() {
    setOpen(true);
    if (list) return;
    setLoadErr(null);
    getJson<InstallationSummary[]>("/api/installations").then(setList, (x) => setLoadErr((x as Error).message));
  }
  async function pick(s: InstallationSummary) {
    setPicking(s.id);
    try {
      const it = await getJson<Installation>(`/api/installations/${s.id}`);
      onInsert(it);
      const n = it.stages.reduce((t, st) => t + st.items.length, 0);
      toast.success(`أُدرجت «${it.name}»`, { description: `${it.stages.length} مراحل · ${n} صنفاً${s.totalPrice === 0 ? " — أسعار البيع صفر، أدخلها قبل الاعتماد" : ""}` });
      setOpen(false); setQ("");
    } catch (x) { toast.error((x as Error).message); }
    finally { setPicking(null); }
  }

  return (
    <>
      <Button type="button" variant="secondary" size="sm" className="h-10 rounded-full bg-slate-100 px-4 text-slate-700 hover:bg-slate-200" onClick={openPicker}>
        <Layers data-icon="inline-start" className="size-4" />إدراج تركيبة جاهزة
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (!picking) { setOpen(o); if (!o) setQ(""); } }}>
        <DialogContent dir="rtl" placement="center" showCloseButton={false} overlayClassName="bg-black/40 backdrop-blur-sm"
          className="flex max-h-[80dvh] w-full flex-col gap-0 overflow-hidden rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-xl">
          <DialogTitle className="sr-only">إدراج تركيبة جاهزة</DialogTitle>
          <DialogDescription className="sr-only">اختر تركيبة لإدراج مراحلها وأصنافها في عرض السعر.</DialogDescription>

          <div className="flex items-center justify-between gap-3 border-b border-border/40 p-4">
            <SearchBar autoFocus label="بحث في التركيبات" placeholder="ابحث بالاسم أو النوع أو الوقفات…" value={q} onChange={setQ} />
            <DialogClose asChild>
              <button type="button" aria-label="إغلاق" disabled={!!picking}
                className="relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-secondary/50 text-foreground/70 transition-colors after:absolute after:-inset-1.5 after:content-[''] hover:bg-secondary hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                <X aria-hidden="true" className="size-4" />
              </button>
            </DialogClose>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {loadErr ? (
              <p role="alert" className="px-6 py-10 text-center text-sm text-red-700">{loadErr}</p>
            ) : !list ? (
              <div className="flex justify-center py-10" role="status" aria-label="جارٍ التحميل"><Loader2 aria-hidden="true" className="size-5 animate-spin text-muted-foreground" /></div>
            ) : list.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-muted-foreground">لا توجد تركيبات بعد. <Link href="/catalog/installations" className="font-medium text-primary hover:underline">أضف تركيبة</Link></p>
            ) : shown.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-muted-foreground">لا توجد تركيبات مطابقة.</p>
            ) : (
              <ul>
                {shown.map((s) => (
                  <li key={s.id} className="border-b border-border/40 last:border-0">
                    <button type="button" disabled={!!picking} onClick={() => void pick(s)} aria-label={`إدراج ${s.name}`}
                      className="flex w-full cursor-pointer items-center gap-4 p-4 text-start transition-colors outline-none hover:bg-muted/50 focus-visible:bg-muted/60 disabled:cursor-default disabled:opacity-60">
                      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <span className="truncate text-sm font-bold text-foreground">{s.name}</span>
                        <span className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">{s.type}</span>
                          <span className="rounded-full bg-blue-50 px-2 py-0.5 font-semibold text-blue-700">{stopsLabel(s.stops)}</span>
                          <span className="text-muted-foreground"><span className="tabular-nums">{s.stages}</span> مراحل · <span className="tabular-nums">{s.items}</span> صنفاً</span>
                        </span>
                      </span>
                      {/* سعر البيع الإجمالي بارزاً، والربح تحته لمن يرى التكلفة */}
                      <span className="flex shrink-0 flex-col items-end gap-0.5">
                        {s.totalPrice === 0
                          ? <span className="text-xs text-muted-foreground">لم يُحدَّد سعر البيع</span>
                          : <span className="text-sm font-semibold tabular-nums text-foreground"><bdi dir="ltr">{money(s.totalPrice)}</bdi> <span className="text-xs font-normal text-muted-foreground">⃁</span></span>}
                        {s.profit !== null && s.totalPrice > 0 && (
                          <span className={`text-xs tabular-nums ${s.profit < 0 ? "text-red-600" : "text-emerald-600"}`}>ربح <bdi dir="ltr">{money(s.profit)}</bdi></span>
                        )}
                      </span>
                      {picking === s.id
                        ? <Loader2 aria-hidden="true" className="size-4 shrink-0 animate-spin text-muted-foreground" />
                        : <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/60" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border/40 bg-secondary/10 p-4">
            <p className="text-sm text-muted-foreground">تُدرج المراحل عناوينَ وأصنافها تحتها، وتبقى قابلة للتعديل في العرض.</p>
            <Link href="/catalog/installations" className="press-feedback inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium text-primary transition-colors hover:bg-primary/5">
              <Settings aria-hidden="true" className="size-4" />مكتبة التركيبات
            </Link>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

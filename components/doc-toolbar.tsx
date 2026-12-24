"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SlidersHorizontal, X } from "lucide-react";
import { SearchBar, searchSideButtonClass } from "@/components/ui/search-bar";
import { Button } from "@/components/ui/button";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select } from "@/components/ui/select";
import { fieldClassName } from "@/components/ui/field";
import { slashDate } from "@/lib/dates";
import { CONTRACT_STATES, PAYMENT_LABEL, PAYMENT_STATUSES, QUOTE_LABEL, QUOTE_PAYMENT_LABEL, QUOTE_PAYMENTS, QUOTE_STATUSES, STATE_LABEL } from "@/lib/tracking-labels";

const DOC_STATE: Record<string, string> = { official: "معتمدة", revising: "مراجعة قيد التحرير", draft: "مسودة" };

type Filter = { key: string; label: string; options: { value: string; label: string }[] };

/**
 * شريط أدوات القائمة: بحث فوري (بعد توقف الكتابة) ومرشحات متقدمة في نافذة منبثقة.
 * كل شيء يُكتب في رابط الصفحة، فيبقى الرابط قابلاً للحفظ والمشاركة ويُصفّي الخادم النتائج.
 */
export function DocToolbar({ type, agents, action }: { type: "contract" | "quote"; agents?: { id: string; name: string; active: boolean }[]; action?: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();

  const urlQ = sp.get("q") ?? "";
  const [q, setQ] = useState(urlQ);
  // مزامنة الحقل مع الرابط إن تغيّر من خارج الكتابة (رجوع المتصفح، «مسح الكل»)، دون مقاطعة كتابة جارية
  const [seenQ, setSeenQ] = useState(urlQ);
  const [pushedQ, setPushedQ] = useState(urlQ);
  if (urlQ !== seenQ) {
    setSeenQ(urlQ);
    if (urlQ !== pushedQ) { setQ(urlQ); setPushedQ(urlQ); }
  }

  const replace = (mutate: (s: URLSearchParams) => void) => {
    const s = new URLSearchParams(sp.toString());
    mutate(s);
    s.delete("page");                                   // أي تغيير في التصفية يبدأ من الصفحة الأولى
    const str = s.toString();
    startTransition(() => router.replace(str ? `${pathname}?${str}` : pathname, { scroll: false }));
  };
  const setParam = (key: string, value: string) => replace((s) => (value ? s.set(key, value) : s.delete(key)));

  useEffect(() => {
    const next = q.trim();
    if (next === urlQ) return;
    const t = setTimeout(() => {
      setPushedQ(next);
      const s = new URLSearchParams(sp.toString());
      if (next) s.set("q", next); else s.delete("q");
      s.delete("page");
      const str = s.toString();
      startTransition(() => router.replace(str ? `${pathname}?${str}` : pathname, { scroll: false }));
    }, 350);
    return () => clearTimeout(t);
  }, [q, urlQ, sp, pathname, router]);

  const isContract = type === "contract";
  const filters: Filter[] = [
    { key: "state", label: "حالة الوثيقة", options: Object.entries(DOC_STATE).map(([value, label]) => ({ value, label })) },
    ...(isContract
      ? [
        { key: "cstate", label: "حالة العقد", options: CONTRACT_STATES.map((v) => ({ value: v, label: STATE_LABEL[v] })) },
        { key: "pay", label: "حالة السداد", options: PAYMENT_STATUSES.map((v) => ({ value: v, label: PAYMENT_LABEL[v] })) },
        ...(agents?.length ? [{ key: "agent", label: "المندوب", options: agents.map((a) => ({ value: a.id, label: `${a.name}${a.active ? "" : " (موقوف)"}` })) }] : []),
      ]
      : [
        { key: "qstatus", label: "حالة العرض", options: QUOTE_STATUSES.map((v) => ({ value: v, label: QUOTE_LABEL[v] })) },
        { key: "qpay", label: "حالة الدفع", options: QUOTE_PAYMENTS.map((v) => ({ value: v, label: QUOTE_PAYMENT_LABEL[v] })) },
      ]),
  ];
  // المرشحات النشطة (غير البحث) لعرضها كشرائح قابلة للإزالة
  const chips = [
    ...filters.flatMap((f) => {
      const v = sp.get(f.key);
      const o = v ? f.options.find((x) => x.value === v) : undefined;
      return o ? [{ key: f.key, text: `${f.label}: ${o.label}` }] : [];
    }),
    ...(sp.get("from") ? [{ key: "from", text: `من ${slashDate(sp.get("from")!)}` }] : []),
    ...(sp.get("to") ? [{ key: "to", text: `إلى ${slashDate(sp.get("to")!)}` }] : []),
  ];
  const clearAll = () => replace((s) => { for (const f of filters) s.delete(f.key); s.delete("from"); s.delete("to"); });

  return (
    <div className="space-y-3">
      {/* صف موحّد في كل القوائم: البحث، ثم التصفية، ثم الإجراء الأساسي */}
      <div className="flex flex-wrap items-center gap-3">
        {/* نص الإرشاد قصير كي لا يُقص على الجوال؛ الحقول المبحوث فيها في التسمية لقارئ الشاشة */}
        <SearchBar className="min-w-[12rem]" label={isContract ? "بحث في العقود برقم العقد أو العميل أو الجوال أو الموقع" : "بحث في عروض الأسعار برقم العرض أو العميل أو الجوال أو الموقع"}
          placeholder={isContract ? "ابحث في العقود" : "ابحث في عروض الأسعار"}
          value={q} onChange={setQ} pending={pending} onSubmit={() => { setPushedQ(q.trim()); setParam("q", q.trim()); }} />

        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className={searchSideButtonClass} aria-label={chips.length ? `تصفية (${chips.length} نشطة)` : "تصفية"}>
              <SlidersHorizontal className="size-[18px]" />
              {chips.length > 0 && <span aria-hidden="true" className="absolute -top-1 -end-1 flex size-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white tabular-nums">{chips.length}</span>}
            </button>
          </PopoverTrigger>
          <PopoverContent aria-label="تصفية النتائج">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold">تصفية</h2>
              {chips.length > 0 && <button type="button" className="rounded-md px-1 text-sm font-semibold text-primary hover:underline" onClick={clearAll}>مسح الكل</button>}
            </div>
            <div className="space-y-4">
              {filters.map((f) => (
                <div key={f.key}>
                  <label htmlFor={`flt-${f.key}`} className="mb-1.5 block text-sm font-medium">{f.label}</label>
                  <Select id={`flt-${f.key}`} value={sp.get(f.key) ?? ""} onChange={(e) => setParam(f.key, e.target.value)}>
                    <option value="">{f.key === "agent" ? "كل المناديب" : "الكل"}</option>
                    {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                </div>
              ))}
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium">تاريخ الإصدار</legend>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="flt-from" className="mb-1 block text-xs text-muted-foreground">من</label>
                    <input id="flt-from" type="date" dir="ltr" className={`${fieldClassName} px-2.5 text-sm`} value={sp.get("from") ?? ""} onChange={(e) => setParam("from", e.target.value)} />
                  </div>
                  <div>
                    <label htmlFor="flt-to" className="mb-1 block text-xs text-muted-foreground">إلى</label>
                    <input id="flt-to" type="date" dir="ltr" className={`${fieldClassName} px-2.5 text-sm`} value={sp.get("to") ?? ""} onChange={(e) => setParam("to", e.target.value)} />
                  </div>
                </div>
              </fieldset>
            </div>
            <PopoverClose asChild>
              <Button type="button" size="lg" className="mt-5 min-h-11 w-full rounded-xl text-base font-bold">تم</Button>
            </PopoverClose>
          </PopoverContent>
        </Popover>
        {action}
      </div>

      {chips.length > 0 && (
        <ul aria-label="المرشحات النشطة" className="flex flex-wrap gap-2">
          {chips.map((c) => (
            <li key={c.key}>
              <button type="button" onClick={() => setParam(c.key, "")} aria-label={`إزالة: ${c.text}`}
                className="press-feedback inline-flex min-h-8 items-center gap-1.5 rounded-full bg-primary/10 ps-3 pe-2 text-sm font-medium text-primary hover:bg-primary/15">
                {c.text}<X aria-hidden="true" className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

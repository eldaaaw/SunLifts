"use client";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { paginate, samePages, type Entry, type Measure, type Page } from "@/lib/paginate";

/**
 * يرسم الوثيقة كصفحات A4 حقيقية، في المعاينة وفي الـ PDF بالكود نفسه:
 *  1) يرسم كل العناصر مرة خارج الشاشة ويقيس ارتفاعاتها.
 *  2) lib/paginate يوزّعها على الصفحات.
 *  3) يرسم كل صفحة: الورق الرسمي كخلفية + منطقة المحتوى بين الترويسة والتذييل.
 * لذلك لا يتجاوز النص أبداً منطقة الورق الرسمي، ويتطابق تقسيم الصفحات بين الشاشة والملف.
 */
export type BlockItem = { kind: "block"; key: string; node: ReactNode; keepWithNext?: boolean };
export type TableItem = {
  kind: "table"; key: string; tableClass: string;
  colgroup: ReactNode; head: ReactNode; rows: ReactNode[]; tailRows: number;
  /** أرقام صفوف تلتصق بالصف بعدها عند تقسيم الصفحات (عنوان مرحلة مع أول صنف فيها) */
  keepWithNext?: number[];
};
export type Item = BlockItem | TableItem;

const MM = 96 / 25.4; // بكسل CSS لكل مليمتر

/**
 * الورق الرسمي صورة A4 عمودية (خانة «الورق الرسمي» في ملفات المنشأة، 200 نقطة/بوصة). في الصفحة الأفقية لا تُمطّ
 * (تتشوه الشعارات والتذييل)، بل تُركَّب من أجزائها بمقاسها الأصلي: نصف الترويسة الأيمن في الزاوية اليمنى
 * والأيسر في اليسرى (وسطها فارغ)، وشريط التذييل الأزرق بعرض الصفحة ونصّه في الوسط. الرسوم الخلفية لا تظهر.
 * المقاسات مقيسة من الصورة الحالية؛ إن تغيّر تصميم الورق الرسمي فعدّلها.
 */
// footerMm: الشريط كله؛ footerSliceMm: جزء الصورة داخله (يبدأ تحت حافته العليا المنعّمة كي لا يظهر خط)
const LANDSCAPE_LH = { headerMm: 30, footerMm: 13, footerSliceMm: 12.2, bar: "#4fc6f0" };
// طرفا شريحة التذييل يتلاشيان في اللون المصمت (نصّ التذييل يبدأ على بعد 8 مم من كل طرف) فلا يظهر فرق اللون
const FADE = "linear-gradient(to right, transparent, #000 6mm, #000 calc(100% - 6mm), transparent)";

function LandscapeLetterhead({ url }: { url: string }) {
  const part = (pos: string) => ({ backgroundImage: `url("${url}")`, backgroundSize: "210mm 297mm", backgroundPosition: pos, backgroundRepeat: "no-repeat" });
  const head = { position: "absolute", top: 0, width: "105mm", height: `${LANDSCAPE_LH.headerMm}mm` } as const;
  return (
    <div className="pg-lh" aria-hidden="true">
      <div style={{ ...head, right: 0, ...part("right top") }} />
      <div style={{ ...head, left: 0, ...part("left top") }} />
      <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: `${LANDSCAPE_LH.footerMm}mm`, background: LANDSCAPE_LH.bar }}>
        <div style={{ position: "absolute", bottom: 0, left: "calc(50% - 105mm)", width: "210mm", height: `${LANDSCAPE_LH.footerSliceMm}mm`,
          ...part("center bottom"), maskImage: FADE, WebkitMaskImage: FADE }} />
      </div>
    </div>
  );
}

const css = `
/* صندوق القياس: مخفي بلا إزاحة خارج الشاشة (الإزاحة تُنشئ شريط تمرير أفقياً ضخماً في الصفحات RTL).
   ارتفاع 0 مع overflow:hidden يُبقي القياس صحيحاً ولا يضيف مساحة تمرير */
.pg-measure { position:absolute; top:0; right:0; height:0; overflow:hidden; visibility:hidden; pointer-events:none; }
.pg-item { display:flow-root; }
.pg-wrap { margin:0 auto 8mm; width:210mm; }
.pg-page { position:relative; width:210mm; height:297mm; background:#fff; overflow:hidden; box-shadow:0 1px 6px rgba(0,0,0,.28); }
.pg-lh { position:absolute; inset:0; width:100%; height:100%; }
.pg-body { position:absolute; }
.pg-label { text-align:center; font-size:8pt; color:#555; font-weight:600; margin-top:1.5mm; }
.pg-root + .pg-root { margin-top:10mm; }
.pg-wait { text-align:center; padding:12mm 0; color:#555; font-size:10pt; }
.wm { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; z-index:0;
  font-size:90pt; font-weight:800; color:rgba(180,0,0,.07); transform:rotate(-28deg); pointer-events:none; }
@media print {
  /* لا نُخفي .pg-measure بـ display:none هنا: إن فُتحت الصفحة بوضع الطباعة (Puppeteer) لخرجت كل القياسات أصفاراً */
  .pg-label, .wm:not(.keep), .pg-wait { display:none !important; }
  .pg-wrap { margin:0; break-after:page; break-inside:avoid; }
  .pg-wrap:last-child { break-after:auto; }
  .pg-root + .pg-root { margin-top:0; break-before:page; }
  .pg-page { box-shadow:none; }
  * { -webkit-print-color-adjust:exact; print-color-adjust:exact; }
}
@page { size:A4; margin:0; }
`;

function renderItem(it: Item, entry?: Entry): ReactNode {
  if (it.kind === "block") return it.node;
  const rows = it.rows.slice(entry?.from ?? 0, entry?.to ?? it.rows.length);
  return <table className={it.tableClass}>{it.colgroup}<thead>{it.head}</thead><tbody>{rows}</tbody></table>;
}

function measure(root: HTMLElement, items: Item[]): Measure[] {
  const scale = root.offsetWidth ? root.getBoundingClientRect().width / root.offsetWidth : 1; // يتحمل التكبير بالتحويل
  const px = (n: number) => n / scale;
  return items.map((it, i) => {
    const el = root.querySelector<HTMLElement>(`[data-pg-i="${i}"]`)!;
    if (it.kind === "block") return { kind: "block", h: px(el.getBoundingClientRect().height), keepWithNext: it.keepWithNext };
    const rows = [...el.querySelectorAll<HTMLElement>("tbody > tr")].map((tr) => px(tr.getBoundingClientRect().height));
    // +2px هامش أمان للحدود المدمجة (border-collapse) في كل قطعة جدول
    return { kind: "table", headH: px(el.querySelector("thead")!.getBoundingClientRect().height) + 2, rows, tailRows: it.tailRows, keepWithNext: it.keepWithNext };
  });
}

export function PagedDocument({
  items, extraCss, headerMm, footerMm, sideMm, letterheadUrl, watermark, className = "sheet pg-root", landscape = false,
}: {
  items: Item[]; extraCss: string; headerMm: number; footerMm: number; sideMm: number;
  letterheadUrl: string | null; watermark: boolean | string; className?: string;
  /** A4 أفقي (للجداول العريضة): الصفحة 297×210 مم، ويُطبع كذلك (lib/pdf.ts يقرأ data-orientation) */
  landscape?: boolean;
}) {
  const pageW = landscape ? 297 : 210, pageH = landscape ? 210 : 297;
  const bodyMm = pageH - headerMm - footerMm;
  const widthMm = pageW - 2 * sideMm;
  const measureRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<Page[] | null>(null);
  const [fontsReady, setFontsReady] = useState<boolean>(() => typeof document !== "undefined" && !document.fonts);

  useLayoutEffect(() => {
    let cancelled = false;
    const run = () => {
      const root = measureRef.current;
      if (!root || cancelled) return;
      const measures = measure(root, items);
      // حارس: إن لم يُرسَم صندوق القياس (ارتفاعات صفر) لا نقسّم، وإلا انحشر كل شيء في صفحة واحدة
      const total = measures.reduce((t, m) => t + (m.kind === "block" ? m.h : m.headH + m.rows.reduce((x, y) => x + y, 0)), 0);
      if (items.length > 0 && total < 1) return;
      const next = paginate(measures, bodyMm * MM);
      setPages((prev) => (samePages(prev, next) ? prev : next));
    };
    run();
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (fonts) {
      fonts.ready.then(() => { if (!cancelled) { run(); setFontsReady(true); } });
      fonts.addEventListener("loadingdone", run);       // خطوط تتأخر بعد الرسم الأول
    }
    return () => { cancelled = true; fonts?.removeEventListener("loadingdone", run); };
  }, [items, bodyMm]);

  return (
    <div className={className} dir="rtl" lang="ar" data-paged-ready={pages && fontsReady ? "true" : "false"} data-orientation={landscape ? "landscape" : "portrait"}>
      {/* نصّ واحد فقط: React 19 يُسقط محتوى <style> بصمت في الرسم من الخادم إن كان أكثر من نص.
          قاعدة @page الأفقية في آخره فتغلب قاعدتي A4 العموديتين قبلها */}
      <style>{css + extraCss + (landscape ? "\n@page { size:A4 landscape; margin:0; }" : "")}</style>

      {/* الرسم الأول خارج الشاشة للقياس فقط */}
      <div ref={measureRef} className="pg-measure" aria-hidden="true" style={{ width: `${widthMm}mm` }}>
        {items.map((it, i) => <div key={it.key} data-pg-i={i} className="pg-item">{renderItem(it)}</div>)}
      </div>

      {!pages && <p className="pg-wait" role="status">جارٍ تجهيز المعاينة…</p>}
      {pages?.map((page, pi) => (
        <div className="pg-wrap" key={pi} style={landscape ? { width: `${pageW}mm` } : undefined}>
          <section className="pg-page" aria-label={`صفحة ${pi + 1} من ${pages.length}`} style={landscape ? { width: `${pageW}mm`, height: `${pageH}mm` } : undefined}>
            {letterheadUrl && (landscape ? <LandscapeLetterhead url={letterheadUrl} /> : <img className="pg-lh" src={letterheadUrl} alt="" />)}
            {/* نص مخصص (مثل «داخلي») يبقى ظاهراً في الطباعة؛ علامة «مسودة» للشاشة فقط */}
            {watermark && <div className={typeof watermark === "string" ? "wm keep" : "wm"}>{typeof watermark === "string" ? watermark : "مسودة"}</div>}
            <div className="pg-body" style={{ top: `${headerMm}mm`, right: `${sideMm}mm`, width: `${widthMm}mm`, height: `${bodyMm}mm` }}>
              {page.map((e) => (
                <div className="pg-item" key={`${e.i}-${e.from ?? 0}`}>{renderItem(items[e.i], e)}</div>
              ))}
            </div>
          </section>
          <div className="pg-label">صفحة {pi + 1} من {pages.length}</div>
        </div>
      ))}
    </div>
  );
}

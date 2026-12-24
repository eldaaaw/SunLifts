"use client";
import { useMemo, type ReactNode } from "react";
import { hasRich, parseRich, RICH_COLORS, type RichNode } from "@/lib/rich-text";
import type { Clause } from "@/lib/schemas";
import type { DocumentData, PdfMode } from "@/lib/types";
import { computeTotals, lineAmounts, lineProfit, money, profitTotals, round2 } from "@/lib/totals";
import { withSections } from "@/lib/quote-sections";
import { buildVars } from "@/lib/contract-vars";
import { hijriDate, slashDate } from "@/lib/dates";
import { PagedDocument, type Item } from "./paged-document";
import { attachmentCss, commitmentItems, fireItems, techItems } from "./attachment-items";
import { enabledAttachments, type CombinedPart, type Part } from "@/lib/attachments";

/**
 * DocumentSheet — المصدر الوحيد لشكل الوثيقة (عقد صيانة / عرض سعر).
 * يُستخدم في: (1) المعاينة الحية داخل المتصفح  (2) صفحة /print التي يصوّرها Puppeteer إلى PDF.
 *
 * ── فصل الطبقات (Layers) ─────────────────────────────────────────────
 *  الطبقة 1  Letterhead : صورة الورق الرسمي (خلفية)           -> mode="full" فقط
 *  الطبقة 2  Content    : النصوص والجداول والبنود             -> دائماً
 *  الطبقة 3  Signature  : صورة التوقيع + الختم                -> mode="full" فقط
 *
 * هوامش المحتوى ثابتة في الوضعين، فتقع النصوص في المكان نفسه تماماً عند الطباعة
 * على الورق الرسمي المجهّز مسبقاً (mode="clean").
 *
 * التقسيم إلى صفحات A4 يتم بالكود (components/paged-document.tsx + lib/paginate.ts) في المعاينة وفي الـ PDF معاً.
 */

// مقاسات الورق الرسمي المرفق (A4): الترويسة تنتهي عند 28مم، وشريط التذييل يبدأ عند 284مم.
export const LAYOUT = { headerMm: 38, footerMm: 20, sideMm: 16 };

const css = `
@page { size: A4; margin: 0; }
.sheet { --blue:#4fc7ec; --red:#d11a1a; --ink:#1b1f23;
  position:relative; color:var(--ink);
  font-size:10.5pt; line-height:1.62; font-weight:600; direction:rtl; text-align:right; }
.var { color:var(--red); font-weight:700; }
.ltr { direction:ltr; unicode-bidi:isolate; display:inline-block; }

/* ========== عقد الصيانة ========== */
.c-title { text-align:center; margin:2mm 0 0; }
.c-title span { font-size:17pt; font-weight:800; text-decoration:underline; text-decoration-color:#2b3990; text-underline-offset:1.6mm; text-decoration-thickness:.4mm; }
.c-sub { text-align:center; font-size:9pt; font-weight:700; margin:1mm 0 5mm; }
.c-sub .red { color:var(--red); }
.c-row { display:flex; justify-content:space-between; gap:6mm; }
.party { margin:3mm 0; font-weight:700; }
.intro { font-weight:700; margin:3mm 0 1.5mm; }
.cl { display:flex; gap:2mm; margin-bottom:1.4mm; }
.cl.avoid { break-inside:avoid; }
.cl .no { flex:0 0 7mm; font-weight:700; }
.cl .txt { flex:1; text-align:justify; }
.lead:not(:last-child) { break-after:avoid; }
.specs { margin-top:.5mm; }
.specs > div { display:grid; grid-template-columns:34mm 1fr; padding-inline-start:12mm; }
.cl.cont { margin-bottom:1.2mm; }
.grp-t { padding-inline-start:5mm; font-weight:700; }
.grp-t::before { content:"\\2022\\00a0"; }
.sub { margin:0; padding:0; list-style:none; }
.sub li { display:flex; gap:2mm; padding-inline-start:12mm; line-height:1.6; }
.sub li .n { flex:0 0 7mm; }
.sig-tbl { width:100%; border-collapse:collapse; margin-top:6mm; break-inside:avoid; table-layout:fixed; }
.sig-tbl th, .sig-tbl td { border:1px solid #333; padding:1.5mm 2mm; text-align:center; font-weight:700; }
.sig-tbl th { background:#d9d9d9; }
.sig-tbl .party-name { color:var(--red); font-size:12pt; padding:2.5mm; }
.sig-tbl .lbl { width:24mm; }
.sig-box { position:relative; height:28mm; padding:0 !important; }
.sig-box .stamp { position:absolute; top:3mm; left:50%; transform:translateX(-50%); height:22mm; }
.sig-box .sign { position:absolute; top:4mm; left:50%; margin-left:-3mm; height:19mm; }

/* ========== عرض السعر ========== */
.q-seller { font-size:8.5pt; font-weight:700; line-height:1.55; margin-bottom:3mm; }
.q-band { background:var(--blue); text-align:center; font-weight:800; font-size:11pt; padding:.8mm 0; }
.q-meta { display:flex; justify-content:space-between; font-weight:800; font-size:9.5pt; margin:1.5mm 0 1mm; }
.q-cust { display:flex; justify-content:space-between; gap:4mm; border:1px solid #333; border-bottom:0; padding:.6mm 2mm; font-size:9.5pt; font-weight:800; }
table.qt { width:100%; border-collapse:collapse; table-layout:fixed; font-size:9pt; }
table.qt th, table.qt td { border:1px solid #333; padding:1mm 1.2mm; vertical-align:middle; text-align:center; }
table.qt th { background:var(--blue); font-weight:800; line-height:1.35; }
table.qt th small { display:block; font-size:7.5pt; font-weight:700; }
table.qt tr { break-inside:avoid; }
table.qt td.name { text-align:right; white-space:pre-wrap; line-height:1.6; }
table.qt td.n { direction:ltr; font-variant-numeric:tabular-nums; }
table.qt tr.sum td { font-size:10pt; font-weight:800; padding:1.1mm; }
table.qt tr.grand td { background:var(--blue); }
table.qt tr.stage td, table.iq tr.stage td { background:#f1f5f9; font-weight:800; text-align:right; padding:1.2mm 2mm; }
.stage-row { display:flex; justify-content:space-between; align-items:baseline; gap:4mm; }
.stage-sub { font-weight:700; font-size:.92em; color:#334155; white-space:nowrap; }
table.qt tr.stage.other td, table.iq tr.stage.other td { background:#fafafa; color:#444; }
.q-notes { margin-top:6mm; break-inside:avoid; }
.q-notes h4 { margin:0 0 1mm; font-size:10pt; font-weight:800; }
.q-notes p { margin:0; border-top:1px dotted #444; border-bottom:1px dotted #444; padding:1mm 0; text-align:justify; white-space:pre-wrap; font-weight:700; line-height:1.7; }
.q-notes.rich p { font-weight:500; }
.q-notes.rich b { font-weight:700; }
table.eng { width:100%; border-collapse:collapse; margin-top:7mm; break-inside:avoid; font-size:9.5pt; }
table.eng th { background:var(--blue); text-align:right; font-weight:800; padding:.8mm 2mm; }
table.eng td { border-bottom:1px solid #333; padding:1mm 2mm; font-weight:800; }
table.eng td.en { text-align:left; direction:ltr; width:30mm; }
table.eng tr.sg td { height:25mm; vertical-align:middle; }
.sg-wrap { position:relative; height:25mm; display:flex; align-items:center; }
.sg-wrap .lab { position:relative; z-index:2; }
.sg-wrap img.stamp { position:absolute; right:32mm; top:2mm; height:21mm; }
.sg-wrap img.sign { position:absolute; right:42mm; top:3mm; height:18mm; }

/* ========== internal quote copy ========== */
.iq-banner { border:1.5px solid #b00020; background:#fff5f5; color:#8a0016; text-align:center; font-weight:800; padding:2mm; border-radius:1.5mm; margin-bottom:3mm; font-size:11pt; }
.iq-meta { display:flex; justify-content:space-between; gap:4mm; flex-wrap:wrap; font-weight:700; font-size:9.5pt; margin-bottom:3mm; }
table.iq { width:100%; border-collapse:collapse; table-layout:fixed; font-size:8.4pt; }
table.iq th { background:#e9eef3; border:1px solid #333; padding:1mm; font-weight:800; line-height:1.3; }
table.iq th small { display:block; font-size:7pt; font-weight:700; color:#444; }
table.iq td { border:1px solid #333; padding:.9mm 1mm; text-align:center; vertical-align:middle; }
table.iq td.name { text-align:right; white-space:pre-wrap; line-height:1.55; }
table.iq td.n { direction:ltr; white-space:nowrap; font-variant-numeric:tabular-nums; }
table.iq tr { break-inside:avoid; }
table.iq tr.sum td { font-weight:800; background:#f1f5f9; }
table.iq tr.sum.profit td { background:#e6f4ea; }
table.iq .loss { color:#b00020; }
table.iq .na { color:#777; }
.iq-note { font-size:8pt; color:#444; margin:2mm 0 0; line-height:1.6; }
`;

/* ---------- أدوات عرض صغيرة ---------- */
/** يستبدل {{متغير}} بقيمته بالأحمر؛ المتغيرات المنتهية بـ Words تُعرض نصاً عادياً */
function Vars({ text, vars }: { text: string; vars: Record<string, string> }) {
  return (
    <>
      {text.split(/(\{\{\w+\}\})/g).map((p, i) => {
        const m = p.match(/^\{\{(\w+)\}\}$/);
        if (!m) return p;
        const v = vars[m[1]];
        if (m[1].endsWith("Words")) return v || "";
        return <span className="var" key={i}>{v || "……"}</span>;
      })}
    </>
  );
}

/** تنسيق الملاحظات (غامق، مائل، تحته خط، لون) من نصها المخزَّن — انظر lib/rich-text.ts */
function RichText({ nodes }: { nodes: RichNode[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        if (typeof n === "string") return n;
        const kids = <RichText nodes={n.children} />;
        if (n.tag === "c") return <span key={i} style={{ color: RICH_COLORS[n.color] }}>{kids}</span>;
        if (n.tag === "b") return <b key={i}>{kids}</b>;
        return n.tag === "i" ? <i key={i}>{kids}</i> : <u key={i}>{kids}</u>;
      })}
    </>
  );
}

/** بند نصي أو مواصفات (الفقرة المرقّمة). قوائم الفحص تُقسَّم إلى عناصر منفصلة في contractItems */
function ClauseView({ c, n, vars }: { c: Clause; n: number; vars: Record<string, string> }) {
  return (
    <div className="cl">
      <span className="no">{n}.</span>
      <div className="txt">
        <div className="lead"><Vars text={c.body} vars={vars} /></div>
        {c.kind === "specs" && (
          <div className="specs">
            {(c.rows ?? []).map((r, i) => (
              <div key={i}><span>{r.label} :</span><span><Vars text={r.value} vars={vars} /></span></div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const block = (key: string, node: ReactNode, keepWithNext = false): Item => ({ kind: "block", key, node, keepWithNext });

/* ---------- عقد صيانة مصاعد (صيغة العقد المرفق) كعناصر قابلة للتقسيم ---------- */
function contractItems(data: DocumentData, full: boolean): Item[] {
  const s = data.settings, m = data.meta, vars = buildVars(data);
  const owner = m.hasOwner ? m.ownerName?.trim() : "";
  const items: Item[] = [];

  items.push(block("head", (
    <>
      <div className="c-title"><span>{data.title}</span></div>
      <div className="c-sub">
        {m.subtitle && <span className="red">{m.subtitle}</span>} رقم{" "}
        <span className="ltr">{data.serialNumber ?? "—"}</span>
      </div>
      <div className="c-row">
        <span>انه في يوم / <span className="var">{m.agreementDay}</span></span>
        <span>لقد تم بعون الله تعالى الاتفاق بين كل من: -</span>
      </div>
      <div className="party">
        <div>الطرف الاول: - {s.companyName}</div>
        <div>ومقرها {s.hqText}</div>
      </div>
      <div className="party">
        {owner ? (
          <>
            <div>الطرف الثاني: -</div>
            <div>المالك: <span className="var">{owner}</span></div>
            <div>المستفيد: <span className="var">{data.client.name}</span></div>
          </>
        ) : (
          <div>الطرف الثاني: السيد/ <span className="var">{data.client.name}</span></div>
        )}
        {m.partyIsCompany && m.crNumber?.trim() && (
          <div>السجل التجاري رقم / <span className="var ltr">{m.crNumber.trim()}</span></div>
        )}
        {/* اسم المبنى: يُطبع فقط إن اختير «إظهار في العقد» (وإلا أزاله stripInternal) */}
        {m.showBuildingName && data.internalName?.trim() && (
          <div>اسم المبنى / <span className="var">{data.internalName.trim()}</span></div>
        )}
        {/* الترخيص السياحي للمبنى (لكل عقد رقمه)، يظهر إن عُبّئ */}
        {m.tourismLicense?.trim() && (
          <div>رقم الترخيص السياحي / <span className="var ltr">{m.tourismLicense.trim()}</span></div>
        )}
        <div className="c-row">
          <span>جوال رقم / <span className="var ltr">{data.client.phone}</span></span>
          <span>وعنوانه/ <span className="var">{data.client.address}</span></span>
        </div>
      </div>
    </>
  ), false));
  items.push(block("intro", <div className="intro">بناءً على الشروط الآتية:</div>, true));

  data.clauses.forEach((c, i) => {
    const n = i + 1;
    if (c.kind !== "checklist") { items.push(block(`c${i}`, <ClauseView c={c} n={n} vars={vars} />)); return; }
    const groups = c.groups ?? [];
    // الفقرة التمهيدية تلتصق بأول مجموعة، وكل مجموعة (عنوان + بنودها) لا تنقسم، وتنتقل المجموعات بين الصفحات
    items.push(block(`c${i}`, (
      <div className="cl"><span className="no">{n}.</span><div className="txt"><Vars text={c.body} vars={vars} /></div></div>
    ), groups.length > 0));
    groups.forEach((g, gi) => items.push(block(`c${i}g${gi}`, (
      <div className="cl cont">
        <span className="no" />
        <div className="txt">
          <div className="grp">
            <div className="grp-t">{g.title}</div>
            {g.items.length > 0 && (
              <ol className="sub">
                {g.items.map((it, j) => <li key={j}><span className="n">{j + 1} .</span><span>{it}</span></li>)}
              </ol>
            )}
          </div>
        </div>
      </div>
    ))));
  });

  // الطبقة 3: التوقيع والختم (النسخة الكاملة فقط) — في النظيفة تبقى الخانات فارغة
  items.push(block("sig", (
    <table className="sig-tbl">
      <thead><tr><th colSpan={2}>الطرف الأول</th><th colSpan={2}>{owner ? "المستفيد" : "الطرف الثاني"}</th></tr></thead>
      <tbody>
        <tr><td colSpan={2} className="party-name">{s.companyName}</td><td colSpan={2} className="party-name">{data.client.name}</td></tr>
        <tr>
          <td className="lbl">التوقيع</td>
          <td className="sig-box">
            {full && s.stampUrl && <img className="stamp" src={s.stampUrl} alt="" />}
            {full && s.signatureUrl && <img className="sign" src={s.signatureUrl} alt="" />}
          </td>
          <td className="lbl">التوقيع</td>
          <td className="sig-box" />
        </tr>
      </tbody>
    </table>
  )));
  return items;
}

/* ---------- النسخة الداخلية لعرض السعر: سعر البيع − التكلفة = الربح (لا تُرسل للعميل) ---------- */
const ICOLS: [string, string, string?][] = [
  ["#", "", "7mm"], ["البند", ""], ["الوحدة", "", "14mm"], ["الكمية", "", "11mm"], ["سعر الشراء", "للوحدة", "17mm"],
  ["سعر البيع", "للوحدة", "17mm"], ["إجمالي الشراء", "", "19mm"], ["إجمالي البيع", "", "19mm"], ["الربح", "بيع − شراء", "18mm"], ["الهامش", "%", "11mm"],
];
const pctStr = (v: number | null) => (v === null ? "—" : `${(v * 100).toFixed(1)}%`);

/**
 * صفوف الأصناف مع عناوين مراحلها (lib/quote-sections.ts): العنوان صف بعرض الجدول فيه اسم المرحلة وإجماليها
 * (مجموع إجماليات أصنافها قبل الضريبة، فمجاميع المراحل = «السعر الاجمالي»)، والترقيم للأصناف وحدها.
 * كل صنف يُطبع كاملاً بسعره وإجماليه. keepWithNext: مواضع العناوين، فلا يبقى عنوان وحيداً في آخر صفحة.
 */
function sectionedRows(data: DocumentData, cols: number, row: (it: DocumentData["items"][number], i: number) => ReactNode) {
  const rows: ReactNode[] = [], keepWithNext: number[] = [];
  for (const r of withSections(data.items)) {
    if (r.kind === "item") { rows.push(row(r.item, r.i)); continue; }
    keepWithNext.push(rows.length);
    const subtotal = round2(data.items.slice(r.start, r.end + 1).reduce((t, it) => t + lineAmounts(it, 0).total, 0));
    rows.push(
      <tr key={`h${r.start}`} className={r.other ? "stage other" : "stage"}>
        <td colSpan={cols}><div className="stage-row"><span>{r.title}</span><span className="stage-sub">إجمالي المرحلة: <span className="ltr">{money(subtotal)}</span></span></div></td>
      </tr>
    );
  }
  return { rows, keepWithNext };
}

function internalQuoteItems(data: DocumentData): Item[] {
  const t = profitTotals(data.items, data.meta.discount);
  const vat = computeTotals(data.items, data.vatRate, data.meta.discount);
  const none = t.unknown === data.items.length;                   // لا تكلفة لأي بند
  const items: Item[] = [];

  items.push(block("iq-head", (
    <>
      <div className="iq-banner">نسخة داخلية: للاستخدام الداخلي فقط. لا تُرسل للعميل (فيها التكلفة والربح)</div>
      <div className="iq-meta">
        <span>عرض السعر: <span className="ltr">{data.serialNumber ?? "مسودة"}</span></span>
        <span>العميل: {data.client.name}</span>
        {data.meta.site?.trim() && <span>الموقع: {data.meta.site.trim()}{data.meta.siteContract?.trim() && <> (<bdi dir="ltr">{data.meta.siteContract.trim()}</bdi>)</>}</span>}
        <span>التاريخ: <span className="ltr">{slashDate(data.issueDate)}</span></span>
      </div>
    </>
  ), true));

  const body = sectionedRows(data, ICOLS.length, (it, i) => {
    const l = lineProfit(it);
    const na = <span className="na">—</span>;
    return (
      <tr key={`r${i}`}>
        <td>{i + 1}</td><td className="name">{it.description}</td><td>{it.unit}</td><td className="n">{it.quantity}</td>
        <td className="n">{it.unitCost == null ? na : money(it.unitCost)}</td><td className="n">{money(it.unitPrice)}</td>
        <td className="n">{l.cost == null ? na : money(l.cost)}</td><td className="n">{money(l.sale)}</td>
        <td className={`n ${l.profit != null && l.profit < 0 ? "loss" : ""}`}>{l.profit == null ? na : money(l.profit)}</td>
        <td className={`n ${l.profit != null && l.profit < 0 ? "loss" : ""}`}>{l.margin == null ? na : pctStr(l.margin)}</td>
      </tr>
    );
  });
  items.push({
    kind: "table", key: "iq", tableClass: "iq", tailRows: 3, keepWithNext: body.keepWithNext,
    colgroup: <colgroup>{ICOLS.map((c, i) => <col key={i} style={c[2] ? { width: c[2] } : undefined} />)}</colgroup>,
    head: <tr>{ICOLS.map((c, i) => <th key={i}>{c[0]}{c[1] && <small>{c[1]}</small>}</th>)}</tr>,
    rows: [
      ...body.rows,
      <tr key="s1" className="sum profit">
        <td colSpan={6}>{t.unknown ? "الإجمالي (البنود المعروفة التكلفة فقط)" : "الإجمالي"}</td>
        <td className="n">{none ? "—" : money(t.cost)}</td><td className="n">{none ? "—" : money(t.knownSale)}</td>
        <td className={`n ${t.profit < 0 ? "loss" : ""}`}>{none ? "—" : money(t.profit)}</td><td className={`n ${t.profit < 0 ? "loss" : ""}`}>{none ? "—" : pctStr(t.margin)}</td>
      </tr>,
      <tr key="s2" className="sum"><td colSpan={6}>إجمالي سعر البيع للعميل (كل البنود، قبل الضريبة{vat.discount > 0 ? `، بعد خصم ${money(vat.discount)}` : ""})</td><td colSpan={4} className="n">{money(t.sale)}</td></tr>,
      <tr key="s3" className="sum"><td colSpan={6}>ما يدفعه العميل شامل الضريبة ({data.vatRate}%)</td><td colSpan={4} className="n">{money(vat.total)}</td></tr>,
    ],
  });

  items.push(block("iq-note", (
    <p className="iq-note">
      الربح = سعر البيع − سعر الشراء، قبل ضريبة القيمة المضافة (البيع والشراء بدون ضريبة). الهامش = الربح ÷ سعر البيع.
      {t.unknown > 0 && <> <b>{t.unknown} {t.unknown === 1 ? "بند بلا" : "بنود بلا"} سعر شراء مُدخل</b> فلا {t.unknown === 1 ? "يُحتسب" : "تُحتسب"} في التكلفة والربح (تظهر «—»).</>}
    </p>
  )));
  return items;
}

/* ---------- عرض سعر (القالب فقط: بدون بنود) ---------- */
const COLS: [string, string, string?][] = [
  ["Item NO", "رقم الصنف", "11mm"], ["Item Name", "اسم الصنف"], ["Unit", "الوحدة", "17mm"], ["Quantity", "الكمية", "14mm"],
  ["Unit Price", "سعر الوحدة", "19mm"], ["Total", "الاجمالي", "19mm"], ["Tax amount", "مقدار الضريبة", "18mm"],
  ["Sub Total With VAT", "المجموع شامل الضريبة", "23mm"],
];

function quoteItems(data: DocumentData, full: boolean): Item[] {
  const s = data.settings;
  const t = computeTotals(data.items, data.vatRate, data.meta.discount);
  // صفّا الخصم لا يظهران إلا بخصم فعلي؛ ونسبة الخصم داخلية (في المحرر فقط) ولا تُطبع للعميل أبداً
  const discountRows = t.discount > 0 ? [
    <tr key="d1" className="sum"><td colSpan={7}>الخصم</td><td className="n">− {money(t.discount)}</td></tr>,
    <tr key="d2" className="sum"><td colSpan={7}>الإجمالي بعد الخصم</td><td className="n">{money(t.subtotal)}</td></tr>,
  ] : [];
  const items: Item[] = [];

  items.push(block("seller", (
    <div className="q-seller">
      <div>{s.taxLegalName}</div>
      <div>الرقم الضريبي : <span className="ltr">{s.vatNumber}</span></div>
      <div>العنوان : {s.address}</div>
      <div>الرمز البريدي : {s.postalCode}</div>
    </div>
  )));

  // اللافتة تلتصق ببداية الجدول فلا تبقى وحدها في آخر صفحة
  items.push(block("banner", (
    <>
      <div className="q-band">{data.title} QUOTATION</div>
      <div className="q-meta">
        <span>التاريخ : <span className="ltr">{hijriDate(data.issueDate)}</span> هـ</span>
        <span className="ltr">QUOTATION NUMBER : {data.serialNumber ?? "—"}</span>
      </div>
      <div className="q-cust">
        <span>اسم العميل : {data.client.name}</span>
        <span className="ltr">Customer Name:</span>
      </div>
      {/* مبنى العميل الذي يخص العرض (ومرجع عقده): لعميل له عدة مبانٍ يُعرف العرض لأي موقع */}
      {data.meta.site?.trim() && (
        <div className="q-cust">
          <span>الموقع : {data.meta.site.trim()}{data.meta.siteContract?.trim() && <> &nbsp;·&nbsp; رقم العقد : <bdi dir="ltr">{data.meta.siteContract.trim()}</bdi></>}</span>
          <span className="ltr">Site:</span>
        </div>
      )}
    </>
  ), true));

  // الجدول يُقسَّم بين الصفحات صفاً صفاً ويتكرر رأسه، وصفوف الإجماليات تبقى مع آخر صف، وعنوان المرحلة مع أول صنف فيها
  const body = sectionedRows(data, COLS.length, (it, i) => {
    const l = lineAmounts(it, data.vatRate);
    return (
      <tr key={`r${i}`}>
        <td>{i + 1}</td>
        <td className="name">{it.description}</td>
        <td>{it.unit}</td>
        <td className="n">{it.quantity}</td>
        <td className="n">{money(it.unitPrice)}</td>
        <td className="n">{money(l.total)}</td>
        <td className="n">{money(l.tax)}</td>
        <td className="n">{money(l.withVat)}</td>
      </tr>
    );
  });
  items.push({
    kind: "table", key: "items", tableClass: "qt", tailRows: 3 + discountRows.length, keepWithNext: body.keepWithNext,
    colgroup: <colgroup>{COLS.map((c, i) => <col key={i} style={c[2] ? { width: c[2] } : undefined} />)}</colgroup>,
    head: <tr>{COLS.map((c, i) => <th key={i}>{c[0]}<small>{c[1]}</small></th>)}</tr>,
    rows: [
      ...body.rows,
      <tr key="s1" className="sum"><td colSpan={7}>السعر الاجمالي</td><td className="n">{money(t.gross)}</td></tr>,
      ...discountRows,
      <tr key="s2" className="sum"><td colSpan={7}>ضريبة القيمة المضافة ({data.vatRate}%)</td><td className="n">{money(t.vatAmount)}</td></tr>,
      <tr key="s3" className="sum grand"><td colSpan={7}>الاجمالي شامل الضريبة</td><td className="n">{money(t.total)}</td></tr>,
    ],
  });

  if (data.meta.notes)
    items.push(block("notes", (
      <div className={hasRich(data.meta.notes) ? "q-notes rich" : "q-notes"}><h4>ملاحظات</h4><p><RichText nodes={parseRich(data.meta.notes)} /></p></div>
    )));

  items.push(block("eng", (
    <table className="eng">
      <thead><tr><th>المهندس</th><th className="en" style={{ textAlign: "left", direction: "ltr" }}>Engineer:</th></tr></thead>
      <tbody>
        <tr><td>الاسم : {s.signerName}</td><td className="en">Name :</td></tr>
        <tr><td>الهاتف : <span className="ltr">{s.signerPhone}</span></td><td className="en">Phone :</td></tr>
        <tr className="sg">
          <td>
            <div className="sg-wrap">
              <span className="lab">التوقيع:</span>
              {full && s.stampUrl && <img className="stamp" src={s.stampUrl} alt="" />}
              {full && s.signatureUrl && <img className="sign" src={s.signatureUrl} alt="" />}
            </div>
          </td>
          <td className="en">Signature:</td>
        </tr>
      </tbody>
    </table>
  )));
  return items;
}

function buildItems(data: DocumentData, full: boolean, part: Exclude<Part, CombinedPart>): Item[] {
  if (part === "internal") return internalQuoteItems(data);
  if (part === "commitment") return commitmentItems(data, full);
  if (part === "fire") return fireItems(data, full);
  if (part === "tech") return techItems(data, full);
  return data.docType === "contract" ? contractItems(data, full) : quoteItems(data, full);
}

function OnePart({ data, mode, part }: { data: DocumentData; mode: PdfMode; part: Exclude<Part, CombinedPart> }) {
  const full = mode === "full";
  const items = useMemo(() => buildItems(data, full, part), [data, full, part]);
  return (
    <PagedDocument
      items={items} extraCss={css + attachmentCss}
      // النسخة الداخلية بلا ورق رسمي: هوامش صغيرة بدل المساحة المحجوزة للترويسة والتذييل
      headerMm={part === "internal" ? 14 : LAYOUT.headerMm} footerMm={part === "internal" ? 12 : LAYOUT.footerMm} sideMm={LAYOUT.sideMm}
      letterheadUrl={full && part !== "internal" ? data.settings.letterheadUrl : null}   // الطبقة 1: الورق الرسمي (النسخة الكاملة فقط، وليس للنسخة الداخلية)
      watermark={part === "internal" ? "داخلي" : !data.serialNumber}
    />
  );
}

/**
 * part: العقد (الافتراضي) | أحد المرفقات | bundle = العقد ثم كل مرفقاته المفعّلة في ملف واحد | reports = المرفقات المفعّلة وحدها في ملف واحد.
 */
/** أنماط الوثيقة المشتركة (الخط والألوان والمتغيرات بالأحمر…): تعيد استعمالها الخطابات المستقلة (إخلاء المسؤولية) */
export const sheetCss = css;

export function DocumentSheet({ data, mode, part = "contract" }: { data: DocumentData; mode: PdfMode; part?: Part }) {
  const parts: Exclude<Part, CombinedPart>[] = part === "bundle" ? ["contract", ...enabledAttachments(data)] : part === "reports" ? enabledAttachments(data) : [part];
  return <>{parts.map((p) => <OnePart key={p} data={data} mode={mode} part={p} />)}</>;
}

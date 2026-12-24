import type { ReactNode } from "react";
import type { Item } from "./paged-document";
import type { AgentsReport, ContractsReport, OverviewReport, QuotesReport, ReportData } from "@/lib/reports";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { parseReportOpts, type ReportOpts } from "@/lib/report-options";
import { INSPECTION_LABEL } from "@/lib/inspection-types";
import { hijriLabel } from "@/lib/support-shift";
import { PRIORITY_LABEL, TICKET_LABEL, TICKET_PRIORITIES, TICKET_STATUSES } from "@/lib/tickets";
import { CONTRACT_STATES, PAYMENT_LABEL, PAYMENT_STATUSES, QUOTE_LABEL, QUOTE_PAYMENT_LABEL, QUOTE_STATUSES, STATE_LABEL } from "@/lib/tracking-labels";

/**
 * عناصر صفحات التقارير (تُقسَّم إلى صفحات A4 بنفس محرك الوثائق): جداول تتكرر رؤوسها في كل صفحة،
 * وصفوف المجاميع تبقى مع آخر صف. تُطبَع على الورق الرسمي للشركة.
 */
export const reportCss = `
@page { size: A4; margin: 0; }
.sheet { --blue:#4fc7ec; --red:#d11a1a; --ink:#1b1f23; position:relative; color:var(--ink); font-size:10pt; line-height:1.5; font-weight:600; direction:rtl; text-align:right; }
.ltr { direction:ltr; unicode-bidi:isolate; display:inline-block; }
.rp-title { text-align:center; font-size:16pt; font-weight:800; margin:1mm 0 1mm; }
.rp-sub { text-align:center; font-size:9pt; color:#444; }
.rp-filters { text-align:center; font-size:8.5pt; color:#444; margin-top:.5mm; }
.rp-sum { display:grid; grid-template-columns:repeat(4,1fr); gap:2mm; margin:3.5mm 0 3mm; }
.rp-sum > div { border:1px solid #b9c3cc; border-radius:1.5mm; padding:1.4mm 2mm; background:#f6fbfe; }
.rp-sum .l { font-size:8pt; color:#555; font-weight:700; }
.rp-sum .v { font-size:11.5pt; font-weight:800; }
.rp-sum .s { font-size:7.5pt; color:#555; }
.rp-h { font-size:10.5pt; font-weight:800; margin:3mm 0 1.2mm; }
.rp-note { font-size:8pt; color:#555; margin:1.5mm 0 0; }
.rp-cols { display:grid; grid-template-columns:1fr 1fr; gap:4mm; }
table.rp { width:100%; border-collapse:collapse; table-layout:fixed; font-size:8.6pt; }
table.rp th { background:var(--blue); font-weight:800; padding:1mm; border:1px solid #333; line-height:1.3; }
table.rp td { border:1px solid #333; padding:.9mm 1.2mm; text-align:center; vertical-align:middle; }
table.rp td.t { text-align:right; }
table.rp td.n { direction:ltr; font-variant-numeric:tabular-nums; white-space:nowrap; }
table.rp td.nw { white-space:nowrap; font-size:10px; }                      /* الرقم والتواريخ: سطر واحد دائماً */
table.rp td.wrap { overflow-wrap:anywhere; word-break:break-word; font-size:12px; }  /* العميل والملاحظة: تلتف داخل الخانة */
table.rp tr { break-inside:avoid; }
table.rp tr.tot td { font-weight:800; background:#eef1f5; }
table.rp tr.cx td { color:#777; text-decoration:line-through; }
.rp-bar { display:flex; height:2.2mm; border-radius:1mm; overflow:hidden; background:#e5e7eb; margin-top:1mm; }
`;

const block = (key: string, node: ReactNode, keepWithNext = false): Item => ({ kind: "block", key, node, keepWithNext });
const L = ({ children }: { children: ReactNode }) => <span className="ltr">{children}</span>;
const sl = (d: string) => (d ? slashDate(d) : "—");
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

const Head = ({ d, boxes }: { d: ReportData; boxes: [string, string, string?][] }) => (
  <>
    <div className="rp-title">{d.title}</div>
    <div className="rp-sub">{d.companyName ? `${d.companyName} · ` : ""}تاريخ التقرير <L>{slashDate(d.generatedOn)}</L></div>
    {d.filters.length > 0 && <div className="rp-filters">{d.filters.join(" · ")}</div>}
    {boxes.length > 0 ? (
      <div className="rp-sum">
        {boxes.map(([l, v, s]) => <div key={l}><div className="l">{l}</div><div className="v"><L>{v}</L></div>{s && <div className="s">{s}</div>}</div>)}
      </div>
    ) : <div style={{ height: "2mm" }} />}
  </>
);

/** جدول صغير غير قابل للتقسيم: عنوان + جدول (وصف مجاميع اختياري في آخره) */
function Small({ title, cols, widths, rows, total }: { title: string; cols: string[]; widths?: string[]; rows: ReactNode[][]; total?: ReactNode[] }) {
  return (
    <div>{/* عنصر واحد (عنوان + جدول) كي تضعه الشبكة .rp-cols في عمود واحد */}
      <div className="rp-h">{title}</div>
      <table className="rp">
        {widths && <colgroup>{widths.map((w, i) => <col key={i} style={w ? { width: w } : undefined} />)}</colgroup>}
        <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j === 0 ? "t" : "n"}>{c}</td>)}</tr>)}
          {total && <tr className="tot">{total.map((c, j) => <td key={j} className={j === 0 ? "t" : "n"}>{c}</td>)}</tr>}
        </tbody>
      </table>
    </div>
  );
}

const table = (key: string, cols: [string, string?][], rows: ReactNode[], tailRows: number): Item => ({
  kind: "table", key, tableClass: "rp", tailRows,
  colgroup: <colgroup>{cols.map((c, i) => <col key={i} style={c[1] ? { width: c[1] } : undefined} />)}</colgroup>,
  head: <tr>{cols.map((c) => <th key={c[0]}>{c[0]}</th>)}</tr>,
  rows: rows as ReactNode[],
});

/** التقرير أفقي حين يضم قائمة العقود أو العروض: أعمدتها لا تتسع لعرض A4 العمودي */
export function reportLandscape(kind: ReportData["kind"], o: ReportOpts): boolean {
  return (kind === "contracts" || kind === "quotes") && o.sec.has("list");
}

/** عرض الأعمدة بالنسب على الصفحة الأفقية (table-layout:fixed). ما لا يظهر من الأعمدة يوزَّع عرضه على الباقي بالنسبة نفسها */
type ListCol<R> = { k: string; head: string; w: string; cls?: string; cell: (r: R, i: number) => ReactNode };

/* ---------------- العقود ---------------- */
function contractsItems(d: ContractsReport, o: ReportOpts): Item[] {
  const s = d.summary;
  const items: Item[] = [block("head", <Head d={d} boxes={o.sec.has("summary") ? [
    ["عدد العقود", String(s.count), "المعتمدة غير الملغاة"], ["إجمالي القيمة", money(s.total), "⃁ قبل الضريبة"],
    ["قيد التحصيل", money(s.outstanding), "المتبقي شامل الضريبة"], ["ملغاة", String(s.states.cancelled.count), `بقيمة ${money(s.states.cancelled.value)}`],
  ] : []} />, true)];

  if (o.sec.has("payments") || o.sec.has("states")) items.push(block("breakdown", (
    <div className="rp-cols">
      {o.sec.has("payments") && <Small title="حالة السداد" cols={["الحالة", "العدد", "القيمة"]} widths={["", "14mm", "30mm"]}
        rows={PAYMENT_STATUSES.map((k) => [PAYMENT_LABEL[k], s.payments[k].count, money(s.payments[k].value)])} />}
      {o.sec.has("states") && <Small title="حالة العقود" cols={["الحالة", "العدد", "القيمة"]} widths={["", "14mm", "30mm"]}
        rows={CONTRACT_STATES.map((k) => [STATE_LABEL[k], s.states[k].count, money(s.states[k].value)])} />}
    </div>
  )));

  if (o.sec.has("list")) {
    if (d.rows.length === 0) { items.push(block("empty", <p className="rp-note" style={{ textAlign: "center", fontSize: "10pt" }}>لا توجد عقود مطابقة.</p>)); return items; }
    items.push(block("list-h", <div className="rp-h">قائمة العقود ({d.rows.length})</div>, true));
    type R = (typeof d.rows)[number];
    const cols: ListCol<R>[] = [
      { k: "n", head: "#", w: "3%", cell: (_r, i) => i + 1 },
      // الرقم القديم سطراً ثانياً خافتاً فلا يتسع العمود
      { k: "serial", head: "رقم العقد", w: "12%", cls: "n nw", cell: (r) => <>{r.serialNumber ?? "مسودة"}{r.legacyNumber && <div dir="rtl" style={{ color: "#6b7280" }}>مرجع قديم: <bdi dir="ltr">{r.legacyNumber}</bdi></div>}</> },
      { k: "client", head: "العميل", w: "20%", cls: "t wrap", cell: (r) => r.clientName },
      ...(o.col.has("dates") ? [
        { k: "start", head: "البداية", w: "9%", cls: "n nw", cell: (r: R) => sl(r.startDate) },
        { k: "end", head: "النهاية", w: "9%", cls: "n nw", cell: (r: R) => sl(r.endDate) }] : []),
      ...(o.col.has("value") ? [{ k: "value", head: "القيمة", w: "8%", cls: "n", cell: (r: R) => money(r.total) }] : []),
      ...(o.col.has("status") ? [
        { k: "cs", head: "حالة العقد", w: "8%", cell: (r: R) => (r.state === "draft" ? "مسودة" : STATE_LABEL[r.contractState ?? "active"]) },
        { k: "pay", head: "السداد", w: "8%", cell: (r: R) => (r.state === "draft" ? "—" : r.payment === "unpaid" && r.remindOn ? <>مجدول <span className="ltr">{sl(r.remindOn)}</span></> : PAYMENT_LABEL[r.payment ?? "unpaid"]) }] : []),
      ...(o.col.has("agent") ? [{ k: "agent", head: "المندوب", w: "8%", cell: (r: R) => r.agentName || "—" }] : []),
      ...(o.col.has("notes") ? [{ k: "notes", head: "ملاحظة", w: "15%", cls: "t wrap", cell: (r: R) => r.note || "—" }] : []),
    ];
    const vi = cols.findIndex((c) => c.k === "value");
    items.push(table("rows", cols.map((c) => [c.head, c.w] as [string, string?]), [
      ...d.rows.map((r, i) => (
        <tr key={r.rootId} className={r.contractState === "cancelled" ? "cx" : ""}>
          {cols.map((c) => <td key={c.k} className={c.cls}>{c.cell(r, i)}</td>)}
        </tr>
      )),
      ...(vi >= 0 ? [<tr key="tot" className="tot"><td colSpan={vi}>الإجمالي (المعتمدة غير الملغاة)</td><td className="n">{money(s.total)}</td>{vi < cols.length - 1 && <td colSpan={cols.length - vi - 1} />}</tr>] : []),
    ], vi >= 0 ? 1 : 0));
  }
  items.push(block("note", <p className="rp-note">القيم قبل الضريبة. المجاميع تشمل العقود المعتمدة غير الملغاة فقط{s.excludedDrafts ? `، واستُبعدت ${s.excludedDrafts} مسودة` : ""}.{o.sec.has("list") ? " الأسطر المشطوبة عقود ملغاة." : ""}</p>));
  return items;
}

/* ---------------- عروض الأسعار ---------------- */
function quotesItems(d: QuotesReport, o: ReportOpts): Item[] {
  const s = d.summary;
  const items: Item[] = [block("head", <Head d={d} boxes={o.sec.has("summary") ? [
    ["عدد العروض", String(s.count), "المعتمدة"], ["إجمالي القيمة", money(s.total), "⃁ شامل الضريبة"],
    ["تم التعميد", String(s.statuses.approved.count), `بقيمة ${money(s.statuses.approved.value)}`], ["نسبة التعميد", pct(s.approvalRate), "من العروض المُرسَلة"],
  ] : []} />, true)];
  if (o.sec.has("statuses")) items.push(block("breakdown", <Small title="حالة العروض" cols={["الحالة", "العدد", "القيمة (شامل الضريبة)"]} widths={["", "20mm", "45mm"]}
    rows={QUOTE_STATUSES.map((k) => [QUOTE_LABEL[k], s.statuses[k].count, money(s.statuses[k].value)])} />));
  if (o.sec.has("list")) {
    if (d.rows.length === 0) { items.push(block("empty", <p className="rp-note" style={{ textAlign: "center", fontSize: "10pt" }}>لا توجد عروض مطابقة.</p>)); return items; }
    items.push(block("list-h", <div className="rp-h">قائمة العروض ({d.rows.length})</div>, true));
    type R = (typeof d.rows)[number];
    const cols: ListCol<R>[] = [
      { k: "n", head: "#", w: "3%", cell: (_r, i) => i + 1 },
      { k: "serial", head: "رقم العرض", w: "12%", cls: "n nw", cell: (r) => r.serialNumber ?? "مسودة" },
      { k: "client", head: "العميل", w: "22%", cls: "t wrap", cell: (r) => r.clientName },
      ...(o.col.has("date") ? [{ k: "date", head: "التاريخ", w: "9%", cls: "n nw", cell: (r: R) => sl(r.issueDate) }] : []),
      ...(o.col.has("value") ? [{ k: "value", head: "الإجمالي", w: "9%", cls: "n", cell: (r: R) => money(r.total) }] : []),
      ...(o.col.has("status") ? [{ k: "st", head: "الحالة", w: "10%", cell: (r: R) => (r.state === "draft" ? "مسودة" : QUOTE_LABEL[r.quoteStatus ?? "prepared"]) }] : []),
      ...(o.col.has("pay") ? [{ k: "pay", head: "الدفع", w: "8%", cell: (r: R) => QUOTE_PAYMENT_LABEL[r.quotePayment ?? "unpaid"] }] : []),
      ...(o.col.has("contract") ? [{ k: "ct", head: "العقد المرتبط", w: "12%", cls: "n nw", cell: (r: R) => (r.linkedContractRootId ? r.linkedContractSerial ?? "مسودة" : "—") }] : []),
      ...(o.col.has("notes") ? [{ k: "notes", head: "ملاحظة", w: "15%", cls: "t wrap", cell: (r: R) => r.note || "—" }] : []),
    ];
    const vi = cols.findIndex((c) => c.k === "value");
    items.push(table("rows", cols.map((c) => [c.head, c.w] as [string, string?]), [
      ...d.rows.map((r, i) => <tr key={r.rootId}>{cols.map((c) => <td key={c.k} className={c.cls}>{c.cell(r, i)}</td>)}</tr>),
      ...(vi >= 0 ? [<tr key="tot" className="tot"><td colSpan={vi}>الإجمالي (المعتمدة)</td><td className="n">{money(s.total)}</td>{vi < cols.length - 1 && <td colSpan={cols.length - vi - 1} />}</tr>] : []),
    ], vi >= 0 ? 1 : 0));
  }
  items.push(block("note", <p className="rp-note">القيم شاملة الضريبة. المجاميع تشمل العروض المعتمدة فقط{s.excludedDrafts ? `، واستُبعدت ${s.excludedDrafts} مسودة` : ""}.</p>));
  return items;
}

/* ---------------- المناديب ---------------- */
function agentsItems(d: AgentsReport, o: ReportOpts): Item[] {
  const items: Item[] = [block("head", <Head d={d} boxes={o.sec.has("summary") ? [
    ["المناديب", String(d.agents.length)], ["إجمالي العمولات", money(d.totals.commission), "⃁"],
    ["المُسلَّم", money(d.totals.paid)], ["المحفوظ للمناديب (الرصيد)", money(d.totals.balance)],
  ] : []} />, true)];
  if (d.agents.length === 0) { items.push(block("empty", <p className="rp-note" style={{ textAlign: "center", fontSize: "10pt" }}>لا يوجد مناديب.</p>)); return items; }
  if (o.sec.has("agents")) {
    items.push(block("a-h", <div className="rp-h">ملخص المناديب</div>, true));
    items.push(table("agents", [["المندوب"], ["عقوده", "14mm"], ["قيمة العقود", "27mm"], ["العمولة", "25mm"], ["المُسلَّم", "25mm"], ["الرصيد", "25mm"]], [
      ...d.agents.map((a) => (
        <tr key={a.id}><td className="t">{a.name}{a.active ? "" : " (موقوف)"}</td><td>{a.contracts}</td><td className="n">{money(a.baseTotal)}</td>
          <td className="n">{money(a.commissionTotal)}</td><td className="n">{money(a.paidTotal)}</td><td className="n">{money(a.balance)}</td></tr>
      )),
      <tr key="tot" className="tot"><td colSpan={3}>الإجمالي</td><td className="n">{money(d.totals.commission)}</td><td className="n">{money(d.totals.paid)}</td><td className="n">{money(d.totals.balance)}</td></tr>,
    ], 1));
  }
  if (o.sec.has("lines") && d.lines.length > 0) {
    items.push(block("l-h", <div className="rp-h">تفاصيل العمولات حسب العقد</div>, true));
    items.push(table("lines", [["المندوب", "24mm"], ["رقم العقد", "29mm"], ["العميل"], ["القيمة", "21mm"], ["%", "9mm"], ["العمولة", "20mm"], ["المُسلَّم", "20mm"], ["الرصيد", "20mm"]],
      d.lines.map((l) => (
        <tr key={l.rootId} className={l.contractState === "cancelled" ? "cx" : ""}>
          <td className="t">{l.agentName}</td><td className="n">{l.serialNumber ?? "مسودة"}</td><td className="t">{l.clientName}</td>
          <td className="n">{money(l.base)}</td><td className="n">{l.fixedAmount != null ? "ثابت" : l.percent}</td><td className="n">{money(l.amount)}</td>
          <td className="n">{l.official ? money(l.paid) : "—"}</td><td className="n">{l.official ? money(l.balance) : "متوقعة"}</td>
        </tr>
      )), 0));
    items.push(block("note", <p className="rp-note">العمولة = قيمة العقد (قبل الضريبة) × النسبة. «متوقعة»: العقد لم يُعتمد بعد. الأسطر المشطوبة عقود ملغاة.</p>));
  }
  return items;
}

/* ---------------- حالة المنشأة (نظرة عامة) ---------------- */
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
/** تاريخ اليوم بتوقيت الرياض (UTC+3 بلا توقيت صيفي) من طابع زمني */
const riyadhDay = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3600_000).toISOString().slice(0, 10);
const SUPPORT_STATUSES = ["scheduled", "done", "missed"] as const;
const SUPPORT_LABEL: Record<(typeof SUPPORT_STATUSES)[number], string> = { scheduled: "مجدولة", done: "مكتملة", missed: "لم تتم" };
/** مجموع أعمدة الأرقام لصف «الإجمالي» */
const sum = <T,>(rows: T[], keys: (keyof T)[]) => keys.map((key) => rows.reduce((t, r) => t + Number(r[key]), 0));

function overviewItems(d: OverviewReport, o: ReportOpts): Item[] {
  const k = d.dash;
  const items: Item[] = [
    block("head", <Head d={d} boxes={o.sec.has("summary") && k ? [
      [`عقود ${k.year}`, money(k.contracts.value), `${k.contracts.count} عقداً · قبل الضريبة`], [`عروض الأسعار ${k.year}`, money(k.quotes.value), `${k.quotes.count} عرضاً · شامل الضريبة ${money(k.quotes.withVat)}`],
      ["عقود فعّالة سارية", String(k.active.count), `بقيمة ${money(k.active.value)}`], ["قيد التحصيل", money(k.payments.outstanding), "المتبقي شامل الضريبة"],
    ] : []} />),
  ];
  if (k) items.push(...dashItems(k, o));
  if (o.sec.has("visits") && d.visits) {
    const v = d.visits, n = v.now;
    items.push(block("visits", <>
      {v.months.length
        ? <Small title={`الزيارات الدورية ${d.year}`} cols={["الشهر", "الزيارات", "منجزة", "بملاحظات", "لم تُنجز", "متأخرة", "قادمة"]} widths={["", "18mm", "18mm", "18mm", "18mm", "18mm", "18mm"]}
            rows={v.months.map((m) => [MONTHS[m.month - 1], m.total, m.clear, m.notes, m.missed, m.overdue, m.upcoming])}
            total={["الإجمالي", ...sum(v.months, ["total", "clear", "notes", "missed", "overdue", "upcoming"])]} />
        : <><div className="rp-h">الزيارات الدورية {d.year}</div><p className="rp-note">لا توجد زيارات دورية في هذه السنة.</p></>}
      {n && <p className="rp-note">اليوم: <L>{n.today}</L> زيارة مجدولة، وأُنجز <L>{n.completed}</L>. المتبقي هذا الشهر <L>{n.remaining}</L>، والمتأخر <L>{n.overdue}</L>.</p>}
      <p className="rp-note">«متأخرة»: ما زالت مجدولة وفات موعدها. لا تُحسب الزيارات المجدولة لعقود غير فعّالة.</p>
    </>));
  }
  if (o.sec.has("inspections") && d.inspections) {
    const s = d.inspections, n = s.now;
    items.push(block("inspections", <>
      {s.months.length
        ? <Small title={`معاينات المواقع ${d.year}`} cols={["الشهر", "المعاينات", INSPECTION_LABEL.scheduled, INSPECTION_LABEL.done, INSPECTION_LABEL.accepted, INSPECTION_LABEL.rejected, "تحوّلت لعقد"]} widths={["", "18mm", "16mm", "20mm", "16mm", "16mm", "20mm"]}
            rows={s.months.map((m) => [MONTHS[m.month - 1], m.total, m.scheduled, m.done, m.accepted, m.rejected, m.converted])}
            total={["الإجمالي", ...sum(s.months, ["total", "scheduled", "done", "accepted", "rejected", "converted"])]} />
        : <><div className="rp-h">معاينات المواقع {d.year}</div><p className="rp-note">لا توجد معاينات في هذه السنة.</p></>}
      {n && <p className="rp-note">اليوم: <L>{n.today}</L> معاينة مجدولة، و<L>{n.overdue}</L> متأخرة لم تُنفذ.</p>}
    </>));
    if (s.reasons.length) items.push(block("reject", <Small title={`أكثر أسباب رفض المعاينات ${d.year}`} cols={["السبب", "العدد"]} widths={["", "20mm"]} rows={s.reasons.map((r) => [r.reason, r.n])} />));
  }
  if (o.sec.has("supports") && d.supports) {
    const list = d.supports;
    const amt = (f: (s: (typeof list)[number]) => boolean) => list.filter(f).reduce((t, s) => t + Number(s.amount), 0);
    items.push(block("supports", list.length ? (
      <div className="rp-cols">
        <Small title={`المساندة ${d.year}`} cols={["الحالة", "العدد"]} widths={["", "18mm"]}
          rows={SUPPORT_STATUSES.map((st) => [SUPPORT_LABEL[st], list.filter((s) => s.status === st).length])} total={["الإجمالي", list.length]} />
        <Small title="بدلات المساندة" cols={["البند", "المبلغ"]} widths={["", "32mm"]}
          rows={[["المدفوع", money(amt((s) => s.paid))], ["غير المدفوع", money(amt((s) => !s.paid))]]} total={["الإجمالي", money(amt(() => true))]} />
      </div>
    ) : <><div className="rp-h">المساندة {d.year}</div><p className="rp-note">لا توجد مواعيد مساندة في هذه السنة.</p></>, list.length > 0));
    if (list.length) {
      items.push(block("supports-h", <div className="rp-h">تفاصيل المساندة ({list.length})</div>, true));
      items.push(table("supports-list", [["التاريخ", "20mm"], ["الهجري", "36mm"], ["المندوب"], ["المركز"], ["الحالة", "17mm"], ["البدل", "20mm"], ["السداد", "19mm"], ["الإثبات", "14mm"]], [
        ...list.map((s) => (
          <tr key={s.id} className={s.status === "missed" ? "cx" : ""}>
            <td className="n">{sl(s.iso)}</td><td style={{ whiteSpace: "nowrap" }}>{hijriLabel(s.iso)}</td><td className="t">{s.agent}</td><td className="t">{s.center || "—"}</td>
            <td>{SUPPORT_LABEL[s.status]}</td><td className="n">{money(Number(s.amount))}</td><td>{s.paid ? "مدفوع" : "غير مدفوع"}</td><td>{s.proof ? "مرفق" : "—"}</td>
          </tr>
        )),
        <tr key="tot" className="tot"><td colSpan={5}>إجمالي البدلات</td><td className="n">{money(amt(() => true))}</td><td colSpan={2} /></tr>,
      ], 1));
      items.push(block("supports-note", <p className="rp-note">مناوبة 24 ساعة لدى الدفاع المدني. البدل بالريال. الأسطر المشطوبة مواعيد لم تتم.</p>));
    }
  }
  if (o.sec.has("tickets") && d.tickets) {
    const list = d.tickets;
    const open = list.filter((t) => t.status !== "resolved");
    items.push(block("tickets", list.length ? <>
      <div className="rp-cols">
        <Small title={`البلاغات ${d.year} حسب الحالة`} cols={["الحالة", "العدد"]} widths={["", "18mm"]}
          rows={TICKET_STATUSES.map((s) => [TICKET_LABEL[s], list.filter((t) => t.status === s).length])} total={["الإجمالي", list.length]} />
        <Small title="المفتوحة حسب الأولوية" cols={["الأولوية", "العدد"]} widths={["", "18mm"]}
          rows={TICKET_PRIORITIES.map((p) => [PRIORITY_LABEL[p], open.filter((t) => t.priority === p).length])} total={["المفتوحة", open.length]} />
      </div>
    </> : <><div className="rp-h">البلاغات {d.year}</div><p className="rp-note">لا توجد بلاغات في هذه السنة.</p></>, list.length > 0));
    if (list.length) {
      // كل بلاغات السنة: المفتوحة أولاً (الأحدث فالأقدم)، ثم المحلولة
      const rows = [...open, ...list.filter((t) => t.status === "resolved")];
      items.push(block("tickets-h", <div className="rp-h">تفاصيل البلاغات ({list.length})</div>, true));
      items.push(table("tickets-list", [["الرقم", "12mm"], ["العميل", "30mm"], ["الموقع", "33mm"], ["وصف البلاغ"], ["الأولوية", "15mm"], ["الحالة", "21mm"], ["المستلم", "15mm"], ["التاريخ", "19mm"]],
        rows.map((t) => (
          <tr key={t.id}><td className="n">{t.number}</td><td className="t">{t.client}</td><td className="t">{t.location || "—"}</td><td className="t">{t.description}</td>
            <td>{PRIORITY_LABEL[t.priority]}</td><td>{TICKET_LABEL[t.status]}</td><td>{t.receiver}</td>
            <td className="n">{sl(riyadhDay(t.createdAt))}</td></tr>
        )), 0));
    }
  }
  if (k) items.push(block("note", <p className="rp-note">الأرقام من الوثائق المعتمدة الحالية فقط. العقود الملغاة تُستثنى من القيم والسداد. الحالات تعكس الوضع وقت إصدار التقرير.</p>));
  return items;
}

/** أقسام ملخص الأعمال (تحتاج أرقام اللوحة) */
function dashItems(k: NonNullable<OverviewReport["dash"]>, o: ReportOpts): Item[] {
  const items: Item[] = [];
  if (o.sec.has("payments")) items.push(block("two", (
    <div className="rp-cols">
      <Small title="حالة السداد (غير الملغاة)" cols={["الحالة", "العدد", "القيمة"]} widths={["", "14mm", "30mm"]} rows={PAYMENT_STATUSES.map((p) => [PAYMENT_LABEL[p], k.payments[p].count, money(k.payments[p].value)])} />
      <Small title="حالة العقود (كل المعتمدة)" cols={["الحالة", "العدد", "القيمة"]} widths={["", "14mm", "30mm"]} rows={CONTRACT_STATES.map((s) => [STATE_LABEL[s], k.states[s].count, money(k.states[s].value)])} />
    </div>
  )));
  if (o.sec.has("quotes")) items.push(block("quotes", <Small title={`حالة عروض الأسعار ${k.year} · نسبة التعميد ${pct(k.approvalRate)}`} cols={["الحالة", "العدد", "القيمة قبل الضريبة", "شامل الضريبة"]} widths={["", "16mm", "38mm", "38mm"]}
    rows={QUOTE_STATUSES.map((s) => [QUOTE_LABEL[s], k.quoteStatuses[s].count, money(k.quoteStatuses[s].value), money(k.quoteStatuses[s].withVat)])} />));
  if (o.sec.has("months")) items.push(block("months", <Small title={`القيمة الشهرية ${k.year}`} cols={["الشهر", "عقود", "قيمة العقود", "عروض", "قيمة العروض"]} widths={["", "14mm", "36mm", "14mm", "36mm"]}
    rows={k.months.map((m) => [MONTHS[m.month - 1], m.contracts, money(m.contractsValue), m.quotes, money(m.quotesValue)])} />));
  if (o.sec.has("activities") && k.activities.length) items.push(block("acts", <Small title={`العقود حسب نشاط المنشأة ${k.year}`} cols={["النشاط", "العدد", "القيمة"]} widths={["", "16mm", "36mm"]} rows={k.activities.map((a) => [a.name, a.count, money(a.value)])} />));
  if (o.sec.has("expiring")) items.push(block("expiring", k.expiring.length
    ? <Small title="عقود تنتهي خلال 60 يوماً" cols={["رقم العقد", "العميل", "تاريخ الانتهاء", "المتبقي"]} widths={["30mm", "", "26mm", "20mm"]} rows={k.expiring.map((e) => [<L key="s">{e.serial}</L>, e.client, sl(e.endDate), `${e.daysLeft} يوماً`])} />
    : <><div className="rp-h">عقود تنتهي خلال 60 يوماً</div><p className="rp-note">لا توجد عقود قاربت على الانتهاء.</p></>));
  if (o.sec.has("commissions")) items.push(block("comm", <Small title="عمولات المناديب" cols={["البند", "المبلغ"]} widths={["", "40mm"]}
    rows={[["إجمالي العمولات", money(k.commissions.total)], ["المُسلَّم", money(k.commissions.paid)], ["المحفوظ للمناديب (الرصيد)", money(k.commissions.balance)]]} />));
  return items;
}

export function reportItems(d: ReportData, o: ReportOpts = parseReportOpts(d.kind)): Item[] {
  switch (d.kind) {
    case "contracts": return contractsItems(d, o);
    case "quotes": return quotesItems(d, o);
    case "agents": return agentsItems(d, o);
    case "overview": return overviewItems(d, o);
  }
}

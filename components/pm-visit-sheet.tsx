"use client";
import { useMemo, type ReactNode } from "react";
import { PagedDocument, type Item } from "./paged-document";
import { LAYOUT } from "./document-sheet";
import { FREQUENCY_LABEL, groupItems, RESULT_LABEL, type PmVisitDetail } from "@/lib/pm-types";
import { nowRiyadh, slashDate } from "@/lib/dates";

const css = `
.sheet { --blue:#4fc7ec; --ink:#1b1f23; position:relative; color:var(--ink); font-size:10pt; line-height:1.55; font-weight:600; direction:rtl; text-align:right; }
.ltr { direction:ltr; unicode-bidi:isolate; display:inline-block; }
.pm-title { text-align:center; font-size:17pt; font-weight:800; margin:1mm 0 .5mm; }
.pm-sub { text-align:center; font-size:9.5pt; color:#444; margin-bottom:3mm; }
.pm-h { font-size:11pt; font-weight:800; margin:3mm 0 1.2mm; border-bottom:2px solid var(--blue); padding-bottom:.6mm; }
.pm-kv, .pm-tbl { width:100%; border-collapse:collapse; table-layout:fixed; }
.pm-kv td { border:1px solid #b9c3cc; padding:1.1mm 2mm; vertical-align:top; word-break:break-word; }
.pm-kv td.k { width:20%; background:#f1f8fc; color:#33414a; font-size:9pt; }
.pm-tbl th { background:#e8f5fb; border:1px solid #9fb4c0; padding:1mm 1.6mm; font-size:9pt; text-align:center; }
.pm-tbl td { border:1px solid #b9c3cc; padding:1mm 1.6mm; vertical-align:top; word-break:break-word; }
.pm-tbl td.c { text-align:center; white-space:nowrap; }
.pm-fail { color:#b91c1c; font-weight:800; }
.pm-notes { border:1px solid #b9c3cc; border-radius:1.5mm; padding:2mm 2.5mm; white-space:pre-wrap; }
.pm-photos { display:grid; grid-template-columns:1fr 1fr; gap:3mm; margin-bottom:3mm; }
.pm-photos .ph { height:58mm; border:1px solid #b9c3cc; border-radius:1.5mm; display:flex; align-items:center; justify-content:center; overflow:hidden; background:#f6f8fa; }
.pm-photos img { max-width:100%; max-height:100%; object-fit:contain; }
.pm-photos .cap { text-align:center; font-size:8.5pt; margin-top:.8mm; color:#33414a; }
.pm-sign { display:grid; grid-template-columns:1fr 1fr; gap:6mm; }
.pm-sign > div { border:1px solid #b9c3cc; border-radius:1.5mm; padding:2mm 2.5mm; min-height:34mm; }
.pm-sign .k { font-size:9pt; color:#33414a; }
.pm-sign img { display:block; height:22mm; max-width:100%; object-fit:contain; margin:1mm auto 0; }
`;

const Row = ({ cells }: { cells: [string, ReactNode][] }) => (
  <tr>{cells.flatMap(([k, v], i) => [<td key={`k${i}`} className="k">{k}</td>, <td key={`v${i}`} colSpan={cells.length === 1 ? 3 : undefined}>{v || "—"}</td>])}</tr>
);
const block = (key: string, node: ReactNode, keepWithNext = false): Item => ({ kind: "block", key, node, keepWithNext });
const file = (id: string) => `/api/pm/attachments/${id}`;

/** عناصر التقرير. يصل إلى العميل: لا اسم داخلي للعقد ولا ملاحظات الجدول الداخلية */
export function pmVisitItems(v: PmVisitDetail): Item[] {
  const items: Item[] = [];
  const done = v.completedAt ? nowRiyadh(new Date(v.completedAt)) : null;
  const failed = v.items.filter((i) => i.result === "fail");
  items.push(block("head", (
    <>
      <div className="pm-title">تقرير زيارة صيانة وقائية</div>
      <div className="pm-sub">{v.title} · {FREQUENCY_LABEL[v.frequency]}</div>
      <table className="pm-kv"><tbody>
        <Row cells={[["العميل", v.clientName], ["الموقع", v.siteName]]} />
        {v.address && <Row cells={[["العنوان", v.address]]} />}
        <Row cells={[["موعد الزيارة", slashDate(v.date)], ["اكتملت في", done && <>{slashDate(done.today)} <span className="ltr">{done.time}</span></>]]} />
        <Row cells={[["الفني", v.technicianName], ["النتيجة", failed.length ? <span className="pm-fail">{`${failed.length} من ${v.items.length} بها خلل`}</span> : `كل البنود سليمة (${v.items.length})`]]} />
      </tbody></table>
    </>
  )));

  groupItems(v.items).forEach((g, gi) => {
    items.push(block(`g${gi}`, <div className="pm-h">{g.label}</div>, true));
    items.push({
      kind: "table", key: `t${gi}`, tableClass: "pm-tbl", tailRows: 1,
      colgroup: <colgroup><col style={{ width: "8mm" }} /><col /><col style={{ width: "20mm" }} /><col style={{ width: "62mm" }} /></colgroup>,
      head: <tr><th>#</th><th>بند الفحص</th><th>النتيجة</th><th>ملاحظة</th></tr>,
      rows: g.items.map((i, n) => (
        <tr key={i.id}><td className="c">{n + 1}</td><td>{i.label}</td><td className={`c ${i.result === "fail" ? "pm-fail" : ""}`}>{RESULT_LABEL[i.result]}</td><td>{i.note}</td></tr>
      )),
    });
  });

  if (v.notes.trim()) items.push(block("notes", (<><div className="pm-h">ملاحظات الفني</div><div className="pm-notes">{v.notes.trim()}</div></>)));

  const photos = failed.flatMap((i) => i.photos.map((p) => ({ id: p.id, caption: `${i.elevatorLabel} — ${i.label}` })));
  for (let p = 0; p < photos.length; p += 2)
    items.push(block(`ph${p}`, (
      <>
        {p === 0 && <div className="pm-h">صور البنود التي بها خلل ({photos.length})</div>}
        <div className="pm-photos">
          {photos.slice(p, p + 2).map((ph) => (
            <figure key={ph.id} style={{ margin: 0 }}>
              <div className="ph"><img src={file(ph.id)} alt={ph.caption} /></div>
              <figcaption className="cap">{ph.caption}</figcaption>
            </figure>
          ))}
        </div>
      </>
    )));

  items.push(block("sign", (
    <>
      <div className="pm-h">الاعتماد</div>
      <div className="pm-sign">
        <div><span className="k">الفني المنفّذ</span><br />{v.technicianName}</div>
        <div>
          <span className="k">{v.signatureId ? "توقيع العميل أو من ينوب عنه" : "تعذّر توقيع العميل"}</span><br />
          {v.signatureId ? <>{v.signoffName}<img src={file(v.signatureId)} alt="توقيع العميل" /></> : v.absentReason}
        </div>
      </div>
    </>
  )));
  return items;
}

/** صفحات التقرير على الورق الرسمي (للطباعة فقط: /print/pm) */
export function PmVisitSheet({ data, letterheadUrl }: { data: PmVisitDetail; letterheadUrl: string | null }) {
  const items = useMemo(() => pmVisitItems(data), [data]);
  return <PagedDocument items={items} extraCss={css} headerMm={LAYOUT.headerMm} footerMm={LAYOUT.footerMm} sideMm={LAYOUT.sideMm} letterheadUrl={letterheadUrl} watermark={false} />;
}

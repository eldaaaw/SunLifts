"use client";
import { useMemo, type ReactNode } from "react";
import { PagedDocument, type Item } from "./paged-document";
import { LAYOUT } from "./document-sheet";
import { CHECK_LABEL, DEFAULT_CHECK_ITEMS, INSPECTION_LABEL, type CheckItem, type InspectionFull } from "@/lib/inspection-types";
import { contractTotals, money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";

const css = `
.sheet { --blue:#4fc7ec; --ink:#1b1f23; position:relative; color:var(--ink); font-size:10pt; line-height:1.55; font-weight:600; direction:rtl; text-align:right; }
.ltr { direction:ltr; unicode-bidi:isolate; display:inline-block; }
.in-title { text-align:center; font-size:17pt; font-weight:800; margin:1mm 0 .5mm; }
.in-sub { text-align:center; font-size:9.5pt; color:#444; margin-bottom:3mm; }
.in-h { font-size:11pt; font-weight:800; margin:3mm 0 1.2mm; border-bottom:2px solid var(--blue); padding-bottom:.6mm; }
.in-kv { width:100%; border-collapse:collapse; table-layout:fixed; }
.in-kv td { border:1px solid #b9c3cc; padding:1.1mm 2mm; vertical-align:top; word-break:break-word; }
.in-kv td.k { width:24%; background:#f1f8fc; color:#33414a; font-size:9pt; }
.in-tbl { width:100%; border-collapse:collapse; table-layout:fixed; }
.in-tbl th { background:#e8f5fb; border:1px solid #9fb4c0; padding:1mm 1.6mm; font-size:9pt; text-align:center; }
.in-tbl td { border:1px solid #b9c3cc; padding:1mm 1.6mm; vertical-align:top; word-break:break-word; }
.in-tbl td.c { text-align:center; white-space:nowrap; }
.st-issue { color:#b45309; font-weight:800; }
.in-notes { border:1px solid #b9c3cc; border-radius:1.5mm; padding:2mm 2.5mm; white-space:pre-wrap; }
.in-photos { display:grid; grid-template-columns:1fr 1fr; gap:3mm; }
.in-photos .cap { text-align:center; font-size:8.5pt; margin-top:.8mm; color:#33414a; }
.in-photos .ph { height:58mm; border:1px solid #b9c3cc; border-radius:1.5mm; display:flex; align-items:center; justify-content:center; overflow:hidden; background:#f6f8fa; }
.in-photos img { max-width:100%; max-height:100%; object-fit:contain; }
`;

// خلية واحدة في الصف تمتد على عرض الجدول (4 أعمدة)
const Row = ({ cells }: { cells: [string, ReactNode][] }) => (
  <tr>{cells.flatMap(([k, v], i) => [<td key={`k${i}`} className="k">{k}</td>, <td key={`v${i}`} colSpan={cells.length === 1 ? 3 : undefined}>{v === "" || v == null ? "—" : v}</td>])}</tr>
);
const Num = ({ v }: { v?: string | number | null }) => (v === "" || v == null ? <>—</> : <span className="ltr">{v}</span>);
const block = (key: string, node: ReactNode, keepWithNext = false): Item => ({ kind: "block", key, node, keepWithNext });

export function inspectionItems(i: InspectionFull, template: CheckItem[] = DEFAULT_CHECK_ITEMS): Item[] {
  const d = i.data, items: Item[] = [];
  const total = contractTotals(d).subtotal;
  const day = i.scheduledAt ? slashDate(i.scheduledAt.slice(0, 10)) : "";
  const hm = i.scheduledAt ? i.scheduledAt.slice(11, 16) : "";

  items.push(block("head", (
    <>
      <div className="in-title">تقرير معاينة موقع</div>
      <div className="in-sub">رقم <span className="ltr">{i.serial}</span> · {INSPECTION_LABEL[i.status]}</div>
      <div className="in-h">بيانات الزيارة</div>
      <table className="in-kv"><tbody>
        <Row cells={[["الموعد", day ? <>{day} <span className="ltr">{hm}</span></> : ""], ["المعاين", i.inspector]]} />
        <Row cells={[["الموقع", i.projectLocation], ["اسم المبنى / المنشأة", d.buildingName ?? ""]]} />
        <Row cells={[["نشاط المنشأة", d.activity ?? ""], ["عدد الأدوار", d.floors ?? ""]]} />
        <Row cells={[["رابط الموقع", i.mapUrl ? <span className="ltr" style={{ fontSize: "8pt" }}>{i.mapUrl}</span> : ""]]} />
        {i.agentName && <Row cells={[["المندوب", i.agentName], ["نسبة العمولة", i.commissionPercent != null ? `${i.commissionPercent}%` : ""]]} />}
      </tbody></table>
    </>
  ), true));

  items.push(block("party", (
    <>
      <div className="in-h">{d.hasOwner && d.ownerName ? "المالك والمستفيد" : "بيانات العميل"}</div>
      <table className="in-kv"><tbody>
        {d.hasOwner && d.ownerName ? <Row cells={[["المالك", d.ownerName], ["المستفيد", i.client.name]]} /> : <Row cells={[["العميل", i.client.name], ["جهة التواصل", i.client.contactPerson]]} />}
        <Row cells={[["الجوال", <Num key="p" v={i.client.phone} />], ["العنوان", i.client.address]]} />
        <Row cells={[["الرقم الضريبي", <Num key="v" v={i.client.vatNumber} />], ["السجل التجاري", d.partyIsCompany ? <Num key="c" v={d.crNumber} /> : "—"]]} />
      </tbody></table>
    </>
  )));

  items.push(block("lifts", (
    <>
      <div className="in-h">المصاعد والقيمة المتوقعة</div>
      <table className="in-kv"><tbody>
        <Row cells={[["عدد المصاعد", <Num key="n" v={d.elevatorsCount} />], ["نوع المصعد", d.elevatorType ?? ""]]} />
        <Row cells={[["عدد الوقفات", <Num key="s" v={d.stops} />], ["الحمولة", d.capacity ?? ""]]} />
        <Row cells={[["نوع الباب", d.doorType ?? ""], ["حجم الباب", d.doorSize ?? ""]]} />
        <Row cells={[["قيمة المصعد الواحد", d.pricePerElevator != null ? <span className="ltr">{money(d.pricePerElevator)}</span> : ""], ["الإجمالي المتوقع", total ? <span className="ltr">{money(total)}</span> : ""]]} />
        {(d.startDate || d.endDate) && <Row cells={[["بداية العقد المتوقعة", d.startDate ? slashDate(d.startDate) : ""], ["نهاية العقد المتوقعة", d.endDate ? slashDate(d.endDate) : ""]]} />}
      </tbody></table>
    </>
  )));

  const checks = d.checks ?? {};
  // ترتيب القالب أولاً، ثم أي بنود قديمة حُذفت من القالب (باسمها المحفوظ وقت المعاينة)
  const order = [...template.map((t) => t.id), ...Object.keys(checks).filter((id) => !template.some((t) => t.id === id))];
  const labelOf = (id: string) => checks[id]?.label || template.find((t) => t.id === id)?.label || DEFAULT_CHECK_ITEMS.find((t) => t.id === id)?.label || "بند";
  const answered = order.filter((id) => checks[id]).map((id, k) => ({ label: labelOf(id), k, c: checks[id] }));
  if (answered.length)
    items.push({
      kind: "table", key: "checks", tableClass: "in-tbl", tailRows: 1,
      colgroup: <colgroup><col style={{ width: "8mm" }} /><col /><col style={{ width: "22mm" }} /><col style={{ width: "55mm" }} /></colgroup>,
      head: <tr><th>#</th><th>بند الفحص</th><th>الحالة</th><th>ملاحظة</th></tr>,
      rows: answered.map(({ label, k, c }) => (
        <tr key={k}><td className="c">{k + 1}</td><td>{label}</td><td className={`c ${c!.s === "issue" ? "st-issue" : ""}`}>{CHECK_LABEL[c!.s]}</td><td>{c!.note ?? ""}</td></tr>
      )),
    });

  if (i.status === "rejected" && d.rejectReason?.trim()) items.push(block("reject", (<><div className="in-h">سبب الرفض</div><div className="in-notes">{d.rejectReason.trim()}</div></>)));

  if (d.notes?.trim()) items.push(block("notes", (<><div className="in-h">ملاحظات المعاينة</div><div className="in-notes">{d.notes.trim()}</div></>)));

  for (let p = 0; p < i.photos.length; p += 2) {
    const grp = i.photos.slice(p, p + 2);
    items.push(block(`ph${p}`, (
      <>
        {p === 0 && <div className="in-h">صور الموقع ({i.photos.length})</div>}
        <div className="in-photos" style={{ marginBottom: "3mm" }}>
          {grp.map((ph) => (
            <figure key={ph.id} style={{ margin: 0 }}>
              <div className="ph"><img src={`/api/inspection-photos/${ph.id}`} alt={ph.caption} /></div>
              {ph.caption && <figcaption className="cap">{ph.caption}</figcaption>}
            </figure>
          ))}
        </div>
      </>
    )));
  }
  return items;
}

/** صفحات تقرير المعاينة على الورق الرسمي (للطباعة فقط: /print/inspection) */
export function InspectionSheet({ data, letterheadUrl, template }: { data: InspectionFull; letterheadUrl: string | null; template?: CheckItem[] }) {
  const items = useMemo(() => inspectionItems(data, template), [data, template]);
  return <PagedDocument items={items} extraCss={css} headerMm={LAYOUT.headerMm} footerMm={LAYOUT.footerMm} sideMm={LAYOUT.sideMm} letterheadUrl={letterheadUrl} watermark={false} />;
}

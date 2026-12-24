"use client";
import { useMemo, type ReactNode } from "react";
import { PagedDocument, type Item } from "./paged-document";
import { quotedCompany } from "@/lib/company-identity";
import { attachmentCss } from "./attachment-items";
import { LAYOUT, sheetCss } from "./document-sheet";

/**
 * خطاب إخلاء مسؤولية عن رفض أعمال الصيانة: بنفس محرك الوثائق وشكلها (الخط والهوامش والورق الرسمي وأنماط مرفقات العقد).
 * المتغيرات بالأحمر كبقية الوثائق. التوقيعات خانات فارغة تُملأ يدوياً (إقرار العميل يُوقَّع على الورقة نفسها).
 */
export type DisclaimerData = {
  date: string;            // 2026/10/24
  clientName: string;
  buildingName: string;
  contractNumber: string;
  /** مصعد واحد أو أكثر: تتبعه صيغة الإفراد أو الجمع في نص الخطاب */
  elevatorSerials: string[];
  defects: string;
  letterheadUrl: string | null;
  /** اسم المنشأة من «بيانات المنشأة» (lib/disclaimer.ts يرفض الإصدار إن نقصت هويتها) */
  companyName: string;
};

const css = `
.d-meta { font-weight:700; margin:0 0 4mm; line-height:1.9; }
.d-defects { margin:0 0 3mm; padding:2mm 3mm; border:1px solid #1b1f23; white-space:pre-wrap; text-align:justify; line-height:1.75; font-weight:700; }
.d-sign { display:grid; grid-template-columns:1fr 1fr; gap:8mm; margin:6mm 0 5mm; font-weight:800; }
.d-ack { border-top:1px solid #1b1f23; padding-top:3mm; break-inside:avoid; }
.d-ack .grid { display:grid; grid-template-columns:1fr 1fr; gap:3mm 8mm; margin-top:4mm; font-weight:800; }
`;
const V = ({ v }: { v: string }) => <span className="var">{v || "…………"}</span>;
const line = "________________";
const block = (key: string, node: ReactNode): Item => ({ kind: "block", key, node });

function items(d: DisclaimerData): Item[] {
  const many = d.elevatorSerials.length > 1;
  return [
    block("head", (
      <>
        {/* «الموضوع» هو عنوان الخطاب (لا عنوان كبير يكرره) */}
        <div className="d-meta" style={{ marginTop: "4mm" }}>
          <div>الموضوع: إخلاء مسؤولية عن رفض أعمال صيانة المصاعد</div>
          <div>التاريخ: <span className="ltr"><V v={d.date} /></span></div>
          <div>السادة / <V v={d.clientName} /> المحترمين</div>
          <div>{d.buildingName.includes("،") ? "المباني" : "اسم المبنى"}: <V v={d.buildingName} /></div>
          <div>رقم عقد الصيانة: <span className="ltr"><V v={d.contractNumber} /></span></div>
        </div>
      </>
    )),
    block("body", (
      <>
        <p className="a-p a-bold">السلام عليكم ورحمة الله وبركاته،</p>
        <p className="a-p">
          نفيدكم بأنه خلال الفحص بتاريخ <span className="ltr"><V v={d.date} /></span>، تبيّن وجود الأعطال التالية في {many ? "المصاعد ذات الأرقام التسلسلية" : "المصعد ذو الرقم التسلسلي"}{" "}
          {d.elevatorSerials.map((s, i) => <span key={s}>{i > 0 && "، "}<span className="ltr"><V v={s} /></span></span>)}:
        </p>
        <div className="d-defects">{d.defects}</div>
        <p className="a-p">وقد أُبلغتم بضرورة إصلاحها والمخاطر المترتبة على عدم معالجتها، إلا أنكم رفضتم تنفيذ الأعمال المطلوبة.</p>
        <p className="a-p">
          {many
            ? "علماً بأنه تم إيقاف المصاعد عن العمل فوراً لدواعي الأمن والسلامة، وأي إعادة تشغيل لها قبل الإصلاح تتم على مسؤوليتكم الكاملة."
            : "علماً بأنه تم إيقاف المصعد عن العمل فوراً لدواعي الأمن والسلامة، وأي إعادة تشغيل له قبل الإصلاح تتم على مسؤوليتكم الكاملة."}
        </p>
        <p className="a-p">
          وعليه، تخلي {quotedCompany(d.companyName)} مسؤوليتها، في الحدود النظامية، عن الأضرار الناتجة مباشرةً عن هذا الرفض، وتحتفظ بحق الرجوع عليكم بما يثبت
          ترتّبه عليه من تكاليف وغرامات متى جاز ذلك نظامًا، دون الإخلال بمسؤوليتها عن تقصيرها أو التزاماتها النظامية. ولا يُعد هذا الخطاب تصريحًا بتشغيل مصعد غير آمن
          أو إعفاءً تلقائيًا أمام الجهات المختصة.
        </p>
      </>
    )),
    block("sign", (
      <div className="d-sign">
        <div>ممثل الشركة: {line}</div>
        <div>التوقيع والختم: {line}</div>
      </div>
    )),
    block("ack", (
      <div className="d-ack">
        <div className="a-bold">إقرار العميل أو ممثله المفوض:</div>
        <p className="a-p" style={{ marginTop: "2mm" }}>أقر باستلام الإشعار بالأعطال ومخاطرها ورفضي تنفيذ أعمال الإصلاح المذكورة.</p>
        <div className="grid">
          <div>الاسم: {line}</div>
          <div>الصفة: {line}</div>
          <div>التوقيع: {line}</div>
          <div>التاريخ: <span className="ltr">________ / ____ / ____</span></div>
        </div>
      </div>
    )),
  ];
}

export function DisclaimerSheet({ data }: { data: DisclaimerData }) {
  const list = useMemo(() => items(data), [data]);
  return (
    <PagedDocument items={list} extraCss={sheetCss + attachmentCss + css}
      headerMm={LAYOUT.headerMm} footerMm={LAYOUT.footerMm} sideMm={LAYOUT.sideMm}
      letterheadUrl={data.letterheadUrl} watermark={false} />
  );
}

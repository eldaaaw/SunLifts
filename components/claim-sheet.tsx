"use client";
import { useMemo, type ReactNode } from "react";
import { PagedDocument, type Item } from "./paged-document";
import { attachmentCss } from "./attachment-items";
import { LAYOUT, sheetCss } from "./document-sheet";

/**
 * خطاب مطالبة مالية: بنفس محرك الوثائق وشكلها (الخط والهوامش والورق الرسمي وأنماط مرفقات العقد).
 * يُرسم من مطالبة السجل المالي للعقد (invoices). المتغيرات بالأحمر كبقية الوثائق، وخانات التوقيع تُملأ يدوياً.
 */
export type ClaimData = {
  date: string;              // تاريخ إصدار المطالبة 2026/10/24
  claimNumber: string;       // INV-2026-1001
  clientName: string;
  referenceKind: string;     // «العقد»
  referenceNumber: string;
  referenceDate: string;
  amount: string;            // 1,725.00 الإجمالي شامل الضريبة
  net: string;               // 1,500.00 قبل الضريبة
  vat: string;               // 225.00
  vatRate: string;           // "15"
  dueDate: string;
  letterheadUrl: string | null;
  /** اسم المنشأة وحسابها البنكي من «بيانات المنشأة» (lib/claim.ts يرفض الإصدار إن نقصت) */
  companyName: string;
  bank: { beneficiary: string; name: string; iban: string };
};

const css = `
.cl-meta { font-weight:700; margin:4mm 0 4mm; line-height:1.9; }
table.cl-bank { border-collapse:collapse; margin:1mm 0 4mm; font-weight:700; }
table.cl-bank td { border:1px solid #1b1f23; padding:1mm 3mm; }
table.cl-bank td.k { font-weight:800; white-space:nowrap; }
.cl-sign { margin-top:6mm; font-weight:800; line-height:2.4; break-inside:avoid; }
`;
const V = ({ v }: { v: string }) => <span className="var">{v || "…………"}</span>;
const L = ({ v }: { v: string }) => <span className="ltr"><V v={v} /></span>;
const line = "________________";
const block = (key: string, node: ReactNode): Item => ({ kind: "block", key, node });

function items(d: ClaimData): Item[] {
  return [
    block("head", (
      <div className="cl-meta">
        <div>الموضوع: مطالبة مالية</div>
        <div>التاريخ: <L v={d.date} /></div>
        <div>رقم المطالبة: <L v={d.claimNumber} /></div>
        <div>السادة / <V v={d.clientName} /> المحترمين</div>
      </div>
    )),
    block("body", (
      <>
        <p className="a-p a-bold">السلام عليكم ورحمة الله وبركاته،</p>
        <p className="a-p">
          إشارةً إلى {d.referenceKind} رقم <L v={d.referenceNumber} /> بتاريخ <L v={d.referenceDate} />، نفيدكم باستحقاق مبلغ قدره <L v={d.amount} /> ريال سعودي
          {d.vat !== "0.00" ? " شاملاً ضريبة القيمة المضافة" : ""}، وتفصيله:
        </p>
        <table className="cl-bank">
          <tbody>
            <tr><td className="k">المبلغ قبل الضريبة</td><td><L v={d.net} /></td></tr>
            <tr><td className="k">ضريبة القيمة المضافة (<span className="ltr">{d.vatRate}%</span>)</td><td><L v={d.vat} /></td></tr>
            <tr><td className="k">الإجمالي المستحق</td><td><L v={d.amount} /></td></tr>
          </tbody>
        </table>
        <p className="a-p">
          نأمل منكم سداد المبلغ المستحق في موعد أقصاه <L v={d.dueDate} />، على الحساب البنكي الموضح أدناه، وتزويدنا بإشعار التحويل:
        </p>
        <table className="cl-bank">
          <tbody>
            <tr><td className="k">اسم المستفيد</td><td>{d.bank.beneficiary}</td></tr>
            <tr><td className="k">البنك</td><td>{d.bank.name}</td></tr>
            <tr><td className="k">رقم الآيبان</td><td><span className="ltr">{d.bank.iban}</span></td></tr>
          </tbody>
        </table>
      </>
    )),
    block("sign", (
      <div className="cl-sign">
        <p className="a-p a-bold" style={{ margin: 0 }}>وتفضلوا بقبول التحية والتقدير،</p>
        <div>{d.companyName}</div>
        <div>الاسم: {line}</div>
        <div>رقم التواصل: {line}</div>
        <div>التوقيع والختم: {line}</div>
      </div>
    )),
  ];
}

export function ClaimSheet({ data }: { data: ClaimData }) {
  const list = useMemo(() => items(data), [data]);
  return (
    <PagedDocument items={list} extraCss={sheetCss + attachmentCss + css}
      headerMm={LAYOUT.headerMm} footerMm={LAYOUT.footerMm} sideMm={LAYOUT.sideMm}
      letterheadUrl={data.letterheadUrl} watermark={false} />
  );
}

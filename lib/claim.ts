import { pool } from "./db";
import { HttpError } from "./errors";
import { loadSettings } from "./documents";
import { requireBankDetails } from "./company";
import { slashDate, toDateStr } from "./dates";
import { money } from "./totals";
import { claimLabel } from "./ledger-labels";
import type { ClaimData } from "@/components/claim-sheet";

/**
 * بيانات خطاب المطالبة المالية من مطالبة السجل المالي (invoices): المبلغ والاستحقاق وتاريخ الإصدار من المطالبة،
 * والعميل من سجله، والمرجع من النسخة المعتمدة لعرض السعر إن كانت المطالبة عنه، وإلا للعقد (رقمه وتاريخ إصداره). full = بالورق الرسمي.
 * المبلغ مقسوماً كما حفظته القاعدة: قبل الضريبة + الضريبة (بنسبتها) = الإجمالي (ترحيل 058).
 */
export async function claimData(invoiceId: string, full = true): Promise<ClaimData> {
  if (!/^[0-9a-f-]{36}$/i.test(invoiceId)) throw new HttpError(404, "المطالبة غير موجودة");
  const r = (await pool.query(
    `select i.number, i.amount, i.net_amount, i.vat_amount, i.vat_rate, i.issued_at, i.due_date::text as due_date, c.name as client, d.serial_number, d.issue_date, d.doc_type
       from invoices i join clients c on c.id = i.client_id
       left join lateral (select serial_number, issue_date, doc_type from documents where root_id = coalesce(i.quote_root_id, i.contract_root_id)
                          order by (status = 'confirmed') desc, revision desc limit 1) d on true
      where i.id = $1`, [invoiceId])).rows[0];
  if (!r) throw new HttpError(404, "المطالبة غير موجودة");
  const issued = new Date(r.issued_at).toISOString();
  // الخطاب يحمل اسم المنشأة وحسابها البنكي في نسختيه: لا إصدار قبل اكتمالهما (409)
  const company = await requireBankDetails();
  const settings = full ? await loadSettings() : null;
  const rate = Number(r.vat_rate);
  return {
    date: slashDate(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date(issued))),
    claimNumber: claimLabel(r.number, issued),
    clientName: r.client,
    referenceKind: r.doc_type === "quote" ? "عرض السعر" : "العقد",
    referenceNumber: r.serial_number ?? "",
    referenceDate: r.issue_date ? slashDate(toDateStr(r.issue_date)) : "",
    amount: money(Number(r.amount)),
    net: money(Number(r.net_amount)),
    vat: money(Number(r.vat_amount)),
    vatRate: String(rate),
    dueDate: r.due_date ? slashDate(r.due_date) : "",
    letterheadUrl: settings?.letterheadUrl ?? null,
    companyName: company.companyName,
    bank: { beneficiary: company.bankBeneficiary, name: company.bankName, iban: company.bankIban },
  };
}

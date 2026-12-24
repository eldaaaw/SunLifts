import { pool } from "./db";
import { toDateStr } from "./dates";
import type { ContractState, PaymentStatus, QuotePayment, QuoteStatus } from "./tracking-labels";

export const PAGE_SIZE = 15;

export type DocState = "official" | "draft" | "revising";
export type ArchiveFilters = {
  q?: string;
  type?: "contract" | "quote";
  state?: DocState;
  from?: string;   // YYYY-MM-DD
  to?: string;
  pay?: PaymentStatus;        // حالة السداد (للعقود)
  cstate?: ContractState;     // حالة العقد (للعقود)
  qstatus?: QuoteStatus;      // حالة عرض السعر (لعروض الأسعار)
  qpay?: QuotePayment;        // حالة دفع عرض السعر
  agent?: string;             // معرّف المندوب (عقود المندوب فقط)
  // مرشحات متعددة القيم من نافذة التقرير (غيابها = الكل)
  payIn?: string[];           // paid | unpaid (بلا تاريخ تذكير) | scheduled (لم يُسدَّد وله تاريخ) | partial
  stateIn?: ContractState[];
  qstatusIn?: QuoteStatus[];
  qpayIn?: QuotePayment[];
  page?: number;
};

/** صف واحد في الأرشيف = سلسلة مراجعات كاملة (وثيقة واحدة بمراجعاتها) */
export type ArchiveRow = {
  rootId: string;
  shownId: string;          // الوثيقة المعروضة: النسخة المعتمدة الحالية، أو المسودة إن لم يوجد اعتماد
  latestId: string;         // أحدث مراجعة (قد تكون مسودة مراجعة قيد التحرير)
  docType: "contract" | "quote";
  state: DocState;
  serialNumber: string | null;
  legacyNumber: string | null;           // رقم العقد في النظام السابق (20/48)، للعقود فقط
  internalName: string | null;           // الاسم الداخلي للعقد (للفريق، لا يُطبع)
  title: string;
  clientName: string;
  clientPhone: string;
  issueDate: string;
  total: number;
  revisions: number;
  updatedAt: string;
  payment: PaymentStatus | null;          // للعقود فقط (محسوبة من السجل المالي، contract_balances)
  installments: { total: number; paid: number } | null;   // خطة دفعات: عددها والمغطّى منها بما سُدِّد
  outstanding: number | null;            // المتبقي شامل الضريبة (للوثيقة المعتمدة)
  contractState: ContractState | null;   // للعقود فقط
  quoteStatus: QuoteStatus | null;       // لعروض الأسعار فقط
  quotePayment: QuotePayment | null;     // حالة دفع عرض السعر
  linkedContractSerial: string | null;   // رقم العقد المرتبط بالعرض (إن كان معتمداً)
  linkedContractRootId: string | null;
  startDate: string;                     // بداية العقد (للعقود)
  endDate: string;                       // نهاية العقد (للعقود)
  agentName: string;                     // مندوب العقد
  agentId: string;
  remindOn: string;                      // تاريخ تذكير السداد (للعقود غير المسدّدة)
  cdFiledAt: string;                     // تاريخ رفع معاملة الدفاع المدني ("" = لم تُرفع)، للعقود
  cdRef: string;                         // رقم المعاملة (اختياري)
  note: string;                          // ملاحظة السداد (عقد) أو ملاحظة العرض (عرض سعر)
};

export type RevisionRow = {
  id: string;
  revision: number;
  status: "draft" | "confirmed" | "superseded";
  serialNumber: string | null;
  issueDate: string;
  total: number;
  note: string | null;
  createdAt: string;
  confirmedAt: string | null;
  supersededAt: string | null;
};

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);
const validDate = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : "");

/**
 * قائمة الأرشيف: صف لكل وثيقة (سلسلة مراجعاتها).
 *  - البحث يشمل كل مراجعات السلسلة: الرقم، رقم العقد القديم، الاسم الداخلي، العميل، الجوال، العنوان، الموقع.
 *    فالبحث برقم سابق (26-0001، أو ELEV-2026-0001 قبل الترقيم الجديد، أو الورقي 20/48) يجد الوثيقة حتى لو صارت R2.
 *  - الحالة: official معتمدة | draft مسودة لم تُعتمد | revising معتمدة ولها مراجعة قيد التحرير.
 */
/** صف الاستعلام كما يصل من القاعدة (numeric نصاً، والتواريخ نصاً أو Date) */
type ArchiveDbRow = {
  root_id: string; shown_id: string; latest_id: string; doc_type: ArchiveRow["docType"]; state: ArchiveRow["state"];
  serial_number: string | null; legacy_contract_number: string | null; internal_name: string | null; title: string; client_name: string; client_phone: string;
  issue_date: unknown; total: string | number; revisions: number; updated_at: unknown; total_count: string | number;
  payment_status: ArchiveRow["payment"]; inst_total: number | null; inst_paid: number | null; outstanding: string | number | null; contract_state: ArchiveRow["contractState"]; quote_status: ArchiveRow["quoteStatus"]; quote_payment: ArchiveRow["quotePayment"];
  linked_contract_serial: string | null; linked_contract_root: string | null; start_date: unknown; end_date: unknown;
  agent_name: string | null; agent_id: string | null; remind_on: unknown; note: string | null; cd_filed_at: unknown; cd_ref: string | null;
};

async function queryPage(f: ArchiveFilters, page: number, size = PAGE_SIZE) {
  const q = f.q?.trim() ? `%${escapeLike(f.q.trim())}%` : null;

  const { rows } = await pool.query(
    `with agg as (
       select root_id, count(*)::int as revisions, max(revision) as max_rev,
              max(revision) filter (where status = 'confirmed') as official_rev
         from documents group by root_id
     ), base as (
       select a.root_id, a.revisions,
              case when a.official_rev is null then 'draft'
                   when a.max_rev > a.official_rev then 'revising'
                   else 'official' end as state,
              sd.id as shown_id, sd.doc_type::text as doc_type, sd.serial_number, sd.legacy_contract_number,
              -- عرض السعر: مبناه المختار («شقق فواز الذهبي 1 - العزيزية») مكان الاسم الداخلي
              coalesce(nullif(btrim(sd.internal_name), ''), nullif(btrim(sd.meta->>'site'), '')) as internal_name, sd.title,
              sd.issue_date, sd.total, ld.id as latest_id, ld.updated_at,
              cl.name as client_name, coalesce(cl.phone, '') as client_phone,
              -- حالة السداد والمتبقي من السجل المالي (ترحيل 058)
              case when sd.doc_type = 'contract' then coalesce(cb.payment, 'unpaid') end as payment_status,
              case when sd.doc_type = 'contract' then tr.installments_total end as inst_total, case when sd.doc_type = 'contract' then cb.installments_covered end as inst_paid,
              case when sd.doc_type = 'contract' then cb.outstanding else qb.outstanding end as outstanding,
              case when sd.doc_type = 'contract' then coalesce(tr.state, 'active') end as contract_state,
              case when sd.doc_type = 'quote' then coalesce(qt.status, 'prepared') end as quote_status,
              case when sd.doc_type = 'quote' then coalesce(qb.payment, 'unpaid') end as quote_payment,
              qt.contract_root_id as linked_contract_root,
              (select d2.serial_number from documents d2 where d2.root_id = qt.contract_root_id and d2.status = 'confirmed' limit 1) as linked_contract_serial,
              nullif(sd.meta->>'startDate', '') as start_date, nullif(sd.meta->>'endDate', '') as end_date,
              (select ag.name from commissions cm join agents ag on ag.id = cm.agent_id where cm.root_id = a.root_id) as agent_name,
              (select cm.agent_id from commissions cm where cm.root_id = a.root_id) as agent_id,
              case when sd.doc_type = 'contract' then tr.remind_on end as remind_on,
              case when sd.doc_type = 'contract' then tr.cd_filed_at end as cd_filed_at,
              case when sd.doc_type = 'contract' then tr.cd_ref end as cd_ref,
              case when sd.doc_type = 'contract' then tr.payment_note else qt.note end as note
         from agg a
         join documents sd on sd.root_id = a.root_id and sd.revision = coalesce(a.official_rev, a.max_rev)
         join documents ld on ld.root_id = a.root_id and ld.revision = a.max_rev
         join clients cl on cl.id = sd.client_id
         left join contract_tracking tr on tr.root_id = a.root_id
         left join quote_tracking qt on qt.root_id = a.root_id
         left join contract_balances cb on cb.root_id = a.root_id
         left join quote_balances qb on qb.root_id = a.root_id
     )
     select b.*, count(*) over() as total_count
       from base b
      where ($1::text is null or exists (
              select 1 from documents d join clients c on c.id = d.client_id
               where d.root_id = b.root_id
                 and (d.serial_number ilike $1 or d.legacy_contract_number ilike $1 or d.internal_name ilike $1 or c.name ilike $1 or c.phone ilike $1
                      or d.title ilike $1 or d.project_location ilike $1 or d.meta->>'site' ilike $1)))
        and ($2::text is null or b.doc_type = $2)
        and ($3::text is null or b.state = $3)
        and ($4::date is null or b.issue_date >= $4::date)
        and ($5::date is null or b.issue_date <= $5::date)
        and ($8::text is null or b.payment_status = $8)
        and ($9::text is null or b.contract_state = $9)
        and ($10::text is null or b.quote_status = $10)
        and ($11::uuid is null or b.agent_id = $11::uuid)
        and ($12::text[] is null or case when b.payment_status = 'unpaid' and b.remind_on is not null then 'scheduled' else b.payment_status end = any($12::text[]))
        and ($13::text[] is null or b.contract_state = any($13::text[]))
        and ($14::text[] is null or b.quote_status = any($14::text[]))
        and ($15::text is null or b.quote_payment = $15)
        and ($16::text[] is null or b.quote_payment = any($16::text[]))
      order by b.updated_at desc, b.root_id
      limit $6 offset $7`,
    [q, f.type ?? null, f.state ?? null, validDate(f.from), validDate(f.to), size, (page - 1) * size, f.pay ?? null, f.cstate ?? null, f.qstatus ?? null,
     /^[0-9a-f-]{36}$/i.test(f.agent ?? "") ? f.agent : null, f.payIn?.length ? f.payIn : null, f.stateIn?.length ? f.stateIn : null, f.qstatusIn?.length ? f.qstatusIn : null,
     f.qpay ?? null, f.qpayIn?.length ? f.qpayIn : null]
  );

  const total = rows[0] ? Number(rows[0].total_count) : 0;
  const items: ArchiveRow[] = rows.map((r: ArchiveDbRow) => ({
    rootId: r.root_id, shownId: r.shown_id, latestId: r.latest_id, docType: r.doc_type, state: r.state,
    serialNumber: r.serial_number, legacyNumber: r.legacy_contract_number ?? null, internalName: r.internal_name ?? null, title: r.title, clientName: r.client_name, clientPhone: r.client_phone,
    issueDate: toDateStr(r.issue_date), total: Number(r.total), revisions: r.revisions, updatedAt: iso(r.updated_at),
    payment: r.payment_status ?? null,
    installments: (r.inst_total ?? 0) >= 2 ? { total: r.inst_total!, paid: Math.min(r.inst_paid ?? 0, r.inst_total!) } : null,
    outstanding: r.outstanding == null ? null : Number(r.outstanding), contractState: r.contract_state ?? null,
    quoteStatus: r.quote_status ?? null, quotePayment: r.quote_payment ?? null, linkedContractSerial: r.linked_contract_serial ?? null, linkedContractRootId: r.linked_contract_root ?? null,
    startDate: toDateStr(r.start_date), endDate: toDateStr(r.end_date), agentName: r.agent_name ?? "", agentId: r.agent_id ?? "",
    remindOn: r.remind_on ? toDateStr(r.remind_on) : "", note: r.note ?? "",
    cdFiledAt: r.cd_filed_at ? toDateStr(r.cd_filed_at) : "", cdRef: r.cd_ref ?? "",
  }));
  return { rows: items, total };
}

/** كل النتائج المطابقة بلا ترقيم (للتقارير) */
export async function listAllDocuments(f: ArchiveFilters) {
  return (await queryPage(f, 1, 10000)).rows;
}

export async function listDocuments(f: ArchiveFilters) {
  let page = Math.max(1, Math.floor(f.page ?? 1));
  let r = await queryPage(f, page);
  // صفحة خارج المدى (رابط قديم مثلاً): لا نعرض "0 وثيقة"، بل نقصّ إلى آخر صفحة موجودة
  if (r.rows.length === 0 && page > 1) {
    const first = await queryPage(f, 1);
    page = Math.min(page, Math.max(1, Math.ceil(first.total / PAGE_SIZE)));
    r = page === 1 ? first : await queryPage(f, page);
  }
  return { ...r, page, pages: Math.max(1, Math.ceil(r.total / PAGE_SIZE)) };
}

type RevisionDbRow = { id: string; revision: number; status: RevisionRow["status"]; serial_number: string | null; issue_date: unknown; total: string | number;
  revision_note: string | null; created_at: unknown; confirmed_at: unknown; superseded_at: unknown };
const mapRevision = (r: RevisionDbRow): RevisionRow => ({
  id: r.id, revision: r.revision, status: r.status, serialNumber: r.serial_number,
  issueDate: toDateStr(r.issue_date), total: Number(r.total), note: r.revision_note,
  createdAt: iso(r.created_at), confirmedAt: r.confirmed_at ? iso(r.confirmed_at) : null,
  supersededAt: r.superseded_at ? iso(r.superseded_at) : null,
});

const REV_COLS = `id, root_id, revision, status, serial_number, issue_date, total, revision_note, created_at, confirmed_at, superseded_at`;

/** كل مراجعات الوثيقة التي يتبعها هذا المعرّف، الأحدث أولاً */
export async function getRevisions(docId: string): Promise<RevisionRow[]> {
  const { rows } = await pool.query(
    `select ${REV_COLS} from documents
      where root_id = (select root_id from documents where id = $1)
      order by revision desc`,
    [docId]
  );
  return rows.map(mapRevision);
}

/** مراجعات عدة سلاسل دفعة واحدة (لعرضها داخل صفوف الأرشيف بلا استعلام لكل صف) */
export async function getRevisionsForRoots(rootIds: string[]): Promise<Record<string, RevisionRow[]>> {
  const out: Record<string, RevisionRow[]> = {};
  if (rootIds.length === 0) return out;
  const { rows } = await pool.query(
    `select ${REV_COLS} from documents where root_id = any($1::uuid[]) order by root_id, revision desc`,
    [rootIds]
  );
  for (const r of rows) (out[r.root_id] ??= []).push(mapRevision(r));
  return out;
}

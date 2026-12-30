import { db } from "./db";
import { HttpError } from "./errors";
import { loadCompany } from "./company";
import { matchesAll, normalizeAr } from "./arabic-search";
import { csvPhone, toCsv, type CsvCell } from "./csv";
import { todayRiyadh } from "./dates";
import { claimLabel } from "./ledger-labels";
import { round2 } from "./totals";
import { splitGross } from "./tracking-labels";
import { AGING_BUCKETS, BUCKET_LABEL, type AgingBucket, type AgingRow, type AgingTotals, type Followup, type FollowupInput } from "./aging-types";

/** أعمار الذمم ومتابعة تحصيلها. المبالغ شاملة الضريبة ومصدرها receivable_aging وحدها: مجموعها = المتبقي في صفحة المالية */
const UUID = /^[0-9a-f-]{36}$/i;
const zero = () => Object.fromEntries(AGING_BUCKETS.map((b) => [b, 0])) as Record<AgingBucket, number>;
const FOLLOWUP = `select f.id, f.root_id, f.note, f.next_on, f.created_at, coalesce(nullif(u.display_name, ''), u.username, '') as by_name from receivable_followups f left join users u on u.id = f.created_by`;
const followup = (r: { id: string; note: string; next_on: string | null; created_at: string; by_name: string }): Followup => ({ id: r.id, note: r.note, nextOn: r.next_on, by: r.by_name, at: new Date(r.created_at).toISOString() });

export function agingTotals(rows: AgingRow[]): AgingTotals {
  const t: AgingTotals = { buckets: zero(), counts: zero(), unclaimed: 0, total: 0, net: 0, vat: 0, count: rows.length };
  for (const r of rows) {
    for (const b of AGING_BUCKETS) if (r.buckets[b] > 0) { t.buckets[b] = round2(t.buckets[b] + r.buckets[b]); t.counts[b]++; }
    for (const k of ["unclaimed", "total", "net", "vat"] as const) t[k] = round2(t[k] + r[k]);
  }
  return t;
}

/** سطر لكل وثيقة عليها متبقٍ، الأقدم تأخراً أولاً. totals للبحث كله، وrows بعد مرشح العمر (الوثيقة التي لها مبلغ في الفئة) */
export async function agingReport(f: { bucket?: AgingBucket; q?: string } = {}): Promise<{ rows: AgingRow[]; totals: AgingTotals }> {
  const [lines, notes] = await Promise.all([
    db.query(`select a.kind, a.root_id, a.doc_id, a.serial_number, a.client_id, a.vat_rate, a.bucket, sum(a.amount) as amount, min(a.due_on) as due, max(a.days_overdue) as days,
                     coalesce(sum(a.amount) filter (where a.invoice_id is null), 0) as unclaimed, c.name as client_name, c.phone as client_phone
                from receivable_aging a join clients c on c.id = a.client_id
               group by a.kind, a.root_id, a.doc_id, a.serial_number, a.client_id, a.vat_rate, a.bucket, c.name, c.phone`),
    db.query(`select distinct on (x.root_id) x.* from (${FOLLOWUP}) x order by x.root_id, x.created_at desc`),
  ]);
  const last = new Map(notes.rows.map((r) => [r.root_id as string, followup(r)]));
  const docs = new Map<string, AgingRow>();
  for (const r of lines.rows) {
    let d = docs.get(r.root_id);
    if (!d) docs.set(r.root_id, d = { kind: r.kind, rootId: r.root_id, docId: r.doc_id, serial: r.serial_number ?? "", clientId: r.client_id, clientName: r.client_name, clientPhone: r.client_phone ?? "",
      vatRate: Number(r.vat_rate), buckets: zero(), unclaimed: 0, total: 0, net: 0, vat: 0, oldestDue: null, daysOverdue: 0, lastFollowup: last.get(r.root_id) ?? null });
    d.buckets[r.bucket as AgingBucket] = Number(r.amount);
    d.unclaimed = round2(d.unclaimed + Number(r.unclaimed)); d.total = round2(d.total + Number(r.amount)); d.daysOverdue = Math.max(d.daysOverdue, r.days);
    if (r.due && (!d.oldestDue || r.due < d.oldestDue)) d.oldestDue = r.due;
  }
  const q = normalizeAr(f.q ?? "");
  const all = [...docs.values()].filter((r) => !q || matchesAll(normalizeAr([r.clientName, r.serial, r.clientPhone].join(" ")), q))
    .map((r) => ({ ...r, ...splitGross(r.total, r.vatRate) }))
    .sort((a, b) => b.daysOverdue - a.daysOverdue || b.total - a.total || a.serial.localeCompare(b.serial));
  return { rows: f.bucket ? all.filter((r) => r.buckets[f.bucket!] > 0) : all, totals: agingTotals(all) };
}

/* ---------------- متابعة التحصيل ---------------- */
export async function listFollowups(rootId: string): Promise<Followup[]> {
  if (!UUID.test(rootId)) throw new HttpError(404, "الوثيقة غير موجودة");
  return (await db.query(`${FOLLOWUP} where f.root_id = $1 order by f.created_at desc limit 100`, [rootId])).rows.map(followup);
}
export async function addFollowup(rootId: string, f: FollowupInput, userId: string): Promise<void> {
  if (!UUID.test(rootId)) throw new HttpError(404, "الوثيقة غير موجودة");
  const r = await db.query(`insert into receivable_followups (root_id, note, next_on, created_by)
                            select id, $2, $3::date, $4 from documents where id = $1 and id = root_id returning id`, [rootId, f.note, f.nextOn, userId]);
  if (!r.rowCount) throw new HttpError(404, "الوثيقة غير موجودة");
}

/* ---------------- CSV ---------------- */
export async function agingCsv(f: { bucket?: AgingBucket; q?: string } = {}): Promise<string> {
  const [{ rows }, c] = await Promise.all([agingReport(f), loadCompany()]);
  const t = agingTotals(rows);
  const meta: CsvCell[][] = [
    [`أعمار الذمم المدينة: ${c.companyName}`],
    [`الرقم الضريبي: ${c.vatNumber || "غير مسجل"}`], [`السجل التجاري: ${c.crNumber || "غير مسجل"}`], [`الآيبان: ${c.bankIban || "غير مسجل"}`],
    [`تاريخ التقرير: ${todayRiyadh()}`],
    [`المرشح: ${f.bucket ? BUCKET_LABEL[f.bucket] : "كل الأعمار"}${f.q?.trim() ? `، البحث: ${f.q.trim()}` : ""}`],
    [`المبالغ بالريال السعودي شاملة ضريبة القيمة المضافة (النسبة الأساسية ${c.vatRate}%). «الحالي» يشمل ما لم تصدر به مطالبة.`],
    [],
    ["النوع", "رقم الوثيقة", "العميل", "الجوال", ...AGING_BUCKETS.map((b) => BUCKET_LABEL[b]), "منه غير مطالَب به", "الإجمالي شامل الضريبة", "قبل الضريبة", "الضريبة", "نسبة الضريبة %", "أقدم استحقاق", "أيام التأخير", "آخر متابعة", "موعد المتابعة"],
  ];
  return toCsv([
    ...meta,
    ...rows.map((r): CsvCell[] => [r.kind === "contract" ? "عقد" : "عرض سعر", r.serial, r.clientName, csvPhone(r.clientPhone), ...AGING_BUCKETS.map((b) => r.buckets[b]), r.unclaimed, r.total, r.net, r.vat, r.vatRate,
      r.oldestDue, r.daysOverdue, r.lastFollowup?.note, r.lastFollowup?.nextOn]),
    ["المجموع", "", "", "", ...AGING_BUCKETS.map((b) => t.buckets[b]), t.unclaimed, t.total, t.net, t.vat],
  ]);
}

/* ---------------- كشف حساب العميل (البنود المفتوحة) ---------------- */
export type ClientStatement = {
  client: { name: string; phone: string; vatNumber: string; address: string };
  docs: { serial: string; kind: "contract" | "quote"; billable: number; settled: number; outstanding: number }[];
  lines: { serial: string; claim: string | null; issuedOn: string | null; dueOn: string | null; daysOverdue: number; vatRate: number; net: number; vat: number; amount: number }[];
  buckets: Record<AgingBucket, number>; total: number; overdue: number; credit: number;
  vat: { rate: number; net: number; vat: number; gross: number }[];
};
/** كشف العميل كله، وبلا رصيد => 409 */
export async function clientStatement(clientId: string, portalUserId?: string): Promise<ClientStatement> {
  const st = await openStatement(clientId, portalUserId);
  if (!st.lines.length) throw new HttpError(409, "لا رصيد مستحق على هذا العميل");
  return st;
}
/** portalUserId: ما يراه مستخدم البوابة وحده (portal_document_visible: وثائق كل مبانيها ممنوحة له) */
export async function openStatement(clientId: string, portalUserId?: string): Promise<ClientStatement> {
  const scope = portalUserId === undefined ? "" : "and portal_document_visible($2, root_id)", args = portalUserId === undefined ? [clientId] : [clientId, portalUserId];
  const c = UUID.test(clientId) ? (await db.query(`select name, phone, vat_number, address from clients where id = $1`, [clientId])).rows[0] : null;
  if (!c) throw new HttpError(404, "العميل غير موجود");
  const [docs, lines] = await Promise.all([
    db.query(`select * from (select 'contract' as kind, serial_number, billable, settled, outstanding, credit from contract_balances where client_id = $1 and state <> 'cancelled' ${scope}
                             union all select 'quote', serial_number, billable, settled, outstanding, credit from quote_balances where client_id = $1 and quote_status in ('approved', 'executed') ${scope}) x order by serial_number`, args),
    db.query(`select a.*, i.issued_at from receivable_aging a left join invoices i on i.id = a.invoice_id where a.client_id = $1 ${scope} order by a.due_on nulls last, a.invoice_number, a.serial_number`, args),
  ]);
  const st: ClientStatement = {
    client: { name: c.name, phone: c.phone ?? "", vatNumber: c.vat_number ?? "", address: c.address ?? "" },
    docs: docs.rows.filter((d) => Number(d.outstanding) > 0).map((d) => ({ serial: d.serial_number ?? "", kind: d.kind, billable: Number(d.billable), settled: Number(d.settled), outstanding: Number(d.outstanding) })),
    lines: lines.rows.map((l) => ({ serial: l.serial_number ?? "", claim: l.invoice_id ? claimLabel(l.invoice_number, l.issued_at) : null, issuedOn: l.issued_on, dueOn: l.due_on, daysOverdue: l.days_overdue,
      vatRate: Number(l.vat_rate), ...splitGross(Number(l.amount), Number(l.vat_rate)), amount: Number(l.amount) })),
    buckets: zero(), total: 0, overdue: 0, credit: round2(docs.rows.reduce((n, d) => n + Number(d.credit), 0)), vat: [],
  };
  lines.rows.forEach((l, i) => {
    const x = st.lines[i], b = l.bucket as AgingBucket;
    st.buckets[b] = round2(st.buckets[b] + x.amount); st.total = round2(st.total + x.amount);
    if (b !== "current") st.overdue = round2(st.overdue + x.amount);
    let v = st.vat.find((y) => y.rate === x.vatRate);
    if (!v) st.vat.push(v = { rate: x.vatRate, net: 0, vat: 0, gross: 0 });
    v.net = round2(v.net + x.net); v.vat = round2(v.vat + x.vat); v.gross = round2(v.gross + x.amount);
  });
  return st;
}

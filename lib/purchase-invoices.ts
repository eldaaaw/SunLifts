import type { PoolClient } from "pg";
import { pool, pgErrorCode, withTx, type Queryable } from "./db";
import { HttpError } from "./errors";
import { normalizeAr } from "./arabic-search";
import { VAT_RATE, calcVat, latinDigits, normalizeVat, parseAmount, vatError } from "./vat";
import { round2 } from "./totals";
import {
  IMPORT_COLUMNS, IMPORT_MAX_ROWS,
  type ImportReport, type PurchaseFilter, type PurchaseInput, type PurchaseInvoice, type PurchaseTotals, type Supplier,
} from "./purchase-types";

// الفواتير الضريبية (المشتريات والمصروفات) والموردون.
// المورد يُعرف برقمه الضريبي: إدخال رقم مسجّل يربط الفاتورة به (ويُحدَّث اسمه إن عُدّل)، ورقم جديد يُنشئ مورداً.
// المبالغ: يُدخل المبلغ قبل الضريبة فقط، والضريبة 15% والإجمالي يُحسبان هنا (لا يُعتمد على ما يرسله المتصفح).

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const clean = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const LIST_LIMIT = 2000;
const MAX_AMOUNT = 1e11;

const SELECT = `select p.id, p.invoice_number, to_char(p.invoice_date, 'YYYY-MM-DD') invoice_date, p.supplier_id, s.name supplier_name, s.vat_number supplier_vat,
    p.subtotal::float8 subtotal, p.vat_rate::float8 vat_rate, p.vat_amount::float8 vat_amount, p.total::float8 total, p.notes,
    coalesce(nullif(u.display_name, ''), u.username) created_by_name, p.created_at
  from purchase_invoices p join suppliers s on s.id = p.supplier_id left join users u on u.id = p.created_by`;
type Row = { id: string; invoice_number: string; invoice_date: string; supplier_id: string; supplier_name: string; supplier_vat: string; subtotal: number; vat_rate: number; vat_amount: number; total: number; notes: string; created_by_name: string | null; created_at: Date };
const toInvoice = (r: Row): PurchaseInvoice => ({
  id: r.id, invoiceNumber: r.invoice_number, invoiceDate: r.invoice_date, supplierId: r.supplier_id, supplierName: r.supplier_name, supplierVat: r.supplier_vat,
  subtotal: r.subtotal, vatRate: r.vat_rate, vatAmount: r.vat_amount, total: r.total, notes: r.notes, createdByName: r.created_by_name, createdAt: r.created_at.toISOString(),
});

/** شرط المرشحات ($n تبدأ من start) */
function where(f: PurchaseFilter, start = 1): { sql: string; args: unknown[] } {
  const parts: string[] = [], args: unknown[] = [];
  if (f.from && isDate(f.from)) { args.push(f.from); parts.push(`p.invoice_date >= $${start + args.length - 1}::date`); }
  if (f.to && isDate(f.to)) { args.push(f.to); parts.push(`p.invoice_date <= $${start + args.length - 1}::date`); }
  const q = clean(f.q, 100);
  if (q) {
    args.push(`%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
    const n = `$${start + args.length - 1}`;
    parts.push(`(p.invoice_number ilike ${n} or s.name ilike ${n} or s.vat_number ilike ${n})`);
  }
  return { sql: parts.length ? `where ${parts.join(" and ")}` : "", args };
}

/** المرشحات من رابط الصفحة/التصدير (القيم غير الصالحة تُتجاهل) */
export function parseFilter(sp: URLSearchParams | Record<string, string | undefined>): PurchaseFilter {
  const get = (k: string) => (sp instanceof URLSearchParams ? sp.get(k) : sp[k]) ?? "";
  const from = get("from"), to = get("to");
  return { from: isDate(from) ? from : undefined, to: isDate(to) ? to : undefined, q: clean(get("q"), 100) || undefined };
}

export async function listPurchaseInvoices(f: PurchaseFilter): Promise<{ invoices: PurchaseInvoice[]; totals: PurchaseTotals; truncated: boolean }> {
  const w = where(f);
  const [rows, tot] = await Promise.all([
    pool.query<Row>(`${SELECT} ${w.sql} order by p.invoice_date desc, p.created_at desc limit ${LIST_LIMIT + 1}`, w.args),
    pool.query(`select count(*)::int n, coalesce(sum(p.subtotal), 0)::float8 sub, coalesce(sum(p.vat_amount), 0)::float8 vat, coalesce(sum(p.total), 0)::float8 total
                  from purchase_invoices p join suppliers s on s.id = p.supplier_id ${w.sql}`, w.args),
  ]);
  const t = tot.rows[0];
  return {
    invoices: rows.rows.slice(0, LIST_LIMIT).map(toInvoice),
    totals: { count: t.n, subtotal: round2(t.sub), vat: round2(t.vat), total: round2(t.total) },
    truncated: rows.rows.length > LIST_LIMIT,
  };
}

export async function listSuppliers(): Promise<Supplier[]> {
  const { rows } = await pool.query(
    `select s.id, s.name, s.vat_number, (select count(*)::int from purchase_invoices p where p.supplier_id = s.id) invoices
       from suppliers s order by s.name`);
  return rows.map((r) => ({ id: r.id, name: r.name, vatNumber: r.vat_number, invoices: r.invoices }));
}

/** يتحقق من بيانات الفاتورة ويعيدها منظّفة (رسالة عربية واضحة لكل خطأ) */
export function checkPurchaseInput(v: Record<string, unknown>): PurchaseInput {
  const invoiceNumber = latinDigits(clean(v.invoiceNumber, 61));
  if (!invoiceNumber) throw new HttpError(400, "اكتب رقم الفاتورة");
  if (invoiceNumber.length > 60) throw new HttpError(400, "رقم الفاتورة طويل جداً (الحد 60 حرفاً)");
  const invoiceDate = String(v.invoiceDate ?? "");
  if (!isDate(invoiceDate)) throw new HttpError(400, "اختر تاريخ الفاتورة");
  const subtotal = parseAmount(v.subtotal as string | number);
  if (!Number.isFinite(subtotal)) throw new HttpError(400, "اكتب المبلغ قبل الضريبة بالأرقام");
  if (subtotal < 0) throw new HttpError(400, "المبلغ لا يكون سالباً");
  if (subtotal >= MAX_AMOUNT) throw new HttpError(400, "المبلغ كبير جداً");
  const supplierName = clean(v.supplierName, 201);
  if (!supplierName) throw new HttpError(400, "اكتب اسم المورد");
  if (supplierName.length > 200) throw new HttpError(400, "اسم المورد طويل جداً (الحد 200 حرف)");
  const ve = vatError(v.supplierVat as string);
  if (ve) throw new HttpError(400, ve);
  const notes = String(v.notes ?? "").replace(/\r\n/g, "\n").trim();
  if (notes.length > 500) throw new HttpError(400, "الملاحظات طويلة جداً (الحد 500 حرف)");
  return { invoiceNumber, invoiceDate, subtotal: round2(subtotal), notes, supplierName, supplierVat: normalizeVat(v.supplierVat as string) };
}

/** المورد برقمه الضريبي: يُنشأ إن لم يوجد، ويُحدَّث اسمه إن اختلف (آخر اسم أُدخل هو المعتمد) */
async function resolveSupplier(c: Queryable, name: string, vat: string, userId: string): Promise<{ id: string; created: boolean }> {
  const { rows } = await c.query(
    `insert into suppliers (name, vat_number, created_by) values ($1, $2, $3)
     on conflict (tenant_id, vat_number) do update set name = excluded.name, updated_at = case when suppliers.name is distinct from excluded.name then now() else suppliers.updated_at end
     returning id, (xmax = 0) created`, [name, vat, userId]);
  return { id: rows[0].id, created: rows[0].created };
}

const duplicateMsg = (number: string, supplier: string) => `الفاتورة رقم ${number} من المورد «${supplier}» مسجّلة مسبقاً`;

async function getInvoice(c: Queryable, id: string): Promise<PurchaseInvoice> {
  const r = isUuid(id) ? (await c.query<Row>(`${SELECT} where p.id = $1`, [id])).rows[0] : null;
  if (!r) throw new HttpError(404, "الفاتورة غير موجودة (ربما حُذفت)");
  return toInvoice(r);
}

async function save(c: PoolClient, i: PurchaseInput, userId: string, id: string | null): Promise<string> {
  const s = await resolveSupplier(c, i.supplierName, i.supplierVat, userId);
  const t = calcVat(i.subtotal, VAT_RATE);
  try {
    if (id) {
      const { rowCount } = await c.query(
        `update purchase_invoices set supplier_id=$2, invoice_number=$3, invoice_date=$4, subtotal=$5, vat_rate=$6, vat_amount=$7, total=$8, notes=$9, updated_by=$10, updated_at=now() where id=$1`,
        [id, s.id, i.invoiceNumber, i.invoiceDate, t.subtotal, VAT_RATE, t.vat, t.total, i.notes, userId]);
      if (!rowCount) throw new HttpError(404, "الفاتورة غير موجودة (ربما حُذفت)");
      return id;
    }
    const { rows } = await c.query(
      `insert into purchase_invoices (supplier_id, invoice_number, invoice_date, subtotal, vat_rate, vat_amount, total, notes, created_by, updated_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) returning id`,
      [s.id, i.invoiceNumber, i.invoiceDate, t.subtotal, VAT_RATE, t.vat, t.total, i.notes, userId]);
    return rows[0].id;
  } catch (e) {
    if (pgErrorCode(e) === "23505") throw new HttpError(409, duplicateMsg(i.invoiceNumber, i.supplierName));
    throw e;
  }
}

export async function createPurchaseInvoice(i: PurchaseInput, userId: string): Promise<PurchaseInvoice> {
  return withTx(async (c) => getInvoice(c, await save(c, i, userId, null)));
}

export async function updatePurchaseInvoice(id: string, i: PurchaseInput, userId: string): Promise<PurchaseInvoice> {
  if (!isUuid(id)) throw new HttpError(404, "الفاتورة غير موجودة (ربما حُذفت)");
  return withTx(async (c) => getInvoice(c, await save(c, i, userId, id)));
}

/** يحذف الفاتورة ويعيد وصفها (للسجل). المورد يبقى في القائمة لاستخدامه لاحقاً */
export async function deletePurchaseInvoice(id: string): Promise<string> {
  const inv = await getInvoice(pool, id);
  await pool.query(`delete from purchase_invoices where id = $1`, [id]);
  return `${inv.invoiceNumber} · ${inv.supplierName}`;
}

/* ---------------- الاستيراد ---------------- */

// أسماء الأعمدة المقبولة (بعد التطبيع)، فيكفي ملف من نظام محاسبة آخر بعناوين قريبة
const HEADERS: Record<"date" | "number" | "supplier" | "vat" | "subtotal" | "tax" | "total" | "notes", string[]> = {
  date: ["تاريخ الفاتورة", "التاريخ", "تاريخ", "date", "invoice date"],
  number: ["رقم الفاتورة", "الفاتورة", "رقم", "invoice number", "invoice no", "number"],
  supplier: ["اسم المورد", "المورد", "مورد", "supplier", "supplier name", "vendor"],
  vat: ["الرقم الضريبي للمورد", "الرقم الضريبي", "رقم ضريبي", "vat", "vat number", "tax number", "supplier vat"],
  subtotal: ["المبلغ قبل الضريبة", "قبل الضريبة", "المبلغ", "subtotal", "amount", "net"],
  tax: ["الضريبة", "مبلغ الضريبة", "ضريبة القيمة المضافة", "vat amount", "tax"],
  total: ["الإجمالي", "الاجمالي شامل الضريبة", "الإجمالي شامل الضريبة", "المجموع", "total"],
  notes: ["ملاحظات", "ملاحظة", "البيان", "notes", "description"],
};
const key = (s: string) => normalizeAr(String(s ?? "").replace(/[()]/g, " ")).toLowerCase().replace(/\s+/g, " ").trim();

/** تاريخ من خلية: 2026-11-07، 07/11/2026، 2026/11/07، أو رقم تاريخ Excel */
export function parseDateCell(raw: string): string | null {
  const s = latinDigits(String(raw ?? "")).trim();
  if (!s) return null;
  let y: number, m: number, d: number;
  let mt: RegExpMatchArray | null;
  if ((mt = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) [y, m, d] = [+mt[1], +mt[2], +mt[3]];
  else if ((mt = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) [y, m, d] = [+mt[3], +mt[2], +mt[1]];
  else if (/^\d{5}(\.\d+)?$/.test(s)) {
    // رقم تاريخ Excel (أيام منذ 1899-12-30)
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86_400_000);
    return dt.toISOString().slice(0, 10);
  } else return null;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isDate(iso) && y >= 2000 && y <= 2100 ? iso : null;
}

/**
 * يستورد صفوف ملف (الصف الأول عناوين). commit = false للمعاينة فقط (لا يحفظ شيئاً).
 * الصف الذي فيه خطأ يُرفض وحده ويُذكر رقمه، والفاتورة المسجلة مسبقاً (أو المكررة في الملف) تُتخطّى.
 */
export async function importPurchaseInvoices(table: string[][], commit: boolean, userId: string): Promise<ImportReport> {
  const report: ImportReport = { total: 0, valid: 0, imported: 0, preview: [], errors: [], duplicates: [], newSuppliers: [], missingColumns: [] };
  const rows = table.filter((r) => r.some((c) => String(c ?? "").trim() !== ""));
  if (rows.length === 0) throw new HttpError(400, "الملف فارغ");
  const head = rows[0].map(key);
  const col = Object.fromEntries(Object.entries(HEADERS).map(([k, names]) => [k, head.findIndex((h) => names.map(key).includes(h))])) as Record<keyof typeof HEADERS, number>;
  const need: [keyof typeof HEADERS, string][] = [["date", IMPORT_COLUMNS[0]], ["number", IMPORT_COLUMNS[1]], ["supplier", IMPORT_COLUMNS[2]], ["vat", IMPORT_COLUMNS[3]]];
  report.missingColumns = need.filter(([k]) => col[k] < 0).map(([, l]) => l);
  if (col.subtotal < 0 && col.total < 0) report.missingColumns.push(IMPORT_COLUMNS[4]);
  if (report.missingColumns.length) return report;

  // صف «المجموع» في ملف مُصدَّر من النظام يُتجاهل (فيُعاد استيراد الملف المُصدَّر كما هو)
  const data = rows.slice(1).filter((r) => key(String(r[col.date] ?? "")) !== key("المجموع"));
  report.total = data.length;
  if (data.length > IMPORT_MAX_ROWS) throw new HttpError(413, `الملف فيه ${data.length} صفاً، والحد ${IMPORT_MAX_ROWS} في المرة الواحدة. قسّمه إلى ملفات أصغر.`);

  const cell = (r: string[], k: keyof typeof HEADERS) => {
    const v = col[k] >= 0 ? String(r[col[k]] ?? "").trim() : "";
    // Excel قد يحفظ الرقم الضريبي الطويل بصيغة علمية (3.00000000000003E+14)
    return k === "vat" && /^\d(\.\d+)?e\+\d+$/i.test(v) ? Math.round(Number(v)).toFixed(0) : v;
  };
  type Ok = PurchaseInput & { row: number };
  const ok: Ok[] = [];
  data.forEach((r, idx) => {
    const row = idx + 2;   // رقم الصف كما يظهر في Excel (الأول عناوين)
    const fail = (message: string) => report.errors.push({ row, message });
    const date = parseDateCell(cell(r, "date"));
    if (!date) return fail("التاريخ غير مفهوم (اكتبه مثل 2026-11-07 أو 07/11/2026)");
    const number = latinDigits(clean(cell(r, "number"), 61));
    if (!number) return fail("رقم الفاتورة فارغ");
    if (number.length > 60) return fail("رقم الفاتورة طويل جداً");
    const supplier = clean(cell(r, "supplier"), 201);
    if (!supplier) return fail("اسم المورد فارغ");
    if (supplier.length > 200) return fail("اسم المورد طويل جداً");
    const ve = vatError(cell(r, "vat"));
    if (ve) return fail(ve);
    // المبلغ قبل الضريبة، وإن غاب فمن الإجمالي (÷ 1.15)
    let subtotal = parseAmount(cell(r, "subtotal"));
    if (!cell(r, "subtotal")) {
      const total = parseAmount(cell(r, "total"));
      if (!Number.isFinite(total)) return fail("المبلغ قبل الضريبة (أو الإجمالي) فارغ أو غير مفهوم");
      subtotal = round2(total / (1 + VAT_RATE / 100));
    }
    if (!Number.isFinite(subtotal)) return fail("المبلغ قبل الضريبة غير مفهوم");
    if (subtotal < 0 || subtotal >= MAX_AMOUNT) return fail("المبلغ قبل الضريبة غير صحيح");
    // الضريبة والإجمالي إن وُجدا في الملف يجب أن يطابقا الحساب (فرق هللة واحدة مقبول للتقريب)
    const t = calcVat(subtotal);
    const tax = parseAmount(cell(r, "tax")), total = parseAmount(cell(r, "total"));
    if (cell(r, "tax") && cell(r, "subtotal") && (!Number.isFinite(tax) || Math.abs(tax - t.vat) > 0.011)) return fail(`الضريبة في الملف (${cell(r, "tax")}) لا تساوي 15% من المبلغ (${t.vat.toFixed(2)})`);
    if (cell(r, "total") && cell(r, "subtotal") && (!Number.isFinite(total) || Math.abs(total - t.total) > 0.011)) return fail(`الإجمالي في الملف (${cell(r, "total")}) لا يساوي المبلغ مع الضريبة (${t.total.toFixed(2)})`);
    const notes = String(cell(r, "notes")).slice(0, 500);
    ok.push({ row, invoiceDate: date, invoiceNumber: number, supplierName: supplier, supplierVat: normalizeVat(cell(r, "vat")), subtotal: t.subtotal, notes });
  });

  // المكرر داخل الملف نفسه، والمسجّل مسبقاً (بالرقم الضريبي للمورد ورقم الفاتورة)
  const seen = new Set<string>();
  const unique: Ok[] = [];
  for (const i of ok) {
    const k = `${i.supplierVat}|${i.invoiceNumber}`;
    if (seen.has(k)) { report.duplicates.push({ row: i.row, number: i.invoiceNumber, supplier: i.supplierName }); continue; }
    seen.add(k); unique.push(i);
  }
  const existing = unique.length ? (await pool.query(
    `select s.vat_number || '|' || p.invoice_number k from purchase_invoices p join suppliers s on s.id = p.supplier_id
      where (s.vat_number, p.invoice_number) in (select * from unnest($1::text[], $2::text[]))`,
    [unique.map((i) => i.supplierVat), unique.map((i) => i.invoiceNumber)])).rows.map((r) => r.k as string) : [];
  const known = new Set(existing);
  const fresh = unique.filter((i) => {
    if (known.has(`${i.supplierVat}|${i.invoiceNumber}`)) { report.duplicates.push({ row: i.row, number: i.invoiceNumber, supplier: i.supplierName }); return false; }
    return true;
  });
  report.duplicates.sort((a, b) => a.row - b.row);

  const vats = [...new Set(fresh.map((i) => i.supplierVat))];
  const have = new Set(vats.length ? (await pool.query(`select vat_number from suppliers where vat_number = any($1::text[])`, [vats])).rows.map((r) => r.vat_number as string) : []);
  report.newSuppliers = [...new Map(fresh.filter((i) => !have.has(i.supplierVat)).map((i) => [i.supplierVat, i.supplierName])).values()];
  report.valid = fresh.length;
  report.preview = fresh.slice(0, 50).map((i) => {
    const t = calcVat(i.subtotal);
    return { row: i.row, date: i.invoiceDate, number: i.invoiceNumber, supplier: i.supplierName, vat: i.supplierVat, subtotal: t.subtotal, tax: t.vat, total: t.total, newSupplier: !have.has(i.supplierVat) };
  });

  if (commit && fresh.length) {
    await withTx(async (c) => { for (const i of fresh) await save(c, i, userId, null); });
    report.imported = fresh.length;
  }
  return report;
}

/** صفوف التصدير (Excel/CSV) بالترتيب الزمني، بأعمدة قالب الاستيراد نفسها (فيُعاد استيراد الملف المُصدَّر كما هو) */
export async function exportRows(f: PurchaseFilter): Promise<{ header: string[]; rows: (string | number)[][]; totals: PurchaseTotals }> {
  const { invoices, totals } = await listForPrint(f);
  return {
    header: [...IMPORT_COLUMNS],
    rows: invoices.map((i) => [i.invoiceDate, i.invoiceNumber, i.supplierName, i.supplierVat, i.subtotal, i.vatAmount, i.total, i.notes]),
    totals,
  };
}

/** وصف المرشحات بالعربية (لعنوان التقرير واسم الملف) */
export function filterLabel(f: PurchaseFilter): string {
  const parts: string[] = [];
  if (f.from && f.to) parts.push(`من ${f.from} إلى ${f.to}`);
  else if (f.from) parts.push(`من ${f.from}`);
  else if (f.to) parts.push(`حتى ${f.to}`);
  if (f.q) parts.push(`البحث: ${f.q}`);
  return parts.join(" · ");
}

export async function listForPrint(f: PurchaseFilter): Promise<{ invoices: PurchaseInvoice[]; totals: PurchaseTotals }> {
  const w = where(f);
  const { rows } = await pool.query<Row>(`${SELECT} ${w.sql} order by p.invoice_date, p.created_at limit 20000`, w.args);
  const invoices = rows.map(toInvoice);
  return {
    invoices,
    totals: {
      count: invoices.length,
      subtotal: round2(invoices.reduce((t, i) => t + i.subtotal, 0)),
      vat: round2(invoices.reduce((t, i) => t + i.vatAmount, 0)),
      total: round2(invoices.reduce((t, i) => t + i.total, 0)),
    },
  };
}

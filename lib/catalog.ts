import { pool } from "./db";
import type { PoolClient } from "pg";
import { HttpError } from "./errors";

/** unitPrice = سعر البيع، unitCost = سعر الشراء/التكلفة (null = غير محدد) */
export type CatalogItem = { id: string; description: string; unit: string; unitPrice: number; unitCost: number | null; category: string };
type CatalogRow = { id: string; description: string; unit: string; unit_price: string | number; unit_cost: string | number | null; category: string | null };
const map = (r: CatalogRow): CatalogItem => ({ id: r.id, description: r.description, unit: r.unit, unitPrice: Number(r.unit_price), unitCost: r.unit_cost == null ? null : Number(r.unit_cost), category: r.category ?? "" });

function clean(i: Partial<{ description: string; unit: string; unitPrice: number; unitCost: number | null; category: string }>, partial: boolean) {
  const out: { description?: string; unit?: string; unitPrice?: number; unitCost?: number | null; category?: string } = {};
  if (i.description !== undefined || !partial) {
    const d = (i.description ?? "").trim();
    if (!d) throw new HttpError(400, "وصف البند مطلوب");
    if (d.length > 3000) throw new HttpError(400, "وصف البند طويل جداً (الحد 3000 حرف)");
    out.description = d;
  }
  if (i.unit !== undefined || !partial) out.unit = (i.unit ?? "").trim() || "مقطوعية";
  if (i.unitPrice !== undefined || !partial) {
    const p = Number(i.unitPrice);
    if (!Number.isFinite(p) || p < 0) throw new HttpError(400, "السعر يجب أن يكون رقماً صفراً أو أكبر");
    out.unitPrice = Math.round(p * 100) / 100;
  }
  if (i.category !== undefined) out.category = i.category.trim().slice(0, 60);
  if (i.unitCost !== undefined) {                     // null/فراغ = بلا تكلفة
    if (i.unitCost === null || (i.unitCost as unknown) === "") out.unitCost = null;
    else {
      const c = Number(i.unitCost);
      if (!Number.isFinite(c) || c < 0) throw new HttpError(400, "سعر الشراء يجب أن يكون رقماً صفراً أو أكبر");
      out.unitCost = Math.round(c * 100) / 100;
    }
  }
  return out;
}

/** عرض سعر مورد لبند (supplier_catalog_items): السعر null = مرتبط بلا تسعير، فلا يدخل في نطاق السعر */
export type SupplierQuote = { supplierId: string; supplierName: string; price: number | null; notes: string };
export type SupplierQuoteInput = { supplierId: string; price: number | null; notes?: string };
type Q = Pick<PoolClient, "query">;

/** أسعار الموردين لكل بند (لصفحة المكتبة فقط: أسعار شراء داخلية، لا تصل لمحرر عروض الأسعار) */
export async function listSupplierQuotes(): Promise<Record<string, SupplierQuote[]>> {
  const { rows } = await pool.query(
    `select s.catalog_item_id, s.contact_id, s.price, s.notes, e.name, e.company
       from supplier_catalog_items s join external_contacts e on e.id = s.contact_id and e.kind = 'supplier'
      order by s.price nulls last, e.name`);
  const out: Record<string, SupplierQuote[]> = {};
  for (const r of rows) (out[r.catalog_item_id] ??= []).push({
    supplierId: r.contact_id, supplierName: r.company ? `${r.name} · ${r.company}` : r.name, price: r.price == null ? null : Number(r.price), notes: r.notes ?? "" });
  return out;
}

/** يستبدل عروض أسعار الموردين للبند (داخل معاملة الحفظ). مورد واحد مرة واحدة، والمعرّف يجب أن يكون لمورد قائم */
export async function setSupplierQuotes(q: Q, itemId: string, quotes: SupplierQuoteInput[]) {
  if (quotes.length > 100) throw new HttpError(400, "عروض الموردين كثيرة جداً");
  const seen = new Set<string>();
  const clean = quotes.map((x) => {
    if (seen.has(x.supplierId)) throw new HttpError(400, "المورد مكرر في عروض الأسعار");
    seen.add(x.supplierId);
    const price = x.price == null ? null : Math.round(Number(x.price) * 100) / 100;
    if (price !== null && (!Number.isFinite(price) || price < 0)) throw new HttpError(400, "سعر المورد يجب أن يكون رقماً صفراً أو أكبر");
    const notes = (x.notes ?? "").replace(/\s+/g, " ").trim();
    if (notes.length > 300) throw new HttpError(400, "ملاحظة المورد طويلة جداً");
    return { ...x, price, notes };
  });
  if (clean.length) {
    const ids = clean.map((x) => x.supplierId);
    const found = (await q.query(`select count(*)::int n from external_contacts where id = any($1::uuid[]) and kind = 'supplier'`, [ids])).rows[0].n;
    if (found !== ids.length) throw new HttpError(400, "أحد الموردين غير موجود (ربما حُذف أو صار متعاوناً)");
  }
  await q.query(`delete from supplier_catalog_items where catalog_item_id = $1 and not (contact_id = any($2::uuid[]))`, [itemId, clean.map((x) => x.supplierId)]);
  for (const x of clean) await q.query(
    `insert into supplier_catalog_items (contact_id, catalog_item_id, price, notes) values ($1,$2,$3,$4)
     on conflict (contact_id, catalog_item_id) do update set price = excluded.price, notes = excluded.notes, updated_at = now()`,
    [x.supplierId, itemId, x.price, x.notes]);
}

/** تتبع البند: عدد عروض الأسعار (غير القديمة: المعتمدة والمسودات) التي فيها سطر من هذا البند */
export async function catalogUsage(): Promise<Record<string, number>> {
  const { rows } = await pool.query(
    `select i.catalog_item_id, count(distinct d.root_id)::int as n from document_items i join documents d on d.id = i.document_id
      where i.catalog_item_id is not null and d.doc_type = 'quote' and d.status <> 'superseded' group by i.catalog_item_id`);
  return Object.fromEntries(rows.map((r) => [r.catalog_item_id, r.n]));
}

export async function listCatalog(): Promise<CatalogItem[]> {
  const { rows } = await pool.query(`select * from catalog_items order by (category is null or category = ''), category, description`);
  return rows.map(map);
}
export async function createCatalogItem(i: { description: string; unit?: string; unitPrice: number; unitCost?: number | null; category?: string }, q: Q = pool): Promise<CatalogItem> {
  const c = clean(i, false);
  const { rows } = await q.query(`insert into catalog_items (description, unit, unit_price, unit_cost, category) values ($1,$2,$3,$4,$5) returning *`, [c.description, c.unit, c.unitPrice, c.unitCost ?? null, i.category?.trim().slice(0, 60) || null]);
  return map(rows[0]);
}
export async function updateCatalogItem(id: string, i: Partial<{ description: string; unit: string; unitPrice: number; unitCost: number | null; category: string }>, q: Q = pool): Promise<CatalogItem> {
  const cur = (await q.query(`select * from catalog_items where id = $1 for update`, [id])).rows[0];
  if (!cur) throw new HttpError(404, "البند غير موجود");
  const c = clean(i, true);
  const { rows } = await q.query(
    `update catalog_items set description=$2, unit=$3, unit_price=$4, unit_cost=$5, category=$6, updated_at=now() where id=$1 returning *`,
    [id, c.description ?? cur.description, c.unit ?? cur.unit, c.unitPrice ?? cur.unit_price, c.unitCost === undefined ? cur.unit_cost : c.unitCost, c.category === undefined ? cur.category : c.category || null]
  );
  return map(rows[0]);
}
export async function deleteCatalogItem(id: string): Promise<void> {
  const r = await pool.query(`delete from catalog_items where id = $1`, [id]);
  if (!r.rowCount) throw new HttpError(404, "البند غير موجود");
}

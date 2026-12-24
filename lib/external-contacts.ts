import { pool, withTx } from "./db";
import { HttpError } from "./errors";
import { AVAILABILITIES, EXTERNAL_KINDS, type Availability, type ExternalContact, type ExternalKind } from "./external-labels";

/** جهات العمل الخارجية (db/migrations/021_external_contacts.sql). القيم كلها يُدخلها المدير */
export type ExternalInput = Omit<ExternalContact, "id">;

const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const clean = (x: unknown) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim() : "");
const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٫/g, ".").replace(/[٬,]/g, "");

type Row = { id: string; kind: ExternalKind; name: string; trade: string; company: string; phone: string; location: string; visit_cost: string | null; dues: string; availability: Availability; rating: string | null; history: string[]; note: string; catalog_item_ids: string[] };
const toContact = (r: Row): ExternalContact => ({
  id: r.id, kind: r.kind, name: r.name, trade: r.trade, company: r.company, phone: r.phone, location: r.location,
  visitCost: r.visit_cost === null ? null : Number(r.visit_cost), dues: Number(r.dues), availability: r.availability,
  rating: r.rating === null ? null : Number(r.rating), history: r.history ?? [], note: r.note, catalogItemIds: r.catalog_item_ids ?? [],
});

/** القائمة كاملة. withMoney = false (لمن لا يدير المستخدمين) يُخفي المستحقات وتكلفة الزيارة من الخادم نفسه */
export async function listExternalContacts(withMoney: boolean): Promise<ExternalContact[]> {
  const rows = (await pool.query<Row>(`select id, kind, name, trade, company, phone, location, visit_cost, dues, availability, rating, history, note,
            array(select s.catalog_item_id::text from supplier_catalog_items s where s.contact_id = e.id) as catalog_item_ids
       from external_contacts e order by kind, name`)).rows.map(toContact);
  return withMoney ? rows : rows.map((c) => ({ ...c, visitCost: null, dues: 0 }));
}

export function checkExternalInput(v: Partial<Record<keyof ExternalInput, unknown>>): ExternalInput {
  const kind = EXTERNAL_KINDS.includes(v.kind as ExternalKind) ? (v.kind as ExternalKind) : null;
  if (!kind) throw new HttpError(400, "اختر النوع: متعاون أو مورد");
  const name = clean(v.name);
  if (!name) throw new HttpError(400, "الاسم مطلوب");
  const text = (x: unknown, max: number, label: string) => { const s = clean(x); if (s.length > max) throw new HttpError(400, `${label} طويل جداً`); return s; };
  const amount = (x: unknown, label: string, nullable: boolean) => {
    const s = digits(typeof x === "number" ? String(x) : clean(x));
    if (s === "") return nullable ? null : 0;
    if (!/^\d+(\.\d{1,2})?$/.test(s) || Number(s) > 99_999_999) throw new HttpError(400, `${label} يجب أن يكون مبلغاً صحيحاً`);
    return Number(s);
  };
  const ratingRaw = digits(typeof v.rating === "number" ? String(v.rating) : clean(v.rating));
  const rating = ratingRaw === "" ? null : Number(ratingRaw);
  if (rating !== null && (!Number.isFinite(rating) || rating < 1 || rating > 5)) throw new HttpError(400, "التقييم من 1 إلى 5");
  const availability = AVAILABILITIES.includes(v.availability as Availability) ? (v.availability as Availability) : "available";
  const history = (Array.isArray(v.history) ? v.history : []).map(clean).filter(Boolean);
  if (history.length > 50 || history.some((h) => h.length > 80)) throw new HttpError(400, "قائمة التعاملات طويلة جداً");
  // بنود المكتبة للمورد فقط؛ المعرّفات غير الموجودة تُتجاهل عند الحفظ
  const catalogItemIds = kind !== "supplier" ? [] : [...new Set((Array.isArray(v.catalogItemIds) ? v.catalogItemIds : []).filter((x): x is string => typeof x === "string" && isUuid(x)))];
  if (catalogItemIds.length > 500) throw new HttpError(400, "بنود المكتبة المرتبطة كثيرة جداً");
  return {
    kind, name: text(name, 100, "الاسم"), trade: text(v.trade, 80, "المهنة/التخصص"), company: text(v.company, 100, "اسم الشركة"),
    phone: text(digits(clean(v.phone)).replace(/[^\d+\s-]/g, ""), 30, "رقم الجوال"), location: text(v.location, 100, "الموقع"),
    visitCost: amount(v.visitCost, "تكلفة الزيارة", true), dues: amount(v.dues, "المستحقات", false) ?? 0, availability,
    rating: rating === null ? null : Math.round(rating * 10) / 10, history, note: text(v.note, 500, "الملاحظة"), catalogItemIds,
  };
}

const COLS = [`kind`, `name`, `trade`, `company`, `phone`, `location`, `visit_cost`, `dues`, `availability`, `rating`, `history`, `note`];
const vals = (i: ExternalInput) => [i.kind, i.name, i.trade, i.company, i.phone, i.location, i.visitCost, i.dues, i.availability, i.rating, i.history, i.note];

type Q = { query: (s: string, p?: unknown[]) => Promise<{ rows: unknown[] }> };
/**
 * يضبط بنود المكتبة المرتبطة بالجهة (داخل معاملة الحفظ نفسها): يزيل غير المختار ويضيف الجديد بلا سعر،
 * ويُبقي المرتبط سلفاً بسعره وملاحظته (يُسعَّر من نافذة البند في المكتبة)
 */
async function setCatalogLinks(q: Q, id: string, itemIds: string[]) {
  await q.query(`delete from supplier_catalog_items where contact_id = $1 and not (catalog_item_id = any($2::uuid[]))`, [id, itemIds]);
  if (itemIds.length) await q.query(
    `insert into supplier_catalog_items (contact_id, catalog_item_id) select $1, c.id from catalog_items c where c.id = any($2::uuid[]) on conflict do nothing`, [id, itemIds]);
}

export async function createExternal(i: ExternalInput, by: string): Promise<string> {
  return withTx(async (c) => {
    const id: string = (await c.query(`insert into external_contacts (${COLS.join(", ")}, created_by) values (${COLS.map((_, n) => `$${n + 1}`).join(", ")}, $${COLS.length + 1}) returning id`, [...vals(i), by])).rows[0].id;
    await setCatalogLinks(c, id, i.catalogItemIds);
    return id;
  });
}
export async function updateExternal(id: string, i: ExternalInput): Promise<void> {
  if (!isUuid(id)) throw new HttpError(404, "الجهة غير موجودة");
  await withTx(async (c) => {
    const r = await c.query(`update external_contacts set ${COLS.map((col, n) => `${col} = $${n + 2}`).join(", ")}, updated_at = now() where id = $1`, [id, ...vals(i)]);
    if (!r.rowCount) throw new HttpError(404, "الجهة غير موجودة (ربما حُذفت)");
    await setCatalogLinks(c, id, i.catalogItemIds);
  });
}
export async function deleteExternal(id: string): Promise<string> {
  if (!isUuid(id)) throw new HttpError(404, "الجهة غير موجودة");
  const r = await pool.query<{ name: string }>(`delete from external_contacts where id = $1 returning name`, [id]).catch((e) => {
    if (e.code === "23503") throw new HttpError(409, "لهذه الجهة تعاملات مسجلة على عقود، فلا تُحذف حفاظاً على سجل التكاليف.");
    throw e;
  });
  if (!r.rows[0]) throw new HttpError(404, "الجهة غير موجودة (ربما حُذفت)");
  return r.rows[0].name;
}

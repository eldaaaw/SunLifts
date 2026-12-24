import { pgErrorCode, pool } from "./db";
import { HttpError } from "./errors";
import { DEFAULT_UNITS, UNIT_MAX_LEN, normalizeUnit, type Unit } from "./units-defaults";
export type { Unit };

/** قاعدة بلا ترحيل 011 بعد: نرجع القائمة الافتراضية فلا ينكسر النموذج */
export async function listUnits(): Promise<Unit[]> {
  try {
    const { rows } = await pool.query(`select id, name from units order by seq`);
    return rows.map((r) => ({ id: r.id, name: r.name }));
  } catch (e) {
    if (pgErrorCode(e) === "42P01") return DEFAULT_UNITS.map((n) => ({ id: n, name: n }));
    throw e;
  }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function clean(raw: string) {
  const name = normalizeUnit(raw ?? "");
  if (!name) throw new HttpError(400, "اسم الوحدة مطلوب");
  if (name.length > UNIT_MAX_LEN) throw new HttpError(400, `اسم الوحدة طويل (الحد ${UNIT_MAX_LEN} حرفاً)`);
  return name;
}
/** إضافة وحدة (إن وُجدت تُعاد كما هي بلا تكرار) */
export async function addUnit(raw: string): Promise<Unit> {
  const name = clean(raw);
  const r = await pool.query(`insert into units (name) values ($1) on conflict (tenant_id, name) do update set name = excluded.name returning id, name`, [name]);
  return { id: r.rows[0].id, name: r.rows[0].name };
}
/** إعادة تسمية: تُحدَّث بنود المكتبة بالاسم الجديد؛ العروض والعقود المحفوظة لا تتغير (نصها محفوظ فيها). */
export async function renameUnit(id: string, raw: string): Promise<Unit> {
  const name = clean(raw);
  if (!UUID.test(id)) throw new HttpError(404, "الوحدة غير موجودة");
  const cur = (await pool.query(`select name from units where id = $1`, [id])).rows[0];
  if (!cur) throw new HttpError(404, "الوحدة غير موجودة");
  const dup = (await pool.query(`select 1 from units where name = $1 and id <> $2`, [name, id])).rowCount;
  if (dup) throw new HttpError(409, "توجد وحدة بهذا الاسم");
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(`update units set name = $2 where id = $1`, [id, name]);
    await c.query(`update catalog_items set unit = $2 where unit = $1`, [cur.name, name]);
    await c.query("commit");
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
  return { id, name };
}
/** حذف من القائمة فقط: البنود والعروض التي استعملتها تحتفظ بنصها */
export async function deleteUnit(id: string): Promise<void> {
  if (!UUID.test(id)) throw new HttpError(404, "الوحدة غير موجودة");
  const r = await pool.query(`delete from units where id = $1`, [id]);
  if (!r.rowCount) throw new HttpError(404, "الوحدة غير موجودة");
}

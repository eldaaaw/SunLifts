import type { PoolClient } from "pg";
import { pool, withTx } from "./db";
import { HttpError } from "./errors";
import type { Installation, InstallationData, InstallationSummary } from "./installation-types";
import { can, canAny, LIBRARY_ADD, LIBRARY_VIEW, type SessionUser } from "./permissions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * الصلاحيات (كبنود المكتبة): الرؤية لمن يصل للمكتبة، والتكلفة والربح لمن يرى التكلفة فقط (وغيره يرى سعر البيع وحده).
 * الإضافة لمن يضيف للمكتبة ويرى التكلفة (التركيبة تُبنى من فواتير الموردين بتكاليفها)، والتعديل والحذف لمن يديرها.
 */
export function installationAccess(u: SessionUser | null) {
  const view = canAny(u, LIBRARY_VIEW), costs = view && (can(u, "catalog.manage") || can(u, "costs.view"));
  return { view, costs, add: costs && canAny(u, LIBRARY_ADD), manage: costs && can(u, "catalog.manage") };
}

/** حذف التكلفة والربح والمورد (بيانات الشراء) قبل الإرسال لمن لا يرى التكلفة (في الخادم، فلا تصل إلى المتصفح ولا تُرى في مصدر الصفحة) */
export function withoutCosts(x: InstallationSummary): InstallationSummary;
export function withoutCosts(x: Installation): Installation;
export function withoutCosts(x: InstallationSummary | Installation): InstallationSummary | Installation {
  if ("stages" in x && Array.isArray(x.stages))
    return { ...x, supplierName: null, stages: x.stages.map((s) => ({ ...s, items: s.items.map((i) => ({ ...i, unitCost: null, totalCost: null })) })) };
  return { ...x, supplierName: null, totalCost: null, profit: null };
}

/** بطاقات المكتبة: لكل تركيبة عدد مراحلها وبنودها، وإجماليا التكلفة والبيع (مجموع العمودين المحسوبين بدقة numeric) والربح بينهما */
export async function listInstallations(): Promise<InstallationSummary[]> {
  const { rows } = await pool.query(
    `select i.id, i.name, i.type, i.stops, i.supplier_name, i.updated_at,
            (select count(*)::int from installation_stages s where s.installation_id = i.id) as stages,
            count(it.id)::int as items, coalesce(sum(it.total_cost), 0) as total_cost, coalesce(sum(it.total_price), 0) as total_price,
            coalesce(sum(it.total_price), 0) - coalesce(sum(it.total_cost), 0) as profit
       from installations i
       left join installation_stages s on s.installation_id = i.id
       left join installation_items it on it.stage_id = s.id
      group by i.id
      order by i.stops, i.name`);
  return rows.map((r) => ({ id: r.id, name: r.name, type: r.type, stops: r.stops, supplierName: r.supplier_name, stages: r.stages, items: r.items,
    totalCost: Number(r.total_cost), totalPrice: Number(r.total_price), profit: Number(r.profit), updatedAt: r.updated_at.toISOString() }));
}

export async function getInstallation(id: string): Promise<Installation | null> {
  if (!UUID.test(id)) return null;
  const head = (await pool.query(`select id, name, type, stops, supplier_name, updated_at from installations where id = $1`, [id])).rows[0];
  if (!head) return null;
  const { rows } = await pool.query(
    `select s.id as stage_id, s.name as stage, it.item_code, it.name, it.unit, it.quantity, it.unit_cost, it.total_cost, it.unit_price, it.total_price
       from installation_stages s left join installation_items it on it.stage_id = s.id
      where s.installation_id = $1 order by s.sort_order, it.sort_order`, [id]);
  const stages = new Map<string, Installation["stages"][number]>();
  for (const r of rows) {
    if (!stages.has(r.stage_id)) stages.set(r.stage_id, { name: r.stage, items: [] });
    if (r.name != null) stages.get(r.stage_id)!.items.push({ itemCode: r.item_code, name: r.name, unit: r.unit, quantity: Number(r.quantity),
      unitCost: Number(r.unit_cost), totalCost: Number(r.total_cost), unitPrice: Number(r.unit_price), totalPrice: Number(r.total_price) });
  }
  return { id: head.id, name: head.name, type: head.type, stops: head.stops, supplierName: head.supplier_name, updatedAt: head.updated_at.toISOString(), stages: [...stages.values()] };
}

/** حفظ التركيبة كاملة في معاملة واحدة: المراحل والبنود تُستبدل بما في النموذج (بترتيبه) */
export async function saveInstallation(d: InstallationData, userId: string, id?: string): Promise<string> {
  return withTx((c) => writeInstallation(c, d, userId, id));
}

/** الكتابة نفسها داخل معاملة قائمة (لإدراج عدة تركيبات معاً، كالبيانات الأولية) */
export async function writeInstallation(c: PoolClient, d: InstallationData, userId: string, id?: string): Promise<string> {
  let installationId = id;
  if (id) {
    const r = await c.query(`update installations set name = $2, type = $3, stops = $4, supplier_name = $5, updated_at = now() where id = $1`, [id, d.name, d.type, d.stops, d.supplierName]);
    if (!r.rowCount) throw new HttpError(404, "التركيبة غير موجودة (ربما حُذفت)");
    await c.query(`delete from installation_stages where installation_id = $1`, [id]);
  } else {
    installationId = (await c.query(`insert into installations (name, type, stops, supplier_name, created_by) values ($1, $2, $3, $4, $5) returning id`, [d.name, d.type, d.stops, d.supplierName, userId])).rows[0].id;
  }
  for (const [si, s] of d.stages.entries()) {
    const stageId = (await c.query(`insert into installation_stages (installation_id, name, sort_order) values ($1, $2, $3) returning id`, [installationId, s.name, si])).rows[0].id;
    await c.query(
      `insert into installation_items (stage_id, sort_order, item_code, name, unit, quantity, unit_cost, unit_price)
       select $1, x.ord - 1, x.code, x.name, x.unit, x.qty, x.cost, x.price
         from unnest($2::text[], $3::text[], $4::text[], $5::numeric[], $6::numeric[], $7::numeric[]) with ordinality as x(code, name, unit, qty, cost, price, ord)`,
      [stageId, s.items.map((i) => i.itemCode), s.items.map((i) => i.name), s.items.map((i) => i.unit), s.items.map((i) => i.quantity),
        s.items.map((i) => i.unitCost), s.items.map((i) => i.unitPrice)]);
  }
  return installationId!;
}

/** موردو التركيبات المستعملون (لاقتراحهم في حقل المورد) */
export async function installationSuppliers(): Promise<string[]> {
  const { rows } = await pool.query<{ s: string }>(`select distinct supplier_name as s from installations where supplier_name is not null order by 1`);
  return rows.map((r) => r.s);
}

export async function deleteInstallation(id: string): Promise<string> {
  const r = await pool.query(`delete from installations where id = $1 returning name`, [id]);
  if (!r.rowCount) throw new HttpError(404, "التركيبة غير موجودة (ربما حُذفت)");
  return r.rows[0].name;
}

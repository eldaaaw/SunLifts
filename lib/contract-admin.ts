import { db, withTx } from "./db";
import { HttpError } from "./errors";
import { setTracking } from "./tracking";
import type { ContractState } from "./tracking-labels";
import { afterCommitSweep } from "./storage-gc";

/** سبب الحذف منظّفاً، أو خطأ إن كان فارغاً أو طويلاً. يُستدعى قبل التحقق من الرقم السري، ومرة أخرى عند الحذف */
export function checkDeleteReason(reason: string): string {
  const r = reason.replace(/\r\n/g, "\n").trim();
  if (!r) throw new HttpError(400, "اكتب سبب الحذف");
  if (r.length > 2000) throw new HttpError(400, "سبب الحذف طويل جداً (الحد 2000 حرف)");
  return r;
}

/**
 * حذف عقد نهائياً (سلسلة مراجعاته كلها). للمدير فقط، بسبب مكتوب ورقمه السري (يُتحقق منه في مسار الـ API).
 *  - تُحفظ لقطة كاملة (الوثائق والبنود والحالة والعمولة وسبب الحذف) في deleted_archive قبل الحذف للاسترجاع اليدوي.
 *  - يُرفض إن سُلِّمت عمولة للمندوب عن هذا العقد (ألغِ العقد بدل حذفه كي لا تختل أرصدة المناديب).
 *  - الـ Trigger يمنع حذف الوثائق المعتمدة إلا داخل هذه المعاملة التي تضبط app.purge.
 */
export async function purgeContract(rootId: string, reason: string, by: string): Promise<{ serial: string | null }> {
  if (!/^[0-9a-f-]{36}$/i.test(rootId)) throw new HttpError(404, "العقد غير موجود");
  const why = checkDeleteReason(reason);
  const done = await withTx(async (c) => {
    const docs = (await c.query(`select * from documents where root_id = $1 order by revision for update`, [rootId])).rows;
    if (docs.length === 0) throw new HttpError(404, "العقد غير موجود");
    if (docs[0].doc_type !== "contract") throw new HttpError(400, "هذا ليس عقداً");
    const current = [...docs].reverse().find((d) => d.status === "confirmed") ?? docs[docs.length - 1];
    const serial: string | null = current.serial_number ?? null;

    const paid = Number((await c.query(`select count(*) n from commission_payments where root_id = $1`, [rootId])).rows[0].n);
    if (paid > 0) throw new HttpError(409, "سُلِّمت عمولة للمندوب عن هذا العقد، فلا يُحذف. ألغِ العقد بدل ذلك.");
    // السجلات المالية تحمي العقد (restrict): فاتورة عليه أو تسوية لعمولته
    const fin = Number((await c.query(`select (select count(*) from invoices where contract_root_id = $1) + (select count(*) from commission_adjustments where commission_root_id = $1) n`, [rootId])).rows[0].n);
    if (fin > 0) throw new HttpError(409, "على هذا العقد فواتير أو تسويات عمولة مسجلة، فلا يُحذف. ألغِ العقد بدل ذلك.");
    // عقد جُدِّد بعقد آخر: يشير إليه التجديد (والعقد المجدِّد المعتمد مقفل)، فلا يُحذف
    const renewal = (await c.query(`select serial_number from documents where renewal_of_contract_id = $1 limit 1`, [rootId])).rows[0];
    if (renewal) throw new HttpError(409, `جُدِّد هذا العقد بالعقد ${renewal.serial_number ?? "(مسودة)"}، فلا يُحذف. ألغِه بدل ذلك.`);

    const ids = docs.map((d) => d.id);
    const snapshot = {
      deletion: { reason: why, by, at: new Date().toISOString() },
      documents: docs,
      items: (await c.query(`select * from document_items where document_id = any($1::uuid[]) order by document_id, position`, [ids]).catch(() => ({ rows: [] }))).rows,
      clauses: (await c.query(`select * from document_clauses where document_id = any($1::uuid[]) order by document_id, position`, [ids]).catch(() => ({ rows: [] }))).rows,
      client: (await c.query(`select * from clients where id = $1`, [current.client_id])).rows[0] ?? null,
      tracking: (await c.query(`select * from contract_tracking where root_id = $1`, [rootId])).rows[0] ?? null,
      visits: (await c.query('select * from monthly_visits where contract_root_id=$1', [rootId])).rows,
      visitHistory: (await c.query('select h.* from visit_history h join monthly_visits v on v.id=h.visit_id where v.contract_root_id=$1 order by h.id', [rootId])).rows,
      visitTemplates: (await c.query('select * from visit_checklist_templates where contract_root_id=$1', [rootId])).rows,
      renewalEvents: (await c.query(`select * from contract_renewal_events where contract_root_id = $1 order by created_at`, [rootId])).rows,
      followups: (await c.query(`select * from receivable_followups where root_id = $1 order by created_at`, [rootId])).rows,
      pmSchedules: (await c.query(`select * from pm_schedules where contract_root_id = $1`, [rootId])).rows,
      pmVisits: (await c.query(`select v.* from pm_visits v join pm_schedules s on s.id = v.schedule_id where s.contract_root_id = $1 order by v.due_date`, [rootId])).rows,
      pmItems: (await c.query(`select i.* from pm_visit_items i join pm_visits v on v.id = i.visit_id join pm_schedules s on s.id = v.schedule_id where s.contract_root_id = $1 order by i.visit_id, i.position`, [rootId])).rows,
      commission: (await c.query(`select * from commissions where root_id = $1`, [rootId])).rows[0] ?? null,
      externalTransactions: (await c.query(`select * from external_transactions where contract_root_id = $1 order by occurred_on`, [rootId])).rows,
    };
    await c.query(`insert into deleted_archive (root_id, serial, snapshot, deleted_by) values ($1,$2,$3,$4)`, [rootId, serial, JSON.stringify(snapshot), by]);

    await c.query(`select set_config('app.purge', 'on', true)`);       // local للمعاملة الحالية فقط
    await c.query(`delete from documents where root_id = $1`, [rootId]);
    // المهام المرتبطة بالعقد تبقى، بلا ربط
    await c.query(`update tasks set contract_root = null where contract_root = $1`, [rootId]);
    return { serial };
  });
  await afterCommitSweep();   // صور زيارات الصيانة الوقائية وتواقيعها حُذفت بالتسلسل ودخلت طابور التنظيف
  return done;
}

/**
 * حذف عرض سعر نهائياً (سلسلة مراجعاته كلها، المعتمد والمسودة): بصلاحية quotes.delete وسبب مكتوب وكلمة مرور المستخدم.
 *  - لقطة كاملة في deleted_archive قبل الحذف (الوثائق والبنود والحالة ومتابعة التنفيذ) للاسترجاع اليدوي.
 *  - يُرفض إن كان عليه فاتورة (السجلات المالية تحميه) أو عمولة مسلَّمة.
 *  - البلاغ والزيارة والمعاينة المرتبطة به تبقى، ويُفك ربطها فقط (on delete set null)؛ متابعة تنفيذه تُحذف معه.
 */
export async function purgeQuote(rootId: string, reason: string, by: string): Promise<{ serial: string | null }> {
  if (!/^[0-9a-f-]{36}$/i.test(rootId)) throw new HttpError(404, "عرض السعر غير موجود");
  const why = checkDeleteReason(reason);
  return withTx(async (c) => {
    const docs = (await c.query(`select * from documents where root_id = $1 order by revision for update`, [rootId])).rows;
    if (docs.length === 0) throw new HttpError(404, "عرض السعر غير موجود");
    if (docs[0].doc_type !== "quote") throw new HttpError(400, "هذا ليس عرض سعر");
    const current = [...docs].reverse().find((d) => d.status === "confirmed") ?? docs[docs.length - 1];
    const serial: string | null = current.serial_number ?? null;

    const inv = Number((await c.query(`select count(*) n from invoices where quote_root_id = $1`, [rootId])).rows[0].n);
    if (inv > 0) throw new HttpError(409, "على هذا العرض فواتير مسجلة، فلا يُحذف. غيّر حالته إلى «مرفوض» بدل ذلك.");
    const paid = Number((await c.query(`select count(*) n from commission_payments where root_id = $1`, [rootId])).rows[0].n);
    if (paid > 0) throw new HttpError(409, "سُلِّمت عمولة عن هذا العرض، فلا يُحذف.");

    const ids = docs.map((d) => d.id);
    const rows = async (sql: string, args: unknown[]) => (await c.query(sql, args).catch(() => ({ rows: [] }))).rows;
    const snapshot = {
      deletion: { reason: why, by, at: new Date().toISOString() },
      documents: docs,
      items: await rows(`select * from document_items where document_id = any($1::uuid[]) order by document_id, position`, [ids]),
      clauses: await rows(`select * from document_clauses where document_id = any($1::uuid[]) order by document_id, position`, [ids]),
      client: (await c.query(`select * from clients where id = $1`, [current.client_id])).rows[0] ?? null,
      followups: await rows(`select * from receivable_followups where root_id = $1 order by created_at`, [rootId]),
      quoteTracking: (await c.query(`select * from quote_tracking where root_id = $1`, [rootId])).rows[0] ?? null,
      commission: (await rows(`select * from commissions where root_id = $1`, [rootId]))[0] ?? null,
      execution: (await rows(`select * from executions where quote_root_id = $1`, [rootId]))[0] ?? null,
      executionTasks: await rows(`select * from execution_tasks where quote_root_id = $1 order by position`, [rootId]),
      executionVisits: await rows(`select * from execution_visits where quote_root_id = $1`, [rootId]),
      links: {
        tickets: await rows(`select id, number from tickets where quote_root_id = $1`, [rootId]),
        ticketParts: await rows(`select id, ticket_id from ticket_part_usages where quoted_root_id = $1`, [rootId]),
        visits: await rows(`select id from monthly_visits where quote_root_id = $1`, [rootId]),
        pmVisits: await rows(`select id from pm_visits where quote_root_id = $1`, [rootId]),
        inspections: await rows(`select id from inspections where quote_root_id = $1`, [rootId]),
      },
    };
    await c.query(`insert into deleted_archive (root_id, serial, snapshot, deleted_by) values ($1,$2,$3,$4)`, [rootId, serial, JSON.stringify(snapshot), by]);
    await c.query(`select set_config('app.purge', 'on', true)`);       // local للمعاملة الحالية فقط
    await c.query(`delete from documents where root_id = $1`, [rootId]);
    return { serial };
  });
}

/**
 * تعديل سريع بلا مراجعة جديدة (بتأكيد كلمة مرور المستخدم، انظر PATCH /api/contracts/:rootId):
 *  - الاسم الداخلي لكل صفوف السلسلة (المعتمد والقديم ومسودة المراجعة إن وُجدت) فلا يعود القديم عند اعتماد المراجعة.
 *    القفل يسمح به وحده (ترحيل 034) لأنه لا يُطبع.
 *  - الحالة عبر setTracking نفسها التي تستخدمها لوحة حالة العقد (وتعيد جدولة الزيارات).
 */
export async function quickEditContract(rootId: string, e: { internalName?: string; state?: ContractState }) {
  const ok = /^[0-9a-f-]{36}$/i.test(rootId)
    && (await db.query(`select 1 from documents where id = $1 and root_id = id and doc_type = 'contract'`, [rootId])).rowCount;
  if (!ok) throw new HttpError(404, "العقد غير موجود");
  const name = e.internalName === undefined ? undefined : e.internalName.trim();
  if (name !== undefined)
    await db.query(`update documents set internal_name = $2 where root_id = $1 and internal_name is distinct from $2`, [rootId, name || null]);
  if (e.state !== undefined) await setTracking(rootId, { state: e.state });
  return { internalName: name, state: e.state };
}

import type { PoolClient } from "pg";
import { pool, withTx } from "./db";
import { todayRiyadh } from "./dates";

/**
 * إعادة توزيع زيارات العقود المستوردة (مرة واحدة): الاستيراد جعل بدايات العقود يوماً واحداً فتجمّعت زياراتها في يوم الشهر نفسه.
 *  - الهدف: العقود المعتمدة السارية المستوردة (meta.imported) التي لم يُحدَّد لها يوم زيارة ثابت بعد (contract_tracking.visit_day).
 *    فإعادة التشغيل لا تعيد خلطها، والعقود المنشأة يدوياً لا تُمس.
 *  - لكل عقد يوم ثابت من 1 إلى 28 بتوزيع متساوٍ على الشهر (بترتيب أرقام العقود): العقد i من N يأخذ 1 + ⌊i × 28 / N⌋.
 *  - الزيارات المجدولة من اليوم فصاعداً تنتقل إلى يوم عقدها في شهرها؛ الجمعة تُقدَّم للخميس (واليوم الأول يُؤخَّر للسبت).
 *    لا تنتقل زيارة إلى ما قبل اليوم أو خارج مدة العقد، ولا تُمس المنفّذة. والأشهر القادمة يولّدها المولّد باليوم نفسه (ترحيل 041).
 */
export type RedistributionResult = { contracts: number; visits: number; days: number[] };

type Target = { root_id: string; start_on: string; end_on: string };

const TARGETS = `
  select x.root_id, x.start_on::text, x.end_on::text from (
    select distinct on (d.root_id) d.root_id, d.serial_number,
           coalesce(nullif(d.meta->>'startDate', '')::date, d.issue_date) as start_on,
           coalesce(nullif(d.meta->>'endDate', '')::date, (coalesce(nullif(d.meta->>'startDate', '')::date, d.issue_date) + interval '1 year - 1 day')::date) as end_on
      from documents d left join contract_tracking t on t.root_id = d.root_id
     where d.doc_type = 'contract' and d.status = 'confirmed' and d.meta->>'imported' = 'true'
       and coalesce(t.state, 'active') = 'active' and t.visit_day is null
     order by d.root_id, d.revision desc
  ) x order by x.serial_number, x.root_id`;

/** يوم الزيارة في شهر الخدمة (YYYY-MM-01) ليوم العقد الثابت، مع قاعدة الجمعة */
export function visitDate(serviceMonth: string, day: number): string {
  const [y, m] = serviceMonth.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1, day));
  if (d.getUTCDay() === 5) d.setUTCDate(day > 1 ? day - 1 : day + 1);   // الجمعة → الخميس (اليوم الأول → السبت)
  return d.toISOString().slice(0, 10);
}
const dayOf = (i: number, n: number) => 1 + Math.floor((i * 28) / n);

async function plan(q: PoolClient | typeof pool) {
  const targets = (await q.query<Target>(TARGETS)).rows;
  const days = new Map(targets.map((t, i) => [t.root_id, dayOf(i, targets.length)]));
  const today = todayRiyadh();
  const visits = targets.length ? (await q.query<{ id: string; root: string; month: string; scheduled: string }>(
    `select id, contract_root_id as root, service_month::text as month, scheduled_date::text as scheduled from monthly_visits
      where contract_root_id = any($1::uuid[]) and status = 'scheduled' and scheduled_date >= $2::date`, [targets.map((t) => t.root_id), today])).rows : [];
  const byRoot = new Map(targets.map((t) => [t.root_id, t]));
  const moves = visits.flatMap((v) => {
    const t = byRoot.get(v.root)!, day = days.get(v.root)!;
    const original = `${v.month.slice(0, 8)}${String(day).padStart(2, "0")}`, scheduled = visitDate(v.month, day);
    // لا قبل اليوم ولا خارج مدة العقد، ولا تغيير بلا داعٍ
    if (scheduled < today || scheduled < t.start_on || scheduled > t.end_on || scheduled === v.scheduled) return [];
    return [{ id: v.id, original, scheduled }];
  });
  return { targets, days, moves };
}

/** معاينة بلا حفظ: عدد العقود والزيارات التي ستُنقل */
export async function previewRedistribution(): Promise<RedistributionResult> {
  const p = await plan(pool);
  return { contracts: p.targets.length, visits: p.moves.length, days: [...p.days.values()] };
}

/** التنفيذ في معاملة واحدة (بقفل المولّد نفسه فلا يتزامنان). userId يظهر في سجل كل زيارة نُقلت */
export async function applyRedistribution(userId: string): Promise<RedistributionResult> {
  return withTx(async (c) => {
    await c.query(`select pg_advisory_xact_lock(20261013, 12)`);
    const p = await plan(c);
    if (!p.targets.length) return { contracts: 0, visits: 0, days: [] };
    await c.query("select set_config('app.visit_user', $1, true)", [userId]);
    await c.query(
      `insert into contract_tracking (root_id, visit_day) select * from unnest($1::uuid[], $2::smallint[])
       on conflict (root_id) do update set visit_day = excluded.visit_day, updated_at = now()`,
      [[...p.days.keys()], [...p.days.values()]]);
    if (p.moves.length) await c.query(
      `update monthly_visits v set original_date = x.orig, scheduled_date = x.sched, version = v.version + 1, updated_at = now()
         from unnest($1::uuid[], $2::date[], $3::date[]) as x(id, orig, sched) where v.id = x.id`,
      [p.moves.map((m) => m.id), p.moves.map((m) => m.original), p.moves.map((m) => m.scheduled)]);
    for (const root of p.days.keys()) await c.query(`select refresh_contract_next_visit($1)`, [root]);
    return { contracts: p.targets.length, visits: p.moves.length, days: [...p.days.values()] };
  });
}

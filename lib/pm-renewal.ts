import type { Queryable } from "./db";
import { HttpError } from "./errors";
import { todayRiyadh } from "./dates";

/**
 * ينقل جداول الصيانة الوقائية إلى عقد التجديد بنسخها عليه: جدول العقد السابق يكمل زياراته حتى نهاية مدته ويبقى سجله معه،
 * والنسخة لا تُنشئ زيارات إلا بعد اعتماد عقدها (pm_contract_window). تبدأ من المرجع نفسه فلا يختل إيقاع الدورية.
 */
export async function copySchedulesToRenewal(c: Queryable, from: string, to: string, ids: string[], userId?: string): Promise<number> {
  const unique = [...new Set(ids)];
  if (!unique.length) return 0;
  const r = await c.query(
    `insert into pm_schedules (title, contract_root_id, frequency, start_date, end_date, generate_from, assigned_to, checklist, notes, created_by)
     select s.title, $2, s.frequency, s.start_date, case when s.end_date > o.end_on then s.end_date end, $4::date, s.assigned_to, s.checklist, s.notes, $5
       from pm_schedules s
       cross join lateral (select contract_end_on(meta, issue_date) as end_on from documents where root_id = $1 and status = 'confirmed' order by revision desc limit 1) o
      where s.contract_root_id = $1 and s.active and s.id = any($3::uuid[])`, [from, to, unique, todayRiyadh(), userId ?? null]);
  if (r.rowCount !== unique.length) throw new HttpError(409, "تغيّرت جداول الصيانة المختارة. أعد فتح نافذة التجديد.");
  return unique.length;
}

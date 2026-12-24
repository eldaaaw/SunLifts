import { pool } from "./db";
import type { Specialty } from "./specialty";

/**
 * دليل فريق العمل: الحسابات الفعّالة بأسمائها وأدوارها وأرقامها. «متصل الآن» = نشاط خلال آخر 10 دقائق (الجلسة تُلمس كل 5 دقائق).
 * visitsDone / tasksDone: ما أنجزه فعلاً (زيارات دورية سجّل إتمامها، ومهام أنجزها) لبطاقة الملف
 */
export type TeamMember = { id: string; name: string; role: string; jobTitle: string; specialty: Specialty | null; phone: string; online: boolean; visitsDone: number; tasksDone: number };

export const ONLINE_WINDOW_MIN = 10;

export async function listTeam(): Promise<TeamMember[]> {
  const { rows } = await pool.query(
    `select u.id, u.display_name, r.name as role, u.job_title, u.specialty, u.phone,
            coalesce((select max(s.last_seen_at) from sessions s where s.user_id = u.id and s.expires_at > now()) > now() - ($1 || ' minutes')::interval, false) as online,
            (select count(*)::int from monthly_visits v where v.completed_by = u.id and v.status in ('completed_clear', 'completed_notes')) as visits_done,
            (select count(*)::int from tasks t where t.done_by = u.id and t.done_at is not null) as tasks_done
       from users u join roles r on r.id = u.role_id
      where u.active
      order by u.display_name`, [String(ONLINE_WINDOW_MIN)]);
  return rows.map((r) => ({ id: r.id, name: r.display_name, role: r.role, jobTitle: r.job_title ?? "", specialty: r.specialty, phone: r.phone ?? "", online: r.online, visitsDone: r.visits_done, tasksDone: r.tasks_done }));
}

import type { PoolClient } from "pg";
import { pool } from "./db";

// الإشعارات الشخصية المخزّنة (حدث وقع لهذا المستخدم)، بخلاف التنبيهات المحسوبة في lib/notifications.ts
export type UserNotification = { id: string; kind: string; title: string; href: string; createdAt: string; read: boolean };

/** الإشعارات تبقى ظاهرة 30 يوماً */
const KEEP_DAYS = 30;
type Q = Pick<PoolClient, "query">;

export async function notifyUser(n: { userId: string; kind: string; refId?: string; actorId?: string; title: string; href?: string }, c: Q = pool) {
  await c.query(`insert into user_notifications (user_id, kind, ref_id, actor_id, title, href) values ($1, $2, $3, $4, $5, $6)`,
    [n.userId, n.kind, n.refId ?? null, n.actorId ?? null, n.title.slice(0, 400), n.href ?? ""]);
}

/** يسحب ما لم يُقرأ بعد لحدث تراجع عنه فاعله (مثل إعادة فتح مهمة بعد إنجازها مباشرة) */
export async function withdrawUnread(kind: string, refId: string, actorId: string, c: Q = pool) {
  await c.query(`delete from user_notifications where kind = $1 and ref_id = $2 and actor_id = $3 and read_at is null`, [kind, refId, actorId]);
}

export async function listUserNotifications(userId: string): Promise<UserNotification[]> {
  const { rows } = await pool.query(
    `select id, kind, title, href, created_at, read_at is not null as read from user_notifications
      where user_id = $1 and created_at > now() - interval '${KEEP_DAYS} days' order by created_at desc limit 100`, [userId]);
  return rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, href: r.href, createdAt: new Date(r.created_at).toISOString(), read: r.read }));
}

export async function countUnread(userId: string): Promise<number> {
  return Number((await pool.query(`select count(*) n from user_notifications where user_id = $1 and read_at is null`, [userId])).rows[0].n);
}

/** يعلّم إشعارات المستخدم نفسه فقط كمقروءة */
export async function markRead(userId: string, ids: string[]) {
  if (!ids.length) return;
  await pool.query(`update user_notifications set read_at = now() where user_id = $1 and id = any($2::uuid[]) and read_at is null`, [userId, ids]);
}

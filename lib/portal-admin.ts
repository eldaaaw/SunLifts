import { db, pgErrorCode, withTx, type Queryable } from "./db";
import { HttpError } from "./errors";
import { can, type SessionUser } from "./permissions";
import { saudiMobile } from "./phone";
import { newInviteToken } from "./portal-auth";
import { INVITE_DAYS, type PortalInvite, type PortalUpdate, type PortalUserRow } from "./portal-types";

/** إدارة مستخدمي البوابة من ملف العميل (portal.manage). المسارات تسجّل العمليات في سجل العمليات */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = "مستخدم البوابة غير موجود";
/** من لا يرى المطالبات المالية لا يتيحها لغيره، ولا يصدر رابط دعوة لحساب يراها، ولا يوسّع مبانيه */
function checkFinance(me: SessionUser, finance: boolean) {
  if (finance && !can(me, "payments.manage")) throw new HttpError(403, "إتاحة المستحقات المالية تتطلب صلاحية المطالبات المالية");
}

export async function listPortalUsers(clientId: string): Promise<PortalUserRow[]> {
  if (!UUID.test(clientId)) return [];
  return (await db.query(
    `select u.id, u.name, u.phone, u.can_view_finance, u.last_login_at,
            case when not u.active then 'revoked' when u.password_hash is not null then 'active' when u.invite_expires_at > now() then 'invited' else 'expired' end as status,
            coalesce((select array_agg(b.id) from portal_building_access a join buildings b on b.id = a.building_id and b.client_id = u.client_id where a.portal_user_id = u.id), '{}') as buildings
       from portal_users u where u.client_id = $1 order by u.active desc, u.created_at`, [clientId])).rows.map((r) => ({
    id: r.id, name: r.name, phone: r.phone, status: r.status, canViewFinance: r.can_view_finance, buildingIds: r.buildings, lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
  }));
}

/** يستبدل المباني الممنوحة. كلها من مباني العميل نفسه، وإلا يُرفض الطلب كله */
async function setBuildings(c: Queryable, userId: string, clientId: string, ids: string[], by: string) {
  const own = (await c.query(`select id from buildings where client_id = $1 and id = any($2::uuid[]) for share`, [clientId, ids])).rowCount;
  if (own !== ids.length) throw new HttpError(400, "أحد المباني المختارة ليس من مباني هذا العميل");
  await c.query(`delete from portal_building_access where portal_user_id = $1 and building_id <> all($2::uuid[])`, [userId, ids]);
  await c.query(`insert into portal_building_access (portal_user_id, building_id, created_by) select $1, unnest($2::uuid[]), $3 on conflict do nothing`, [userId, ids, by]);
}
async function lockUser(c: Queryable, id: string) {
  const u = UUID.test(id) ? (await c.query(`select id, client_id, name, phone, can_view_finance, active from portal_users where id = $1 for update`, [id])).rows[0] : null;
  if (!u) throw new HttpError(404, NOT_FOUND);
  return u as { id: string; client_id: string; name: string; phone: string; can_view_finance: boolean; active: boolean };
}

export type Invited = { id: string; name: string; phone: string; token: string };
export async function invitePortalUser(clientId: string, i: PortalInvite, me: SessionUser): Promise<Invited> {
  checkFinance(me, i.canViewFinance);
  const phone = saudiMobile(i.phone);
  if (!phone) throw new HttpError(400, "رقم الجوال غير صالح. اكتبه بصيغة 05XXXXXXXX.");
  if (!UUID.test(clientId) || !(await db.query(`select 1 from clients where id = $1`, [clientId])).rowCount) throw new HttpError(404, "العميل غير موجود");
  const { token, hash } = await newInviteToken();
  try {
    const id = await withTx(async (c) => {
      const u = (await c.query(`insert into portal_users (client_id, name, phone, can_view_finance, invite_hash, invite_expires_at, created_by)
                                values ($1, $2, $3, $4, $5, now() + interval '${INVITE_DAYS} days', $6) returning id`, [clientId, i.name, phone, i.canViewFinance, hash, me.id])).rows[0].id as string;
      await setBuildings(c, u, clientId, i.buildingIds, me.id);
      return u;
    });
    return { id, name: i.name, phone, token };
  } catch (e) {
    if (pgErrorCode(e) !== "23505") throw e;
    const other = (await db.query(`select c.name from portal_users u join clients c on c.id = u.client_id where u.phone = $1`, [phone])).rows[0]?.name;
    throw new HttpError(409, `الجوال مسجَّل في البوابة${other ? ` لدى العميل «${other}»` : ""}. استعمل «رابط دعوة جديد» لحسابه.`);
  }
}
/** رابط جديد (نسي كلمة المرور، أو انتهت دعوته، أو أُلغي وصوله). كلمة المرور الحالية تبقى حتى قبوله، والرابط السابق يبطل */
export async function reinvitePortalUser(id: string, me: SessionUser): Promise<Invited> {
  const { token, hash } = await newInviteToken();
  return withTx(async (c) => {
    const u = await lockUser(c, id);
    checkFinance(me, u.can_view_finance);
    await c.query(`update portal_users set active = true, revoked_at = null, invite_hash = $2, invite_expires_at = now() + interval '${INVITE_DAYS} days', invited_at = now() where id = $1`, [id, hash]);
    return { id, name: u.name, phone: u.phone, token };
  });
}
/** يسري في الطلب التالي للمستخدم. بلا مبانٍ: يبقى الحساب ولا يرى شيئاً */
export async function updatePortalUser(id: string, i: PortalUpdate, me: SessionUser): Promise<{ name: string }> {
  checkFinance(me, i.canViewFinance);
  return withTx(async (c) => {
    const u = await lockUser(c, id);
    await c.query(`update portal_users set name = $2, can_view_finance = $3 where id = $1`, [id, i.name, i.canViewFinance]);
    await setBuildings(c, id, u.client_id, i.buildingIds, me.id);
    return { name: i.name };
  });
}
/** إلغاء فوري: الجلسات والدعوة وكلمة المرور. السجل ومبانيه تبقى لإعادة دعوته */
export async function revokePortalUser(id: string): Promise<{ name: string }> {
  return withTx(async (c) => {
    const u = await lockUser(c, id);
    await c.query(`update portal_users set active = false, revoked_at = now(), password_hash = null, invite_hash = null, invite_expires_at = null where id = $1`, [id]);
    await c.query(`delete from portal_sessions where portal_user_id = $1`, [id]);
    return { name: u.name };
  });
}

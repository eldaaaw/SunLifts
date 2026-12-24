import { pgErrorCode, db, withTx, type Queryable } from "./db";
import { JOB_TITLE_MAX, specialtyOfJob, type Specialty } from "./specialty";
import { HttpError } from "./errors";
import { destroyUserSessions } from "./auth";
import { checkPasswordStrength, hashPassword, USERNAME, USERNAME_HINT, verifyPassword } from "./password";
import { saudiMobile } from "./phone";
import { PERM_KEYS } from "./permissions";
import { clearLoginThrottle } from "./login-throttle";

export type UserRow = { id: string; username: string; displayName: string; roleId: string; roleName: string; isAdmin: boolean; active: boolean; lastLoginAt: string | null; phone: string; specialty: Specialty | null; jobTitle: string; mustChangePassword: boolean };

/**
 * الجوال والمهنة: يُنظَّفان، والتخصص يُشتق من المهنة (لا يُرسَل). الجوال اختياري، ويُدخل به المستخدم أيضاً:
 * جوال سعودي يُحفظ «05XXXXXXXX» مهما كُتب (ترحيل 004)، وفريد داخل المنشأة.
 */
function checkProfile(p: { phone?: string; jobTitle?: string }) {
  let phone: string | undefined;
  if (p.phone !== undefined && p.phone.trim()) {
    phone = saudiMobile(p.phone) ?? undefined;
    if (!phone) throw new HttpError(400, "رقم الجوال: جوال سعودي مثل 05XXXXXXXX");
  } else if (p.phone !== undefined) phone = "";
  const jobTitle = p.jobTitle === undefined ? undefined : p.jobTitle.replace(/\s+/g, " ").trim();
  if (jobTitle !== undefined && jobTitle.length > JOB_TITLE_MAX) throw new HttpError(400, `المسمى الوظيفي طويل جداً (الحد ${JOB_TITLE_MAX} حرفاً)`);
  return { phone, jobTitle, specialty: jobTitle === undefined ? undefined : specialtyOfJob(jobTitle) };
}
export type RoleRow = { id: string; name: string; permissions: string[]; isAdmin: boolean; users: number };
export type AuditRow = { id: number; at: string; username: string | null; action: string; target: string | null; detail: string | null };

/** تكرار في users: الجوال (فهرس users_tenant_phone_key) أو اسم المستخدم */
const duplicateUser = (e: unknown) => (e as { constraint?: string }).constraint === "users_tenant_phone_key"
  ? new HttpError(409, "رقم الجوال مسجّل لمستخدم آخر في المنشأة")
  : new HttpError(409, "اسم المستخدم مستخدم مسبقاً");

export async function listUsers(): Promise<UserRow[]> {
  const { rows } = await db.query(
    `select u.id, u.username, u.display_name, u.role_id, r.name role_name, r.is_admin, u.active, u.last_login_at, u.phone, u.specialty, u.job_title, u.must_change_password
       from users u join roles r on r.id = u.role_id order by u.created_at`);
  return rows.map((r) => ({ id: r.id, username: r.username, displayName: r.display_name, roleId: r.role_id, roleName: r.role_name, isAdmin: r.is_admin, active: r.active,
    lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null, phone: r.phone ?? "", specialty: r.specialty ?? null, jobTitle: r.job_title ?? "",
    mustChangePassword: !!r.must_change_password }));
}

/**
 * من يدير: المدير (دور is_admin) يدير الجميع والأدوار. من يملك users.manage بلا دور المدير يدير الموظفين غير المديرين فقط:
 * لا يمنح دور المدير، ولا يعدّل حساب مدير أو يعيد كلمة مروره أو يوقفه أو يحذفه أو يفك قفله، ولا يدير الأدوار
 * (وإلا لرفع صلاحياته بنفسه). يُفرض هنا لا في الواجهة فقط.
 */
export type Actor = { id: string; isAdmin: boolean };
export const ADMIN_ONLY_ROLES = "إدارة الأدوار والصلاحيات لمدير النظام فقط";
export const ADMIN_ONLY_ADMINS = "حسابات المديرين ودور المدير يديرها مدير النظام فقط";
function requireAdmin(actor: Actor, message: string) {
  if (!actor.isAdmin) throw new HttpError(403, message);
}
export async function listRoles(): Promise<RoleRow[]> {
  const { rows } = await db.query(
    `select r.id, r.name, r.permissions, r.is_admin, count(u.id)::int users from roles r left join users u on u.role_id = r.id group by r.id order by r.is_admin desc, r.created_at`);
  return rows.map((r) => ({ id: r.id, name: r.name, permissions: r.permissions ?? [], isAdmin: r.is_admin, users: r.users }));
}
export async function listAudit(limit = 100): Promise<AuditRow[]> {
  const { rows } = await db.query(`select id, at, username, action, target, detail from audit_log order by id desc limit $1`, [limit]);
  return rows.map((r) => ({ id: Number(r.id), at: new Date(r.at).toISOString(), username: r.username, action: r.action, target: r.target, detail: r.detail }));
}

async function activeAdminsExcluding(q: Queryable, userId: string) {
  return Number((await q.query(`select count(*) n from users u join roles r on r.id = u.role_id where r.is_admin and u.active and u.id <> $1`, [userId])).rows[0].n);
}

/** دور الموظف الجديد إن لم يُحدَّد: الدور غير الإداري الأقل صلاحيات (يغيّره المدير لاحقاً من «تعديل المستخدم») */
async function lowestRole(): Promise<string> {
  const r = (await db.query(`select id from roles where not is_admin order by cardinality(permissions), name limit 1`)).rows[0];
  if (!r) throw new HttpError(409, "لا يوجد دور غير إداري. أنشئ دوراً من صفحة الأدوار أولاً.");
  return r.id;
}

/** حساب جديد بكلمة مرور يضعها من يدير، فيُطلب من صاحبه تغييرها عند أول دخول (must_change_password) */
export async function createUser(i: { username: string; displayName: string; password: string; roleId?: string; phone?: string; jobTitle?: string }, actor: Actor) {
  const username = i.username.trim(), displayName = i.displayName.trim();
  const prof = checkProfile(i);
  if (!USERNAME.test(username)) throw new HttpError(400, USERNAME_HINT);
  if (!displayName) throw new HttpError(400, "الاسم الظاهر مطلوب");
  checkPasswordStrength(i.password);
  if (i.roleId !== undefined) {
    const r = (await db.query(`select is_admin from roles where id = $1`, [i.roleId])).rows[0];
    if (!r) throw new HttpError(400, "الدور غير موجود");
    if (r.is_admin) requireAdmin(actor, ADMIN_ONLY_ADMINS);
  }
  try {
    const r = await db.query(`insert into users (username, display_name, password_hash, role_id, phone, specialty, job_title, must_change_password)
                              values ($1,$2,$3,$4,$5,$6,$7,true) returning id`,
      [username, displayName.slice(0, 100), await hashPassword(i.password), i.roleId ?? (await lowestRole()), prof.phone ?? "", prof.specialty ?? null, prof.jobTitle ?? ""]);
    return r.rows[0].id as string;
  } catch (e) {
    if (pgErrorCode(e) === "23505") throw duplicateUser(e);
    if (pgErrorCode(e) === "23503") throw new HttpError(400, "الدور غير موجود");
    throw e;
  }
}

export async function updateUser(id: string, actor: Actor, p: { displayName?: string; roleId?: string; active?: boolean; password?: string; phone?: string; jobTitle?: string }) {
  const prof = checkProfile(p);
  const self = id === actor.id;
  await withTx(async (c) => {
    const u = (await c.query(`select u.id, u.active, r.is_admin from users u join roles r on r.id = u.role_id where u.id = $1 for update of u`, [id])).rows[0];
    if (!u) throw new HttpError(404, "المستخدم غير موجود");
    let willBeAdmin = u.is_admin;
    if (p.roleId !== undefined) {
      const r = (await c.query(`select is_admin from roles where id = $1`, [p.roleId])).rows[0];
      if (!r) throw new HttpError(400, "الدور غير موجود");
      willBeAdmin = r.is_admin;
    }
    if (u.is_admin || willBeAdmin) requireAdmin(actor, ADMIN_ONLY_ADMINS);
    const willBeActive = p.active ?? u.active;
    if (u.is_admin && u.active && (!willBeAdmin || !willBeActive) && (await activeAdminsExcluding(c, id)) === 0)
      throw new HttpError(409, "لا يمكن إزالة آخر مدير فعّال");
    if (self && p.active === false) throw new HttpError(409, "لا يمكنك إيقاف حسابك");
    if (p.displayName !== undefined) {
      if (!p.displayName.trim()) throw new HttpError(400, "الاسم الظاهر مطلوب");
      await c.query(`update users set display_name = $2 where id = $1`, [id, p.displayName.trim().slice(0, 100)]);
    }
    if (p.roleId !== undefined) await c.query(`update users set role_id = $2 where id = $1`, [id, p.roleId]);
    if (p.active !== undefined) await c.query(`update users set active = $2 where id = $1`, [id, p.active]);
    if (prof.phone !== undefined) await c.query(`update users set phone = $2 where id = $1`, [id, prof.phone]);
    if (prof.jobTitle !== undefined) await c.query(`update users set job_title = $2, specialty = $3 where id = $1`, [id, prof.jobTitle, prof.specialty]);
    if (p.password) {
      // كلمة مرور يضعها غير صاحبها مؤقتة: يغيّرها صاحبها عند دخوله التالي
      checkPasswordStrength(p.password);
      await c.query(`update users set password_hash = $2, must_change_password = $3 where id = $1`, [id, await hashPassword(p.password), !self]);
    }
  }).catch((e) => { throw pgErrorCode(e) === "23505" ? duplicateUser(e) : e; });
  if (p.active === false || p.password || p.roleId !== undefined) await destroyUserSessions(id);   // يُجبَر على الدخول من جديد بصلاحياته الجديدة
}

export async function deleteUser(id: string, actor: Actor) {
  if (id === actor.id) throw new HttpError(409, "لا يمكنك حذف حسابك");
  await withTx(async (c) => {
    const u = (await c.query(`select u.active, r.is_admin from users u join roles r on r.id = u.role_id where u.id = $1 for update of u`, [id])).rows[0];
    if (!u) throw new HttpError(404, "المستخدم غير موجود");
    if (u.is_admin) requireAdmin(actor, ADMIN_ONLY_ADMINS);
    if (u.is_admin && u.active && (await activeAdminsExcluding(c, id)) === 0) throw new HttpError(409, "لا يمكن حذف آخر مدير فعّال");
    await c.query(`delete from users where id = $1`, [id]);
  });
}

function cleanPerms(perms: string[]) {
  const bad = perms.filter((p) => !PERM_KEYS.includes(p));
  if (bad.length) throw new HttpError(400, "صلاحية غير معروفة");
  return [...new Set(perms)];
}
/** يفك قفل الدخول عن مستخدم (دلو حسابه وأجهزته وتأكيد كلمة مروره، lib/login-throttle.ts). يعيد عدد الأقفال المحذوفة */
export async function unlockUser(id: string, actor: Actor): Promise<{ username: string; cleared: number }> {
  const u = (await db.query(`select u.username, r.is_admin from users u join roles r on r.id = u.role_id where u.id = $1`, [id])).rows[0];
  if (!u) throw new HttpError(404, "المستخدم غير موجود");
  if (u.is_admin) requireAdmin(actor, ADMIN_ONLY_ADMINS);
  return { username: u.username, cleared: await clearLoginThrottle(u.username) };
}

/** صاحب الحساب يغيّر كلمة مروره: تُمحى «كلمة المرور المؤقتة»، وتُنهى جلساته الأخرى (تبقى جلسته الحالية keepSession) */
export async function changeOwnPassword(userId: string, current: string, next: string, keepSessionHash?: string) {
  const row = (await db.query(`select password_hash from users where id = $1`, [userId])).rows[0];
  if (!row || !(await verifyPassword(current, row.password_hash))) throw new HttpError(400, "كلمة المرور الحالية غير صحيحة");
  if (current === next) throw new HttpError(400, "اختر كلمة مرور مختلفة عن الحالية");
  checkPasswordStrength(next);
  await db.query(`update users set password_hash = $2, must_change_password = false where id = $1`, [userId, await hashPassword(next)]);
  await destroyUserSessions(userId, keepSessionHash);
}

export async function createRole(name: string, perms: string[], actor: Actor) {
  requireAdmin(actor, ADMIN_ONLY_ROLES);
  if (!name.trim()) throw new HttpError(400, "اسم الدور مطلوب");
  try {
    return (await db.query(`insert into roles (name, permissions) values ($1,$2) returning id`, [name.trim().slice(0, 50), cleanPerms(perms)])).rows[0].id as string;
  } catch (e) { if (pgErrorCode(e) === "23505") throw new HttpError(409, "يوجد دور بهذا الاسم"); throw e; }
}
export async function updateRole(id: string, name: string, perms: string[], actor: Actor) {
  requireAdmin(actor, ADMIN_ONLY_ROLES);
  const r = (await db.query(`select is_admin from roles where id = $1`, [id])).rows[0];
  if (!r) throw new HttpError(404, "الدور غير موجود");
  if (r.is_admin) throw new HttpError(409, "دور المدير يملك كل الصلاحيات ولا يُعدَّل");
  if (!name.trim()) throw new HttpError(400, "اسم الدور مطلوب");
  try { await db.query(`update roles set name = $2, permissions = $3 where id = $1`, [id, name.trim().slice(0, 50), cleanPerms(perms)]); }
  catch (e) { if (pgErrorCode(e) === "23505") throw new HttpError(409, "يوجد دور بهذا الاسم"); throw e; }
  // الجلسات تقرأ الصلاحيات من القاعدة في كل طلب، فيسري التعديل فوراً بلا إعادة دخول
}
export async function deleteRole(id: string, actor: Actor) {
  requireAdmin(actor, ADMIN_ONLY_ROLES);
  const r = (await db.query(`select is_admin, (select count(*) from users where role_id = $1) n from roles where id = $1`, [id])).rows[0];
  if (!r) throw new HttpError(404, "الدور غير موجود");
  if (r.is_admin) throw new HttpError(409, "لا يُحذف دور المدير");
  if (Number(r.n) > 0) throw new HttpError(409, `يستخدم هذا الدور ${r.n} مستخدم. انقلهم إلى دور آخر أولاً.`);
  await db.query(`delete from roles where id = $1`, [id]);
}

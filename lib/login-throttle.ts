import { db, requireTenantId, unbound, unboundTx } from "./db";

/**
 * حماية الدخول من التخمين (جدول auth_throttle، ترحيل 057). في Postgres لا في الذاكرة: تبقى بعد إعادة التشغيل،
 * ومشتركة بين كل نسخ التطبيق، والتحديث ذرّي بقفل الصف (محاولتان متزامنتان تُحسبان اثنتين).
 *
 * أربعة «دلاء» بمفاتيح مستقلة:
 *  - acct:<المنشأة>:<الحساب> محاولات الدخول بلا كوكي جهاز معروف، مهما تغيّر العنوان (لا يتجاوزه تزوير العنوان).
 *                        لكل منشأة دلاؤها: «alice» في منشأة لا تُقفل «alice» في غيرها. الحساب = اسم المستخدم الموجود
 *                        (فالدخول باسمه أو بجواله دلو واحد)، وإلا ما كُتب (الجوال بصيغته الموحدة أو الاسم بحروف صغيرة).
 *  - dev:<الجهاز>:<المستخدم> محاولات من جهاز معروف لهذا المستخدم (lib/device-cookie.ts): لا يوقفها قفل الحساب.
 *  - ip:<العنوان>        رشّ كلمات مرور على حسابات كثيرة من عنوان واحد (العنوان الموثوق فقط، lib/client-ip.ts).
 *                        عام لا لكل منشأة: الرشّ عبر منشآت كثيرة من عنوان واحد يُحسب معاً.
 *  - confirm:<المستخدم>  تأكيد الإجراءات الخطرة بكلمة المرور (بعد الدخول).
 * القيم المحددة هنا هي ما اعتُمد: 5 محاولات خاطئة مجاناً ثم انتظار 1 ← 2 ← 4 ← 8 ← 15 دقيقة (حد أعلى)،
 * ويعود العدّاد للصفر بعد 24 ساعة بلا خطأ؛ والعنوان 30 محاولة خاطئة في 15 دقيقة ثم 15 دقيقة.
 */
export type Policy =
  | { kind: "backoff"; free: number; baseMs: number; capMs: number; decayMs: number }
  | { kind: "window"; limit: number; windowMs: number; blockMs: number };

const MIN = 60_000;
export const ACCOUNT_POLICY: Policy = { kind: "backoff", free: 5, baseMs: MIN, capMs: 15 * MIN, decayMs: 24 * 60 * MIN };
export const IP_POLICY: Policy = { kind: "window", limit: 30, windowMs: 15 * MIN, blockMs: 15 * MIN };
/** أطول مدة يبقى فيها صف مؤثراً (للتنظيف) */
const MAX_MEMORY_MS = 24 * 60 * MIN;

export const normalizeUsername = (u: string) => u.trim().toLowerCase();
export const throttleKey = {
  account: (tenantId: string, subject: string) => `acct:${tenantId}:${normalizeUsername(subject)}`,
  device: (deviceId: string, userId: string) => `dev:${deviceId}:${userId}`,
  ip: (ip: string) => `ip:${ip}`,
  confirm: (userId: string) => `confirm:${userId}`,
};
export type Bucket = { key: string; policy: Policy };

export type ThrottleState = { failures: number; windowStartedAt: Date; lastFailureAt: Date; blockedUntil: Date | null };

/** الحالة بعد محاولة خاطئة (دالة صرفة: كل الحساب هنا، والقاعدة تحفظ الناتج فقط) */
export function nextState(prev: ThrottleState | null, now: Date, policy: Policy): ThrottleState {
  const t = now.getTime();
  if (policy.kind === "backoff") {
    const fresh = !prev || t - prev.lastFailureAt.getTime() >= policy.decayMs;
    const failures = (fresh ? 0 : prev!.failures) + 1;
    const wait = failures >= policy.free ? Math.min(policy.baseMs * 2 ** (failures - policy.free), policy.capMs) : 0;
    return { failures, windowStartedAt: fresh ? now : prev!.windowStartedAt, lastFailureAt: now, blockedUntil: wait ? new Date(t + wait) : null };
  }
  const fresh = !prev || t - prev.windowStartedAt.getTime() >= policy.windowMs;
  const failures = (fresh ? 0 : prev!.failures) + 1;
  return { failures, windowStartedAt: fresh ? now : prev!.windowStartedAt, lastFailureAt: now,
    blockedUntil: failures >= policy.limit ? new Date(t + policy.blockMs) : null };
}

/** أبعد قفل سارٍ بين المفاتيح، أو null. المحاولة المقفلة تُرفض قبل فحص كلمة المرور ولا تُحسب */
export async function checkThrottle(keys: string[], now = new Date()): Promise<{ key: string; retryAfterSec: number } | null> {
  if (!keys.length) return null;
  const r = (await unbound.query<{ key: string; blocked_until: Date }>(
    `select key, blocked_until from auth_throttle where key = any($1) and blocked_until > $2 order by blocked_until desc limit 1`, [keys, now])).rows[0];
  return r ? { key: r.key, retryAfterSec: Math.max(1, Math.ceil((r.blocked_until.getTime() - now.getTime()) / 1000)) } : null;
}

export type FailureResult = { key: string; failures: number; blockedUntil: Date | null; newlyBlocked: boolean };

/** يسجّل محاولة خاطئة في كل الدلاء معاً (معاملة واحدة، بترتيب ثابت للمفاتيح فلا تتعارض الأقفال) */
export async function recordFailure(buckets: Bucket[], now = new Date()): Promise<FailureResult[]> {
  if (!buckets.length) return [];
  return unboundTx(async (client) => {
    const out: FailureResult[] = [];
    for (const b of [...buckets].sort((x, y) => x.key.localeCompare(y.key))) {
      await client.query(
        `insert into auth_throttle (key, failures, window_started_at, last_failure_at) values ($1, 0, $2, $2) on conflict (key) do nothing`, [b.key, now]);
      const row = (await client.query(
        `select failures, window_started_at, last_failure_at, blocked_until from auth_throttle where key = $1 for update`, [b.key])).rows[0];
      const prev: ThrottleState | null = row.failures > 0
        ? { failures: row.failures, windowStartedAt: row.window_started_at, lastFailureAt: row.last_failure_at, blockedUntil: row.blocked_until }
        : null;
      const next = nextState(prev, now, b.policy);
      await client.query(
        `update auth_throttle set failures = $2, window_started_at = $3, last_failure_at = $4, blocked_until = $5 where key = $1`,
        [b.key, next.failures, next.windowStartedAt, next.lastFailureAt, next.blockedUntil]);
      out.push({ key: b.key, failures: next.failures, blockedUntil: next.blockedUntil,
        newlyBlocked: !!next.blockedUntil && !(prev?.blockedUntil && prev.blockedUntil.getTime() > now.getTime()) });
    }
    return out;
  });
}

/** دخول ناجح: يُمسح الدلو الذي استُعمل فقط (لا دلو العنوان، ولا دلو الحساب عند الدخول من جهاز معروف) */
export async function recordSuccess(keys: string[]) {
  if (keys.length) await unbound.query(`delete from auth_throttle where key = any($1)`, [keys]);
}

/** يحذف الصفوف التي لم تعد تؤثر (لا قفل سارٍ، وآخر خطأ أقدم من أطول مدة تذكّر) */
export async function pruneThrottle(now = new Date()) {
  await unbound.query(`delete from auth_throttle where last_failure_at < $1 and (blocked_until is null or blocked_until <= $2)`,
    [new Date(now.getTime() - MAX_MEMORY_MS), now]);
}

/**
 * يفك قفل مستخدم (لزر في صفحة الإدارة لاحقاً): دلو اسمه، ودلاء أجهزته، وتأكيد كلمة مروره. يعيد عدد الصفوف المحذوفة.
 * دلاء العناوين لا تُمسّ (تخص كل من يشارك العنوان).
 */
export async function clearLoginThrottle(username: string): Promise<number> {
  const tenantId = await requireTenantId();
  const u = (await db.query<{ id: string }>(`select id from users where lower(username) = $1`, [normalizeUsername(username)])).rows[0];
  const r = await unbound.query(
    `delete from auth_throttle where key = $1 or ($2::text is not null and (key = 'confirm:' || $2 or key like 'dev:%:' || $2))`,
    [throttleKey.account(tenantId, username), u?.id ?? null]);
  return r.rowCount ?? 0;
}

/** «دقيقة / دقيقتين / 3 دقائق / 11 دقيقة» لرسالة الانتظار */
export function waitText(retryAfterSec: number) {
  const n = Math.max(1, Math.ceil(retryAfterSec / 60));
  if (n === 1) return "دقيقة";
  if (n === 2) return "دقيقتين";
  return n <= 10 ? `${n} دقائق` : `${n} دقيقة`;
}
export const throttledMessage = (retryAfterSec: number) => `محاولات كثيرة خاطئة. أعد المحاولة بعد ${waitText(retryAfterSec)}.`;

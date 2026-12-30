import { randomUUID } from "node:crypto";
import { db, type Queryable } from "./db";
import { sha256, storage, storageKey } from "./storage";

/**
 * تنظيف الملفات بلا مسح للمخزن كله (لا ListObjectsV2)، بجدول storage_gc (ترحيل 064):
 *  1. قبل الرفع: حجز «احذف بعد ساعة» للمفتاح الجديد (storeNew)، ثم الرفع.
 *  2. معاملة الصف الذي يشير إلى الملف تحذف الحجز نفسه (claimStored). إن فشلت المعاملة أو انقطع الطلب بقي الحجز،
 *     فيحذف الكنّاس الملفَ بعد ساعة، على Postgres وS3 معاً.
 *  3. حذف صف أو تغيير storage_key يضيف المفتاح القديم إلى الطابور فوراً بمشغّل (trigger) على الجداول الخمسة،
 *     ومنه الحذف المتسلسل (حذف معاينة يحذف صورها). بعد الالتزام يُكنس فوراً (afterCommitSweep)، والكنّاس الدوري يكمل ما فات.
 *  الكنّاس لا يحذف ملفاً ما زال صف يشير إليه أبداً (تحقق قبل كل حذف).
 */
export const RESERVE_MINUTES = 60;
type Q = Queryable;

/** يرفع ملفاً جديداً بمفتاح فريد تحت prefix بعد حجز تنظيفه. على المستدعي claimStored داخل معاملة الصف */
export async function storeNew(prefix: string, mime: string, data: Buffer): Promise<{ key: string; sha256: string; size: number }> {
  const key = storageKey(prefix, randomUUID());
  await db.query(`insert into storage_gc (key, delete_after, reason) values ($1, now() + make_interval(mins => $2), 'pending')`, [key, RESERVE_MINUTES]);
  await storage.put(key, mime, data);       // إن فشل الرفع يبقى الحجز ويُكنس (حذف مفتاح غير موجود لا يضر)
  return { key, sha256: sha256(data), size: data.length };
}
/** داخل معاملة الصف: الملف صار مرجعاً، فلا يُكنس */
export async function claimStored(c: Q, ...keys: string[]): Promise<void> {
  if (keys.length) await c.query(`delete from storage_gc where key = any($1::text[]) and reason = 'pending'`, [keys]);
}
/** بعد فشل المعاملة: حذف فوري لما رُفع (بأفضل جهد؛ وإلا يكنسه الحجز بعد ساعة) */
export async function discardStored(...keys: string[]): Promise<void> {
  for (const key of keys) {
    try {
      if (await isReferenced(key)) continue;
      await storage.delete(key);
      await db.query(`delete from storage_gc where key = $1`, [key]);
    } catch (e) { console.error("[storage] discard failed", key, (e as Error).message); }
  }
}

/** هل يشير صف إلى المفتاح؟ (كل جداول الملفات) */
export async function isReferenced(key: string, q: Q = db): Promise<boolean> {
  return (await q.query(
    `select exists (select 1 from inspection_photos where storage_key = $1)
         or exists (select 1 from client_blacklist_files where storage_key = $1)
         or exists (select 1 from civil_defense_proofs where storage_key = $1)
         or exists (select 1 from pm_visit_attachments where storage_key = $1)
         or exists (select 1 from brand_assets where storage_key = $1) as ref`, [key])).rows[0].ref;
}

export type SweepResult = { deleted: number; kept: number; failed: number };
/**
 * يكنس ما حان موعده (حتى limit مفتاحاً). يحجز الدفعة بتأجيلها 10 دقائق (skip locked) فلا يعالج كنّاسان المفتاح نفسه،
 * ويحذف الملف ثم صفه في الطابور؛ المُشار إليه يُزال من الطابور فقط، والفاشل يُعاد بعد 10 دقائق مع آخر خطأ.
 */
export async function sweepDue(limit = 100): Promise<SweepResult> {
  const due = (await db.query(
    `update storage_gc set delete_after = now() + interval '10 minutes', attempts = attempts + 1
      where key in (select key from storage_gc where delete_after <= now() order by delete_after limit $1 for update skip locked)
      returning key`, [limit])).rows.map((r) => r.key as string);
  const out: SweepResult = { deleted: 0, kept: 0, failed: 0 };
  for (const key of due) {
    try {
      if (await isReferenced(key)) { out.kept++; }
      else { await storage.delete(key); out.deleted++; }
      await db.query(`delete from storage_gc where key = $1`, [key]);
    } catch (e) {
      out.failed++;
      await db.query(`update storage_gc set last_error = $2 where key = $1`, [key, String((e as Error).message).slice(0, 300)]).catch(() => null);
    }
  }
  return out;
}
/** بعد التزام حذف أو استبدال: كنس فوري بأفضل جهد (الكنّاس الدوري يكمل إن فشل) */
export async function afterCommitSweep(): Promise<void> {
  try { await sweepDue(50); } catch (e) { console.error("[storage] sweep failed", (e as Error).message); }
}

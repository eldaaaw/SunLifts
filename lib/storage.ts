import { createHash } from "node:crypto";
import { db, unbound } from "./db";
import { HttpError } from "./errors";
import { s3ConfigFromEnv, s3Driver } from "./storage-s3";

/**
 * تخزين الملفات خلف واجهة واحدة. المفاتيح منطقية هرمية بأحرف صغيرة، فريدة لكل رفع ولا تُستبدل أبداً:
 *   inspection-photos/<uuid>، blacklist/<uuid>، civil-defense/<uuid>، pm-photos/<uuid>، pm-signatures/<uuid>، brand/<الخانة>/<uuid>.
 * المشغّل: STORAGE_DRIVER=postgres (الافتراضي، جدول stored_files داخل القاعدة فيدخل في pg_dump؛ للتطوير والاختبارات)
 *          أو STORAGE_DRIVER=s3 (Cloudflare R2 / S3 / MinIO، lib/storage-s3.ts).
 * لا يقرأ أي كود الملفات إلا عبر هذه الدوال، ولا يُكتب ملف إلا عبر lib/storage-gc.ts (حجز التنظيف قبل الرفع).
 */
export type StoredFile = { key: string; mime: string; size: number; sha256: string; createdAt: string };
export type StoredBlob = StoredFile & { data: Buffer };

export interface StorageDriver {
  put(key: string, mime: string, data: Buffer): Promise<StoredFile>;
  get(key: string): Promise<StoredBlob | null>;
  head(key: string): Promise<StoredFile | null>;
  /** حذف بلا أثر إن لم يوجد (idempotent) */
  delete(key: string): Promise<void>;
  /** فحص اتصال حي (اختياري): يرمي إن تعذّر الوصول */
  probe(): Promise<void>;
}

const SEGMENT = /^[a-z0-9][a-z0-9._-]*$/;
/** مفتاح صالح: مقاطع بأحرف صغيرة وأرقام و . _ - مفصولة بـ /، بلا «..» ولا مقطع فارغ، حتى 255 حرفاً (مطابق لقيد الجدول) */
export function isValidKey(key: string): boolean {
  return typeof key === "string" && key.length >= 1 && key.length <= 255 && !key.includes("..") && key.split("/").every((s) => SEGMENT.test(s));
}
/** يبني مفتاحاً من مقاطع ويرفض ما لا يصلح (لا مسارات من مدخلات المستخدم بلا تحقق) */
export function storageKey(...parts: string[]): string {
  const key = parts.join("/");
  if (!isValidKey(key)) throw new HttpError(400, "مفتاح ملف غير صالح");
  return key;
}
const MIME = /^[a-z]+\/[a-z0-9.+-]+$/;
export const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

const row = (r: { key: string; mime: string; size: number; sha256: string; created_at: Date }): StoredFile =>
  ({ key: r.key, mime: r.mime, size: Number(r.size), sha256: r.sha256, createdAt: new Date(r.created_at).toISOString() });

export const postgresDriver: StorageDriver = {
  async put(key, mime, data) {
    const r = await db.query(
      `insert into stored_files (key, mime, size, sha256, data) values ($1, $2, $3, $4, $5)
       on conflict (key) do update set mime = excluded.mime, size = excluded.size, sha256 = excluded.sha256, data = excluded.data, created_at = now()
       returning key, mime, size, sha256, created_at`, [key, mime, data.length, sha256(data), data]);
    return row(r.rows[0]);
  },
  async get(key) {
    const r = (await db.query(`select key, mime, size, sha256, created_at, data from stored_files where key = $1`, [key])).rows[0];
    return r ? { ...row(r), data: r.data } : null;
  },
  async head(key) {
    const r = (await db.query(`select key, mime, size, sha256, created_at from stored_files where key = $1`, [key])).rows[0];
    return r ? row(r) : null;
  },
  async delete(key) { await db.query(`delete from stored_files where key = $1`, [key]); },
  async probe() { await unbound.query(`select 1`); },
};

export type DriverName = "postgres" | "s3";
const nameOf = (env: NodeJS.ProcessEnv) => (env.STORAGE_DRIVER ?? "postgres").trim().toLowerCase() || "postgres";
/** مشكلات إعداد التخزين (STORAGE_DRIVER وS3_*): يفشل بها /api/health بـ 503 مثل الأسرار الناقصة. لا تتصل بالشبكة */
export function storageConfigProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const name = nameOf(env);
  if (name === "postgres") return [];
  if (name !== "s3") return [`STORAGE_DRIVER=${name} is not supported (use postgres or s3)`];
  return s3ConfigFromEnv(env).problems;
}
/** المشغّل المختار من STORAGE_DRIVER. قيمة غير معروفة خطأ صريح، لا رجوع صامت إلى postgres */
export function activeDriverName(env: NodeJS.ProcessEnv = process.env): DriverName {
  const name = nameOf(env);
  if (name !== "postgres" && name !== "s3") throw new Error(`STORAGE_DRIVER=${name} غير مدعوم (المتاح: postgres أو s3)`);
  return name;
}
/** يبني المشغّل المسمّى من بيئة معيّنة (scripts/storage-copy.ts ينسخ بين مشغّلين) */
export function createDriver(name: DriverName, env: NodeJS.ProcessEnv = process.env): StorageDriver {
  if (name === "postgres") return postgresDriver;
  const { config, problems } = s3ConfigFromEnv(env);
  if (!config) throw new Error(`إعداد S3 غير صالح: ${problems.join("؛ ")}`);
  return s3Driver(config);
}
const driver = () => createDriver(activeDriverName());
const checkKey = (key: string) => { if (!isValidKey(key)) throw new HttpError(400, "مفتاح ملف غير صالح"); };

// async: خطأ المشغّل يصل وعداً مرفوضاً لا استثناءً متزامناً
export const storage = {
  put: async (key: string, mime: string, data: Buffer) => {
    checkKey(key);
    if (!MIME.test(mime)) throw new HttpError(400, "نوع ملف غير صالح");
    return driver().put(key, mime, data);
  },
  get: async (key: string) => (isValidKey(key) ? driver().get(key) : null),
  head: async (key: string) => (isValidKey(key) ? driver().head(key) : null),
  delete: async (key: string) => { if (isValidKey(key)) await driver().delete(key); },
  probe: async () => driver().probe(),
};

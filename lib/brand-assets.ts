import { pool, withTx } from "./db";
import { HttpError } from "./errors";
import { imageInfo, type ImageInfo } from "./image-check";
import { storage } from "./storage";
import { afterCommitSweep, claimStored, discardStored, storeNew } from "./storage-gc";
import { BRAND_SLOTS, SLOT, slotSource, type BrandSlot, type SlotStatus } from "./brand-slots";

/**
 * ملفات هوية المنشأة (الشعاران والورق الرسمي والتوقيعان والختم والأيقونة) في lib/storage.ts، صف لكل خانة في brand_assets
 * بمفتاح brand/<الخانة>/<uuid> لا يُستبدل (ترحيل 064): الاستبدال مفتاح جديد، والقديم يدخل طابور التنظيف بالمشغّل،
 * فرفع الصورة نفسها في خانتين ثم حذف إحداهما لا يمس ملف الأخرى. عمود الخانة في company_settings يحمل رابطها
 * /api/brand/<الخانة>?v=<بصمة> (يتغير مع الملف فيتجدد التخزين المؤقت)، فبقية الكود (loadSettings وcompanyBrand) لا تتغير.
 */
export const brandUrl = (slot: BrandSlot, sha: string) => `/api/brand/${slot}?v=${sha.slice(0, 12)}`;
const MB = (n: number) => `${Math.round((n / 1024 / 1024) * 10) / 10} م.ب`;

/** يتحقق من الصورة لخانتها: النوع من التوقيع الفعلي، والحجم، والأبعاد من الترويسة (بلا فكّ الصورة)، والشكل */
export function checkBrandImage(slot: BrandSlot, data: Buffer): ImageInfo {
  const s = SLOT[slot];
  if (!data.length) throw new HttpError(400, "الملف فارغ");
  if (data.length > s.maxBytes) throw new HttpError(400, `حجم الملف أكبر من ${MB(s.maxBytes)}`);
  const info = imageInfo(data);
  const kinds = s.mimes.map((m) => ({ "image/jpeg": "JPG", "image/png": "PNG", "image/webp": "WebP" })[m]).join(" أو ");
  if (!info) throw new HttpError(400, `الملف ليس صورة ${kinds} صالحة (SVG غير مقبول)`);
  if (!s.mimes.includes(info.mime)) throw new HttpError(400, `${s.label}: الصيغة المقبولة ${kinds}`);
  const { width: w, height: h } = info;
  if (w > s.maxSide || h > s.maxSide || w * h > s.maxPixels) throw new HttpError(400, `أبعاد الصورة كبيرة جداً (${w}×${h}؛ الحد ${s.maxSide} نقطة للضلع)`);
  if (w < s.minSide || h < s.minSide) throw new HttpError(400, `أبعاد الصورة صغيرة جداً (${w}×${h})`);
  if (s.shape === "portrait" && h <= w) throw new HttpError(400, "الورق الرسمي صفحة عمودية (الارتفاع أكبر من العرض)");
  if (s.shape === "square" && Math.abs(w - h) > Math.max(w, h) * 0.1) throw new HttpError(400, `الأيقونة مربعة (${w}×${h})`);
  return info;
}

/** يرفع ملف الخانة (يستبدل السابق) ويحدّث رابطها */
export async function uploadBrandAsset(slot: BrandSlot, data: Buffer): Promise<SlotStatus> {
  const info = checkBrandImage(slot, data);
  const f = await storeNew(`brand/${slot}`, info.mime, data);
  const url = brandUrl(slot, f.sha256);
  try {
    await withTx(async (c) => {
      await c.query(
        `insert into brand_assets (slot, storage_key, sha256, mime, size) values ($1, $2, $3, $4, $5)
         on conflict (tenant_id, slot) do update set storage_key = excluded.storage_key, sha256 = excluded.sha256, mime = excluded.mime, size = excluded.size, created_at = now()`,
        [slot, f.key, f.sha256, info.mime, f.size]);
      await c.query(`update company_settings set ${SLOT[slot].column} = $1 where id = 1`, [url]);
      await claimStored(c, f.key);
    });
  } catch (e) { await discardStored(f.key); throw e; }
  await afterCommitSweep();   // الملف السابق للخانة (إن وُجد) دخل طابور التنظيف
  return { slot, url, source: "uploaded", size: f.size };
}

/** يحذف ملف الخانة ورابطها: تعود الخانة غير مضبوطة */
export async function removeBrandAsset(slot: BrandSlot): Promise<void> {
  await withTx(async (c) => {
    await c.query(`delete from brand_assets where slot = $1`, [slot]);
    await c.query(`update company_settings set ${SLOT[slot].column} = null where id = 1`);
  });
  await afterCommitSweep();
}

/** حالة الخانات السبع لواجهة الإدارة */
export async function brandStatus(): Promise<SlotStatus[]> {
  const r = (await pool.query(`select ${BRAND_SLOTS.map((s) => SLOT[s].column).join(", ")} from company_settings where id = 1`)).rows[0] ?? {};
  const sizes = new Map((await pool.query(`select slot, size from brand_assets`)).rows.map((x) => [x.slot as string, Number(x.size)]));
  return BRAND_SLOTS.map((slot) => {
    const url: string | null = r[SLOT[slot].column] ?? null;
    const source = slotSource(url);
    return { slot, url, source, size: source === "uploaded" ? sizes.get(slot) ?? null : null };
  });
}

/** رابط الخانة الحالي (لمعرفة هل الاستبدال استبدالٌ فعلاً) */
export async function brandSlotUrl(slot: BrandSlot): Promise<string | null> {
  return (await pool.query(`select ${SLOT[slot].column} as url from company_settings where id = 1`)).rows[0]?.url ?? null;
}

/** ملف الخانة الحالي (بصمته من صفه، للـ ETag و?v=) */
export async function readBrandAsset(slot: BrandSlot) {
  const r = (await pool.query(`select storage_key, sha256, mime from brand_assets where slot = $1`, [slot])).rows[0];
  if (!r) return null;
  const f = await storage.get(r.storage_key);
  return f ? { ...f, sha256: r.sha256 as string, mime: r.mime as string } : null;
}

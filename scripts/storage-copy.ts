// نسخ الملفات بين مشغّلي التخزين (مثلاً عند نقل تثبيت من postgres إلى R2):
//   npx tsx scripts/storage-copy.ts --from postgres --to s3 [--dry-run]
// يأخذ المفاتيح من الصفوف التي تشير إليها (لا يحتاج سرد المخزن)، ويتخطى ما هو موجود بالحجم والبصمة نفسيهما، ويتحقق بعد كل نسخ.
// إعداد S3 من البيئة (S3_*). بعد النسخ: STORAGE_DRIVER=s3 في .env ثم ./update.sh --no-pull. آمن لو أُعيد.
import { db, endPool, unbound, withTenant } from "../lib/db";
import { createDriver, type DriverName } from "../lib/storage";

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const isName = (v: string | undefined): v is DriverName => v === "postgres" || v === "s3";

/** ينسخ ملفات كل المستأجرين، كلاً في سياقه (المفاتيح الفعلية في S3 تحمل المستأجر) */
export async function copyAll(from: DriverName, to: DriverName, dryRun = false) {
  const tenants = (await unbound.query(`select id from active_tenant_ids() as id`)).rows.map((r) => r.id as string);
  const out = { total: 0, copied: 0, skipped: 0, missing: [] as string[], failed: [] as string[] };
  for (const t of tenants) {
    const r = await withTenant(t, () => copyTenant(from, to, dryRun));
    out.total += r.total; out.copied += r.copied; out.skipped += r.skipped; out.missing.push(...r.missing); out.failed.push(...r.failed);
  }
  return out;
}
async function copyTenant(from: DriverName, to: DriverName, dryRun: boolean) {
  if (from === to) throw new Error("--from و--to متطابقان");
  const src = createDriver(from), dst = createDriver(to);
  const keys = (await db.query(
    `select storage_key k from inspection_photos union select storage_key from client_blacklist_files
     union select storage_key from civil_defense_proofs union select storage_key from pm_visit_attachments union select storage_key from brand_assets order by 1`)).rows.map((r) => r.k as string);
  const out = { total: keys.length, copied: 0, skipped: 0, missing: [] as string[], failed: [] as string[] };
  for (const key of keys) {
    try {
      const have = await dst.head(key);
      const f = await src.get(key);
      if (!f) { out.missing.push(key); continue; }
      if (have && have.size === f.size && (!have.sha256 || have.sha256 === f.sha256)) { out.skipped++; continue; }
      if (dryRun) { out.copied++; continue; }
      await dst.put(key, f.mime, f.data);
      const check = await dst.head(key);
      if (!check || check.size !== f.size) throw new Error("التحقق بعد النسخ فشل");
      out.copied++;
    } catch (e) { out.failed.push(`${key}: ${(e as Error).message}`); }
  }
  return out;
}

if (process.argv[1]?.endsWith("storage-copy.ts")) {
  const from = arg("from"), to = arg("to");
  if (!isName(from) || !isName(to)) { console.error("الاستعمال: npx tsx scripts/storage-copy.ts --from postgres|s3 --to postgres|s3 [--dry-run]"); process.exit(2); }
  copyAll(from, to, process.argv.includes("--dry-run"))
    .then((r) => {
      console.log(`storage-copy ${from} → ${to}: ${r.total} ملف، نُسخ ${r.copied}، موجود مسبقاً ${r.skipped}، مفقود في المصدر ${r.missing.length}، فشل ${r.failed.length}`);
      for (const m of r.missing) console.log(`  مفقود: ${m}`);
      for (const f of r.failed) console.log(`  فشل: ${f}`);
      return endPool().then(() => process.exit(r.missing.length || r.failed.length ? 1 : 0));
    })
    .catch((e) => { console.error("storage-copy:", (e as Error).message); process.exit(1); });
}

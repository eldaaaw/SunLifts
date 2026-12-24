// الكنّاس الدوري لملفات التخزين: يستدعي POST /api/internal/storage-gc بالمفتاح الداخلي (يُحسب هنا من RENDER_SECRET نفسه).
// يُشغَّل داخل حاوية التطبيق كل ساعة (deploy/local/storage-gc.sh عبر setup-cron.sh):  npx tsx scripts/storage-gc.ts
import { internalKey } from "../lib/session-cookie";

async function main() {
  const base = process.env.INTERNAL_BASE_URL || `http://localhost:${process.env.PORT ?? 3000}`;
  const res = await fetch(`${base}/api/internal/storage-gc`, { method: "POST", headers: { "x-internal-key": await internalKey() }, signal: AbortSignal.timeout(120_000) });
  const body = await res.text();
  if (!res.ok) { console.error(`storage-gc: ${res.status} ${body}`); process.exit(1); }
  const r = JSON.parse(body) as { deleted: number; kept: number; failed: number };
  console.log(`storage-gc: حُذف ${r.deleted}، بقي مُشاراً إليه ${r.kept}، فشل ${r.failed}`);
  if (r.failed) process.exit(1);
}
main().catch((e) => { console.error("storage-gc:", (e as Error).message); process.exit(1); });

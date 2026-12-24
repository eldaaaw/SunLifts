import { NextResponse } from "next/server";
import { unbound } from "@/lib/db";
import { missingSecrets } from "@/lib/secrets";
import { shimActive } from "@/lib/client-ip";
import { storage, storageConfigProblems } from "@/lib/storage";

export const dynamic = "force-dynamic";
// فحص الصحة (بلا تسجيل دخول): يتأكد من اتصال التطبيق بالقاعدة، ومن ضبط أسرار التوقيع (lib/secrets.ts)،
// ومن أن الإنتاج يعمل عبر server.mjs (وإلا فعنوان العميل يختاره العميل نفسه، lib/client-ip.ts)، ومن صحة إعداد التخزين
// (STORAGE_DRIVER وS3_*؛ بلا اتصال بالشبكة). لا يُرجع أي بيانات. أي خلل يُفشل الفحص، فيتوقف install.sh / update.sh عند wait_app_healthy.
// الفحص الحي لمخزن الملفات اختياري: ?storage=1 (يستعمله status.sh)، مخزَّن 60 ثانية، ولا يدخل في فحص الحاوية الدوري:
// تعثّر عابر في R2 لا يجعل التطبيق كله «غير سليم» وأحد لا يرفع ملفاً.
let probe: { at: number; ok: boolean } | null = null;
async function storageReachable(): Promise<boolean> {
  if (probe && Date.now() - probe.at < 60_000) return probe.ok;
  let ok = true;
  try { await storage.probe(); } catch (e) { ok = false; console.error("[health] storage unreachable:", (e as Error).message); }
  probe = { at: Date.now(), ok };
  return ok;
}

export async function GET(req: Request) {
  const problems: string[] = [];
  const missing = missingSecrets();
  if (missing.length) problems.push(`signing secrets not set: ${missing.join(", ")} (see deploy/local/env.example)`);
  if (process.env.NODE_ENV === "production" && !shimActive()) problems.push("not started through server.mjs (npm start): client IPs cannot be trusted");
  for (const p of storageConfigProblems()) problems.push(`storage: ${p}`);
  if (problems.length) {
    for (const p of problems) console.error(`[health] ${p}`);
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  // يمر عبر الحاجز الأول في lib/db.ts: دور يتجاوز RLS (مشرف، BYPASSRLS، مالك جدول) يُفشل الفحص هنا
  try { await unbound.query("select 1"); }
  catch (e) { console.error(`[health] ${(e as Error).message}`); return NextResponse.json({ ok: false }, { status: 503 }); }
  if (new URL(req.url).searchParams.get("storage") === "1") {
    const ok = await storageReachable();
    return NextResponse.json({ ok, storage: ok ? "ok" : "unreachable" }, { status: ok ? 200 : 503 });
  }
  return NextResponse.json({ ok: true });
}

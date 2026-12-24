import { NextResponse } from "next/server";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { isInternal } from "@/lib/session-cookie";
import { sweepDue } from "@/lib/storage-gc";
import { forEachTenant } from "@/lib/tenants";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/internal/storage-gc  الكنّاس الدوري لطابور تنظيف الملفات (lib/storage-gc.ts). للمفتاح الداخلي فقط:
// يستدعيه scripts/storage-gc.ts من داخل الحاوية كل ساعة (deploy/local/setup-cron.sh). لا جلسة مستخدم تكفي.
export async function POST(req: Request) {
  try {
    if (!(await isInternal(req.headers.get("x-internal-key")))) throw new HttpError(401, "غير مصرح");
    // طابور التنظيف لكل مستأجر في سياقه (RLS)، واحداً بعد الآخر
    const runs = await forEachTenant(() => sweepDue(500));
    return NextResponse.json(runs.reduce((a, { result: r }) => ({ deleted: a.deleted + r.deleted, kept: a.kept + r.kept, failed: a.failed + r.failed }), { deleted: 0, kept: 0, failed: 0 }));
  } catch (e) { return handleError(e); }
}

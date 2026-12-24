import { NextResponse } from "next/server";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { isInternal } from "@/lib/session-cookie";
import { sweepDue } from "@/lib/storage-gc";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/internal/storage-gc  الكنّاس الدوري لطابور تنظيف الملفات (lib/storage-gc.ts). للمفتاح الداخلي فقط:
// يستدعيه scripts/storage-gc.ts من داخل الحاوية كل ساعة (deploy/local/setup-cron.sh). لا جلسة مستخدم تكفي.
export async function POST(req: Request) {
  try {
    if (!(await isInternal(req.headers.get("x-internal-key")))) throw new HttpError(401, "غير مصرح");
    return NextResponse.json(await sweepDue(500));
  } catch (e) { return handleError(e); }
}

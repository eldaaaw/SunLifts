import { NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { signupEnabled, slugAvailability } from "@/lib/signup";
import { handleError } from "@/lib/http";

// GET /api/signup/slug?c=…  هل رمز المنشأة متاح؟ (أثناء الكتابة في /signup). محدود لكل عنوان، ومغلق ما لم يُفعَّل التسجيل.
export async function GET(req: Request) {
  try {
    if (!signupEnabled()) return NextResponse.json({ error: "غير موجود" }, { status: 404 });
    const r = await slugAvailability(new URL(req.url).searchParams.get("c"), await clientIp());
    if (!r.ok && r.reason === "throttled")
      return NextResponse.json({ ok: false, message: r.message }, { status: 429, headers: { "Retry-After": String(r.retryAfterSec) } });
    return NextResponse.json(r.ok ? { ok: true, code: r.code } : { ok: false, reason: r.reason, message: r.message },
      { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return handleError(e); }
}

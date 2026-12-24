import { NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { withTenant } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { clientIp } from "@/lib/client-ip";
import { COMPANY_COOKIE, companyCookieOptions } from "@/lib/company-code";
import { DEVICE_COOKIE, deviceCookieOptions, issueDeviceCookie } from "@/lib/device-cookie";
import { COOKIE_NAME, sessionCookieOptions } from "@/lib/session-cookie";
import { AFTER_SIGNUP, signup, signupEnabled } from "@/lib/signup";
import { handleError } from "@/lib/http";

const body = z.object({
  companyName: z.string().max(200), companyCode: z.string().max(60), ownerName: z.string().max(100),
  username: z.string().max(60), phone: z.string().max(40), password: z.string().max(200),
  terms: z.boolean(), website: z.string().max(200).optional(),
});

// POST /api/signup  منشأة جديدة ومالكها (lib/signup.ts)، ثم دخول المالك مباشرة: جلسة + كوكي الجهاز + رمز المنشأة.
// مغلق (404) ما لم يُضبط SIGNUP_ENABLED=true.
export async function POST(req: Request) {
  try {
    if (!signupEnabled()) return NextResponse.json({ error: "غير موجود" }, { status: 404 });
    const input = body.parse(await req.json());
    const r = await signup(input, { ip: await clientIp() });
    if (!r.ok) {
      return NextResponse.json({ error: r.error, field: r.field },
        { status: r.status, headers: r.retryAfterSec ? { "Retry-After": String(r.retryAfterSec) } : undefined });
    }
    if (r.decoy) return NextResponse.json({ ok: true, redirect: AFTER_SIGNUP });
    const { tenantId, userId, code } = r;
    const jar = await cookies();
    const secure = (await headers()).get("x-forwarded-proto") === "https";
    await withTenant(tenantId, async () => {
      const s = await createSession(userId);
      jar.set(COOKIE_NAME, s.cookieValue, sessionCookieOptions(secure));
    });
    jar.set(DEVICE_COOKIE, issueDeviceCookie(userId).value, deviceCookieOptions(secure));
    jar.set(COMPANY_COOKIE, code, companyCookieOptions(secure));
    return NextResponse.json({ ok: true, redirect: AFTER_SIGNUP }, { status: 201 });
  } catch (e) { return handleError(e); }
}

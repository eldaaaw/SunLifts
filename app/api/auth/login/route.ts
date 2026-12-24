import { NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { db, withTenant } from "@/lib/db";
import { soleTenantId, tenantBySlug } from "@/lib/tenants";
import { HttpError } from "@/lib/errors";
import { audit, createSession } from "@/lib/auth";
import { clientIp } from "@/lib/client-ip";
import { DEVICE_COOKIE, deviceCookieOptions } from "@/lib/device-cookie";
import { attemptLogin } from "@/lib/login-attempt";
import { COOKIE_NAME, sessionCookieOptions } from "@/lib/session-cookie";
import { handleError } from "@/lib/http";

const body = z.object({ username: z.string().trim().min(1).max(100), password: z.string().min(1).max(200) });

// POST /api/auth/login  الحماية من التخمين في lib/login-attempt.ts (حساب + جهاز معروف + عنوان موثوق، في Postgres)
export async function POST(req: Request) {
  try {
    const { username, password } = body.parse(await req.json());
    const jar = await cookies();
    const ip = await clientIp();
    // مستأجر الدخول: المنشأة الوحيدة في التثبيت (رمز المنشأة في الخطوة 4)
    const tenantId = (await soleTenantId()) ?? (await tenantBySlug("default"))?.id;
    if (!tenantId) throw new HttpError(400, "رمز المنشأة مطلوب");
    return await withTenant(tenantId, async () => {
      const r = await attemptLogin({ username, password, ip, deviceCookie: jar.get(DEVICE_COOKIE)?.value });
      if (!r.ok) {
        return NextResponse.json({ error: r.error }, { status: r.status, headers: r.status === 429 ? { "Retry-After": String(r.retryAfterSec) } : undefined });
      }
      const s = await createSession(r.user.id);
      await db.query(`update users set last_login_at = now() where id = $1`, [r.user.id]);
      const secure = (await headers()).get("x-forwarded-proto") === "https";
      jar.set(COOKIE_NAME, s.cookieValue, sessionCookieOptions(secure));
      jar.set(DEVICE_COOKIE, r.deviceCookie, deviceCookieOptions(secure));
      await audit(r.user, "login", r.user.username, `ip=${ip ?? "unknown"}`);
      return NextResponse.json({ ok: true });
    });
  } catch (e) { return handleError(e); }
}

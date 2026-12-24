import { NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { db, withTenant } from "@/lib/db";
import { audit, createSession } from "@/lib/auth";
import { clientIp } from "@/lib/client-ip";
import { COMPANY_COOKIE, companyCookieOptions } from "@/lib/company-code";
import { DEVICE_COOKIE, deviceCookieOptions } from "@/lib/device-cookie";
import { loginToCompany } from "@/lib/login-attempt";
import { COOKIE_NAME, sessionCookieOptions } from "@/lib/session-cookie";
import { handleError } from "@/lib/http";

// username = اسم المستخدم أو رقم الجوال. company = رمز المنشأة (اختياري حين في التثبيت منشأة واحدة)
const body = z.object({
  company: z.string().trim().max(60).optional(),
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
});

// POST /api/auth/login  المنشأة والحساب والحماية من التخمين في lib/login-attempt.ts (دلاء في Postgres لكل منشأة + العنوان)
export async function POST(req: Request) {
  try {
    const { company, username, password } = body.parse(await req.json());
    const jar = await cookies();
    const ip = await clientIp();
    const r = await loginToCompany({ companyCode: company, identifier: username, password, ip, deviceCookie: jar.get(DEVICE_COOKIE)?.value });
    if (!r.ok) {
      return NextResponse.json({ error: r.error }, { status: r.status, headers: r.status === 429 ? { "Retry-After": String(r.retryAfterSec) } : undefined });
    }
    const { user, deviceCookie } = r;
    const tenant = r.tenant!;                     // النجاح دائماً في منشأة
    return await withTenant(tenant.id, async () => {
      const s = await createSession(user.id);
      await db.query(`update users set last_login_at = now() where id = $1`, [user.id]);
      const secure = (await headers()).get("x-forwarded-proto") === "https";
      jar.set(COOKIE_NAME, s.cookieValue, sessionCookieOptions(secure));
      jar.set(DEVICE_COOKIE, deviceCookie, deviceCookieOptions(secure));
      if (tenant.code) jar.set(COMPANY_COOKIE, tenant.code, companyCookieOptions(secure));   // يملأ الحقل في الزيارة التالية
      await audit(user, "login", user.username, `ip=${ip ?? "unknown"}`);
      return NextResponse.json({ ok: true });
    });
  } catch (e) { return handleError(e); }
}

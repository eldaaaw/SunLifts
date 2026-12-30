import { NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { clientIp } from "@/lib/client-ip";
import { COMPANY_COOKIE, companyCookieOptions } from "@/lib/company-code";
import { handleError } from "@/lib/http";
import { portalLogin } from "@/lib/portal-auth";
import { PORTAL_COOKIE, portalCookieOptions } from "@/lib/session-cookie";

const body = z.object({ company: z.string().trim().max(60).optional(), phone: z.string().trim().min(1).max(40), password: z.string().min(1).max(200) });

// POST /portal/api/login  دخول البوابة بالجوال (lib/portal-auth.ts). لا علاقة له بدخول الموظفين
export async function POST(req: Request) {
  try {
    const { company, phone, password } = body.parse(await req.json());
    const r = await portalLogin({ companyCode: company, phone, password, ip: await clientIp() });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: r.status === 429 ? { "Retry-After": String(r.retryAfterSec) } : undefined });
    const jar = await cookies(), secure = (await headers()).get("x-forwarded-proto") === "https";
    jar.set(PORTAL_COOKIE, r.cookie, portalCookieOptions(secure));
    if (r.code) jar.set(COMPANY_COOKIE, r.code, companyCookieOptions(secure));
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

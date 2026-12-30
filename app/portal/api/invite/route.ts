import { NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { clientIp } from "@/lib/client-ip";
import { COMPANY_COOKIE, companyCookieOptions } from "@/lib/company-code";
import { handleError } from "@/lib/http";
import { acceptInvite } from "@/lib/portal-auth";
import { PORTAL_COOKIE, portalCookieOptions } from "@/lib/session-cookie";

const body = z.object({ token: z.string().max(200), password: z.string().max(200) });

// POST /portal/api/invite  قبول الدعوة: يضع كلمة المرور ويدخل
export async function POST(req: Request) {
  try {
    const { token, password } = body.parse(await req.json());
    const r = await acceptInvite(token, password, await clientIp());
    const jar = await cookies(), secure = (await headers()).get("x-forwarded-proto") === "https";
    jar.set(PORTAL_COOKIE, r.cookie, portalCookieOptions(secure));
    jar.set(COMPANY_COOKIE, r.code, companyCookieOptions(secure));
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

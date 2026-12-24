import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp } from "@/lib/client-ip";
import { resetPassword } from "@/lib/recovery";
import { handleError } from "@/lib/http";

const body = z.object({
  company: z.string().trim().max(60).optional(), username: z.string().trim().min(1).max(100),
  code: z.string().trim().max(10), password: z.string().max(200),
});

// POST /api/auth/reset  الرمز + كلمة مرور جديدة. النجاح يُنهي كل جلسات الحساب (يدخل من جديد بكلمته الجديدة)
export async function POST(req: Request) {
  try {
    const { company, username, code, password } = body.parse(await req.json());
    const r = await resetPassword({ companyCode: company, identifier: username, code, password, ip: await clientIp() });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: r.retryAfterSec ? { "Retry-After": String(r.retryAfterSec) } : undefined });
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

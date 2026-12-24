import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp } from "@/lib/client-ip";
import { requestPasswordReset } from "@/lib/recovery";
import { handleError } from "@/lib/http";

const body = z.object({ company: z.string().trim().max(60).optional(), username: z.string().trim().min(1).max(100) });

// POST /api/auth/forgot  رمز استعادة إلى جوال الحساب (lib/recovery.ts). الرد واحد لكل حساب موجود أو غير موجود
export async function POST(req: Request) {
  try {
    const { company, username } = body.parse(await req.json());
    const r = await requestPasswordReset({ companyCode: company, identifier: username, ip: await clientIp() });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: r.retryAfterSec ? { "Retry-After": String(r.retryAfterSec) } : undefined });
    return NextResponse.json({ ok: true, message: r.message });
  } catch (e) { return handleError(e); }
}

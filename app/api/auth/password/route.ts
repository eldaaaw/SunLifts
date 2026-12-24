import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { audit, requireUser, sessionHash } from "@/lib/auth";
import { changeOwnPassword } from "@/lib/admin";
import { COOKIE_NAME } from "@/lib/session-cookie";
import { handleError } from "@/lib/http";

const body = z.object({ current: z.string().min(1).max(200), next: z.string().max(200) });

// POST /api/auth/password => تغيير كلمة مرور المستخدم الحالي (لأي مستخدم، بلا صلاحية خاصة).
// يمحو «كلمة المرور المؤقتة» (must_change_password) ويُنهي جلساته الأخرى، وتبقى هذه الجلسة.
export async function POST(req: Request) {
  try {
    const me = await requireUser();
    const { current, next } = body.parse(await req.json());
    await changeOwnPassword(me.id, current, next, (await sessionHash((await cookies()).get(COOKIE_NAME)?.value)) ?? undefined);
    await audit(me, "password.change", me.username);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

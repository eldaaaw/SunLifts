import { NextResponse } from "next/server";
import { z } from "zod";
import { confirmOwnPassword, requireUser } from "@/lib/auth";
import { handleError } from "@/lib/http";

const body = z.object({ password: z.string().min(1).max(200), action: z.string().trim().min(1).max(120) });

// POST /api/auth/verify-password  body: { password, action }
// تأكيد الهوية بكلمة مرور حساب المستخدم الحالي (أي مستخدم، لا المدير فقط). قفل المحاولات وسجل العمليات من confirmOwnPassword.
// خطوة الواجهة فقط: الحفظ نفسه يتحقق من كلمة المرور من جديد، فتجاوز هذه الخطوة لا يفيد.
export async function POST(req: Request) {
  try {
    const me = await requireUser();
    const { password, action } = body.parse(await req.json());
    await confirmOwnPassword(me, password, action);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

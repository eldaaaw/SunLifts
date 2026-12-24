import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { unlockUser } from "@/lib/admin";
import { handleError } from "@/lib/http";

// POST /api/admin/users/:id/unlock  فك قفل الدخول (بعد محاولات خاطئة كثيرة) عن مستخدم في المنشأة. حساب المدير: للمدير فقط
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("users.manage");
    const { id } = await params;
    const r = await unlockUser(id, me);
    await audit(me, "user.unlock", r.username, `cleared=${r.cleared}`);
    return NextResponse.json({ ok: true, cleared: r.cleared });
  } catch (e) { return handleError(e); }
}

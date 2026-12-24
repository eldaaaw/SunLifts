import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, confirmOwnPassword, requirePerm } from "@/lib/auth";
import { deleteUser, updateUser } from "@/lib/admin";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

const body = z.object({ displayName: z.string().max(100).optional(), roleId: z.string().uuid().optional(), active: z.boolean().optional(), password: z.string().max(200).optional(),
  phone: z.string().max(40).optional(), jobTitle: z.string().max(100).optional() });

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("users.manage");
    const { id } = await params;
    const b = body.parse(await req.json());
    await updateUser(id, me.id, b);
    await audit(me, "user.update", id, Object.keys(b).map((k) => (k === "password" ? "كلمة المرور" : k)).join(","));
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
// DELETE body: { password }  => حذف مستخدم نهائياً بعد تأكيد كلمة مرور من يحذف (قفل المحاولات وسجل العمليات)
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("users.manage");
    const { id } = await params;
    const { password } = z.object({ password: z.string().min(1, "أدخل كلمة المرور").max(200) }).parse(await req.json().catch(() => ({})));
    if (id === me.id) throw new HttpError(409, "لا يمكنك حذف حسابك");   // قبل كلمة المرور: لا «تأكيد» لإجراء مرفوض
    await confirmOwnPassword(me, password, "user.delete");
    await deleteUser(id, me.id);
    await audit(me, "user.delete", id);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

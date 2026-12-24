import { NextResponse } from "next/server";
import { z } from "zod";
import { checkSupportInput, deleteSupport, updateSupport } from "@/lib/civil-defense";
import { audit, confirmAdminPassword, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

export const runtime = "nodejs";

// PATCH /api/civil-defense/:id  body: { iso, agent, amount, center, status, paid }  => تعديل المساندة
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("contracts.edit");
    const { id } = await params;
    const input = checkSupportInput(await req.json().catch(() => ({})));
    const support = await updateSupport(id, input);
    await audit(me, "civil-defense.update", id, `${input.iso} ${input.agent} ${input.status}${input.paid ? " مدفوع" : ""}`);
    return NextResponse.json({ support });
  } catch (e) { return handleError(e); }
}

const delBody = z.object({ password: z.string().min(1).max(200) });

// DELETE /api/civil-defense/:id  body: { password }  => حذف المساندة نهائياً (مع إثباتها)
// للمدير فقط، والرقم السري يُتحقق منه هنا مع الحذف نفسه (لا تأكيد منفصل يمكن تجاوزه)
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("contracts.view");
    const { id } = await params;
    const b = delBody.safeParse(await req.json().catch(() => ({})));
    if (!b.success) throw new HttpError(400, "أدخل الرقم السري");
    await confirmAdminPassword(me, b.data.password, "civil-defense.delete");
    const what = await deleteSupport(id);
    await audit(me, "civil-defense.delete", id, what);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

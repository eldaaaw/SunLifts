import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, confirmAdminPassword, confirmOwnPassword, requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { HttpError } from "@/lib/errors";
import { checkDeleteReason, purgeContract, quickEditContract } from "@/lib/contract-admin";
import { handleError } from "@/lib/http";

const body = z.object({ reason: z.string().max(4000), password: z.string().min(1, "أدخل الرقم السري").max(200) });

// DELETE /api/contracts/:rootId  body: { reason, password }  => حذف عقد وكل مراجعاته نهائياً. للإلغاء المعتاد استخدم PUT /api/tracking.
// للمدير فقط: السبب إلزامي، والرقم السري يُتحقق منه هنا مع الحذف نفسه (لا تأكيد منفصل يمكن تجاوزه)
export async function DELETE(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    const me = await requirePerm("contracts.delete");
    const { rootId } = await params;
    const b = body.parse(await req.json().catch(() => ({})));
    // السبب قبل الرقم السري: لا يُسجَّل «تأكيد» لحذف لن يُنفَّذ
    const reason = checkDeleteReason(b.reason);
    await confirmAdminPassword(me, b.password, "contract.delete");
    const { serial } = await purgeContract(rootId, reason, me.username);
    await audit(me, "contract.delete", serial ?? rootId, reason.slice(0, 400));
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

const quick = z.object({
  password: z.string().min(1, "أدخل كلمة المرور").max(200),
  internalName: z.string().trim().max(255, "الاسم الداخلي 255 حرفاً كحد أقصى").optional(),   // "" = بلا اسم
  state: z.enum(["active", "pending", "cancelled"]).optional(),
}).refine((b) => b.internalName !== undefined || b.state !== undefined, "لا يوجد ما يُحفظ");

// PATCH /api/contracts/:rootId  body: { password, internalName? , state? }  => تعديل سريع من صفحة العقد بلا مراجعة جديدة.
// الصلاحية من الدور (الاسم الداخلي: contracts.edit، الحالة: contracts.cancel كما في PUT /api/tracking)،
// وكلمة مرور المستخدم نفسه تؤكد هويته: يُتحقق منها هنا مع الحفظ (قفل المحاولات وسجل العمليات من confirmOwnPassword).
export async function PATCH(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    const me = await requirePerm("contracts.edit", "contracts.cancel");
    const { rootId } = await params;
    const b = quick.parse(await req.json().catch(() => ({})));
    if (b.internalName !== undefined && !can(me, "contracts.edit")) throw new HttpError(403, "ليست لديك صلاحية تعديل العقد");
    if (b.state !== undefined && !can(me, "contracts.cancel")) throw new HttpError(403, "ليست لديك صلاحية تغيير حالة العقد");
    await confirmOwnPassword(me, b.password, b.state !== undefined ? "contract.state" : "contract.internal-name");
    const done = await quickEditContract(rootId, { internalName: b.internalName, state: b.state });
    if (done.internalName !== undefined) await audit(me, "contract.internal-name", rootId, done.internalName || "(حُذف)");
    if (done.state !== undefined) await audit(me, `contract.state.${done.state}`, rootId);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

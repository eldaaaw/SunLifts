import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { revokePortalUser, updatePortalUser } from "@/lib/portal-admin";
import { portalUpdateSchema } from "@/lib/portal-types";

type Ctx = { params: Promise<{ id: string }> };

// PATCH => الاسم والمباني وإتاحة المستحقات
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("portal.manage"), { id } = await params, input = portalUpdateSchema.parse(await req.json());
    const u = await updatePortalUser(id, input, me);
    await audit(me, "portal.update", id, `${u.name} · المباني: ${input.buildingIds.length} · المستحقات: ${input.canViewFinance ? "نعم" : "لا"}`);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
// DELETE => إلغاء الوصول فوراً (السجل يبقى)
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("portal.manage"), { id } = await params;
    const u = await revokePortalUser(id);
    await audit(me, "portal.revoke", id, u.name);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

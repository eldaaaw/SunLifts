import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { checkWorkTeamInput, deleteWorkTeam, saveWorkTeam } from "@/lib/work-teams";

type Ctx = { params: Promise<{ id: string }> };

// PATCH /api/work-teams/:id  تعديل الاسم والمشرف والأعضاء (تُستبدل القائمة كاملة)
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("users.manage");
    const input = checkWorkTeamInput(await req.json().catch(() => ({})));
    await saveWorkTeam((await params).id, input);
    await audit(me, "work-team.update", input.name, `${input.members.length} أعضاء`);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

// DELETE /api/work-teams/:id  حذف الفريق (الموظفون أنفسهم لا يتأثرون)
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("users.manage");
    const name = await deleteWorkTeam((await params).id);
    await audit(me, "work-team.delete", name);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

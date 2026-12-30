import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { reinvitePortalUser } from "@/lib/portal-admin";
import { inviteReply } from "@/lib/portal-link";

// POST /api/portal-users/:id/invite  => رابط دعوة جديد (نسي كلمة المرور أو انتهت الدعوة أو أُلغي وصوله)
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("portal.manage");
    const u = await reinvitePortalUser((await params).id, me);
    await audit(me, "portal.reinvite", u.id, `${u.name} · ${u.phone}`);
    return NextResponse.json(await inviteReply(req, u));
  } catch (e) { return handleError(e); }
}

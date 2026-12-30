import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { invitePortalUser } from "@/lib/portal-admin";
import { inviteReply } from "@/lib/portal-link";
import { portalInviteSchema } from "@/lib/portal-types";

// POST /api/clients/:id/portal  => دعوة مستخدم للبوابة. الرابط يظهر مرة واحدة ولا يُرسل تلقائياً
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("portal.manage");
    const u = await invitePortalUser((await params).id, portalInviteSchema.parse(await req.json()), me);
    await audit(me, "portal.invite", u.id, `${u.name} · ${u.phone}`);
    return NextResponse.json(await inviteReply(req, u), { status: 201 });
  } catch (e) { return handleError(e); }
}

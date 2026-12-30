import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { addFollowup, listFollowups } from "@/lib/aging";
import { followupSchema } from "@/lib/aging-types";

type Ctx = { params: Promise<{ rootId: string }> };

// متابعات التحصيل على عقد أو عرض سعر
export async function GET(_req: Request, { params }: Ctx) {
  try {
    await requirePerm("payments.manage");
    return NextResponse.json({ followups: await listFollowups((await params).rootId) });
  } catch (e) { return handleError(e); }
}
export async function POST(req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("payments.manage");
    const { rootId } = await params;
    const f = followupSchema.parse(await req.json());
    await addFollowup(rootId, f, me.id);
    await audit(me, "receivable.followup", rootId, f.note.slice(0, 200));
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) { return handleError(e); }
}

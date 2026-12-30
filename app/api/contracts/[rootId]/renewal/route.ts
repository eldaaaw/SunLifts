import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { recordRenewalAction } from "@/lib/renewals";
import { renewalActionSchema } from "@/lib/renewal-types";

// POST /api/contracts/:rootId/renewal { action: note|decline|reopen, note? }  متابعة تجديد العقد
export async function POST(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    const me = await requirePerm("contracts.edit");
    const { rootId } = await params;
    const a = renewalActionSchema.parse(await req.json());
    await recordRenewalAction(rootId, a, me.id);
    await audit(me, `contract.renewal.${a.action}`, rootId, a.action === "reopen" ? undefined : a.note.slice(0, 200));
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) { return handleError(e); }
}

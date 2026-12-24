import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { createCustody } from "@/lib/accounts";

// POST /api/accounts/:id/custodies  body: { amount, issuedOn, dueOn?, purpose?, note? }  => صرف عهدة للشخص
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("accounts.create");
    const { id } = await params;
    const r = await createCustody(id, await req.json().catch(() => ({})), me.id);
    await audit(me, "account.custody.create", id, r.label);
    return NextResponse.json({ ok: true, number: r.number }, { status: 201 });
  } catch (e) { return handleError(e); }
}

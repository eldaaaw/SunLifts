import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { addManualEntry } from "@/lib/accounts";

// POST /api/accounts/:id/entries  body: { kind: received|loan|paid_for_us|repayment, amount, date, note?, category?, forEmployeeId? }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("accounts.create");
    const { id } = await params;
    const r = await addManualEntry(id, await req.json().catch(() => ({})), me.id);
    await audit(me, "account.entry.create", id, r.label);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) { return handleError(e); }
}

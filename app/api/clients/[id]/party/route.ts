import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { setClientParty } from "@/lib/accounts";

// PUT /api/clients/:id/party  body: { partyId | null }  => العميل «تابع لـ» شخص
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("accounts.edit");
    const { id } = await params;
    const b = await req.json().catch(() => ({}));
    await setClientParty(id, b.partyId ? String(b.partyId) : null);
    await audit(me, "client.party", id, b.partyId ? String(b.partyId) : "—");
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

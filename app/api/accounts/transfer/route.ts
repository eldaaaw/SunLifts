import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { transferClaim } from "@/lib/accounts";

// POST /api/accounts/transfer  body: { invoiceId, partyId, amount, date, note? }  => تحويل مطالبة عميل إلى شخص استلم المبلغ
export async function POST(req: Request) {
  try {
    const me = await requirePerm("accounts.create");
    const r = await transferClaim(await req.json().catch(() => ({})), me.id);
    await audit(me, "account.claim.transfer", r.contractRootId ?? "", `#${r.invoiceNumber} → ${r.party} · ${r.amount}`);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) { return handleError(e); }
}

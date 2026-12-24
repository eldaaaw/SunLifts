import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { createParty } from "@/lib/accounts";

// POST /api/accounts  body: { name, phone?, role, note?, employeeId? }  => شخص جديد في الحسابات الجارية
export async function POST(req: Request) {
  try {
    const me = await requirePerm("accounts.create");
    const b = await req.json().catch(() => ({}));
    const id = await createParty(b, me.id);
    await audit(me, "account.party.create", id, String(b.name ?? ""));
    return NextResponse.json({ id }, { status: 201 });
  } catch (e) { return handleError(e); }
}

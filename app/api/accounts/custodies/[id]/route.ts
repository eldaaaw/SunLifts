import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { can } from "@/lib/permissions";
import { custodyAction, deleteCustody, updateCustody, type CustodyAction } from "@/lib/accounts";

// POST /api/accounts/custodies/:id  body: { action: topup|invoice|return|deduct|offset|payout, amount, date, note?, ... }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("accounts.create");
    const b = await req.json().catch(() => ({}));
    const r = await custodyAction((await params).id, String(b.action) as CustodyAction, b, {
      id: me.id, canApprove: can(me, "payroll.approve"), canTax: can(me, "purchases.create"), canPayroll: can(me, "payroll.create"),
    });
    await audit(me, "account.custody.action", r.partyId, r.label);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) { return handleError(e); }
}

// PATCH /api/accounts/custodies/:id  body: { purpose, dueOn }
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("accounts.edit");
    const { id } = await params;
    await updateCustody(id, await req.json().catch(() => ({})));
    await audit(me, "account.custody.edit", id);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

// DELETE /api/accounts/custodies/:id  => حذف العهدة بحركاتها (وخصوماتها من الرواتب)
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("accounts.delete");
    const r = await deleteCustody((await params).id, { id: me.id, canApprove: can(me, "payroll.approve") });
    await audit(me, "account.custody.delete", r.partyId, r.label);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

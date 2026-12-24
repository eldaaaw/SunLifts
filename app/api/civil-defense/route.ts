import { NextResponse } from "next/server";
import { checkSupportInput, createSupport } from "@/lib/civil-defense";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";

export const runtime = "nodejs";

// POST /api/civil-defense  body: { iso, agent, amount, center }  => جدولة مساندة جديدة
export async function POST(req: Request) {
  try {
    const me = await requirePerm("contracts.edit");
    const input = checkSupportInput({ ...(await req.json().catch(() => ({}))), status: "scheduled", paid: false });
    const support = await createSupport(input, me.id);
    await audit(me, "civil-defense.create", support.id, `${input.iso} ${input.agent}`);
    return NextResponse.json({ support });
  } catch (e) { return handleError(e); }
}

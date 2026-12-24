import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { checkExternalInput, createExternal } from "@/lib/external-contacts";

// POST /api/external-contacts  إضافة متعاون أو مورد (لمن يدير المستخدمين)
export async function POST(req: Request) {
  try {
    const me = await requirePerm("users.manage");
    const input = checkExternalInput(await req.json().catch(() => ({})));
    const id = await createExternal(input, me.id);
    await audit(me, "external.create", input.name, input.kind === "supplier" ? "مورد" : "متعاون");
    return NextResponse.json({ id }, { status: 201 });
  } catch (e) { return handleError(e); }
}

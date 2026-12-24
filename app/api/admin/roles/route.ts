import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { createRole } from "@/lib/admin";
import { handleError } from "@/lib/http";

const body = z.object({ name: z.string().max(50), permissions: z.array(z.string()).max(50) });

export async function POST(req: Request) {
  try {
    const me = await requirePerm("users.manage");
    const b = body.parse(await req.json());
    const id = await createRole(b.name, b.permissions, me);
    await audit(me, "role.create", b.name);
    return NextResponse.json({ id }, { status: 201 });
  } catch (e) { return handleError(e); }
}

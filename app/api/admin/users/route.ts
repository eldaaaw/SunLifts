import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { createUser } from "@/lib/admin";
import { handleError } from "@/lib/http";

// roleId اختياري: بدونه يُعطى الموظف الدور الأقل صلاحيات (lib/admin.ts)؛ التخصص يُشتق من jobTitle
const body = z.object({ username: z.string().max(60), displayName: z.string().max(100), password: z.string().max(200), roleId: z.string().uuid().optional(),
  phone: z.string().max(40).optional(), jobTitle: z.string().max(100).optional() });

export async function POST(req: Request) {
  try {
    const me = await requirePerm("users.manage");
    const b = body.parse(await req.json());
    const id = await createUser(b, me);
    await audit(me, "user.create", b.username);
    return NextResponse.json({ id }, { status: 201 });
  } catch (e) { return handleError(e); }
}

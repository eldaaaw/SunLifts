import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { markRead } from "@/lib/user-notifications";

export const runtime = "nodejs";

// POST /api/notifications/read  body: { ids: string[] }  => تعليم إشعارات المستخدم نفسه كمقروءة
export async function POST(req: Request) {
  try {
    const me = await requireUser();
    const b = await req.json().catch(() => ({}));
    const ids = Array.isArray(b.ids) ? b.ids.filter((x: unknown): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200) : null;
    if (!ids) throw new HttpError(400, "طلب غير صحيح");
    await markRead(me.id, ids);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

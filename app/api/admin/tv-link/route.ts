import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { rotateTvToken, tvToken } from "@/lib/tv-board";
import { handleError } from "@/lib/http";

// POST /api/admin/tv-link  { rotate?: true }  مفتاح رابط شاشة المكتب (يُنشأ عند أول طلب). rotate = مفتاح جديد يُبطل الرابط القديم
export async function POST(req: Request) {
  try {
    const me = await requirePerm("users.manage");
    const { rotate } = await req.json().catch(() => ({}));
    const token = rotate === true ? await rotateTvToken() : await tvToken(true);
    if (rotate === true) await audit(me, "tv.rotate", "شاشة المكتب");
    return NextResponse.json({ path: `/tv/board?k=${token}`, code: token });
  } catch (e) { return handleError(e); }
}

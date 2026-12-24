import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requireUser } from "@/lib/auth";
import { dismissOnboarding, markLoginLinkShared } from "@/lib/onboarding";
import { HttpError } from "@/lib/errors";
import { handleError } from "@/lib/http";

const body = z.object({ action: z.enum(["dismiss", "restore", "link-shared"]) });

// POST /api/onboarding  { action }  إخفاء بطاقة أول تشغيل من الرئيسية أو إظهارها، وتسجيل نسخ رابط الدخول. لمدير المنشأة فقط
export async function POST(req: Request) {
  try {
    const me = await requireUser();
    if (!me.isAdmin) throw new HttpError(403, "لمدير المنشأة فقط");
    const { action } = body.parse(await req.json());
    if (action === "link-shared") await markLoginLinkShared();
    else await dismissOnboarding(action === "dismiss");
    if (action !== "link-shared") await audit(me, `onboarding.${action}`);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

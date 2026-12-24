import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { confirmPhoneVerification, requestPhoneVerification } from "@/lib/recovery";
import { HttpError } from "@/lib/errors";
import { handleError } from "@/lib/http";

const body = z.object({ action: z.enum(["send", "confirm"]), code: z.string().trim().max(10).optional() });

// POST /api/account/verify-phone  توثيق جوال مالك المنشأة: send يرسل رمزاً إلى جوال المدير، confirm يتحقق ويوثّق المنشأة
export async function POST(req: Request) {
  try {
    const me = await requireUser();
    if (!me.isAdmin) throw new HttpError(403, "لمدير المنشأة فقط");
    const { action, code } = body.parse(await req.json());
    if (action === "send") {
      const r = await requestPhoneVerification(me);
      if (!r.ok) throw new HttpError(r.status, r.error);
      return NextResponse.json({ ok: true, to: r.to });
    }
    if (!(await confirmPhoneVerification(me, code ?? ""))) throw new HttpError(400, "الرمز غير صحيح أو انتهت صلاحيته. اطلب رمزاً جديداً.");
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

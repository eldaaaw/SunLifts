import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { HttpError } from "@/lib/errors";
import { handleError } from "@/lib/http";
import { renewContract } from "@/lib/documents";
import { renewalOptions } from "@/lib/renewals";
import { renewSchema } from "@/lib/renewal-types";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/documents/:id/renew  ما يُختار قبل التجديد: التجديد القائم، وجداول الصيانة الوقائية وتداخلها مع الزيارات الشهرية
export async function GET(_req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("contracts.create");
    return NextResponse.json(await renewalOptions((await params).id, can(me, "visits.manage")));
  } catch (e) { return handleError(e); }
}

// POST /api/documents/:id/renew { pmScheduleIds? }  تجديد العقد المعتمد: مسودة عقد جديد مدته بعد نهاية السابق (أو التجديد القائم)
export async function POST(req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("contracts.create");
    const { id } = await params;
    const text = await req.text();
    let raw: unknown = {};
    try { if (text) raw = JSON.parse(text); } catch { throw new HttpError(400, "طلب غير صالح"); }
    const { pmScheduleIds } = renewSchema.parse(raw);
    if (pmScheduleIds.length && !can(me, "visits.manage")) throw new HttpError(403, "نقل جداول الصيانة يحتاج صلاحية إدارة الزيارات");
    const r = await renewContract(id, me.id, { pmScheduleIds });
    if (!r.existing) await audit(me, "contract.renew", id, pmScheduleIds.length ? `جداول صيانة وقائية: ${pmScheduleIds.length}` : undefined);
    return NextResponse.json(r, { status: r.existing ? 200 : 201 });
  } catch (e) { return handleError(e); }
}

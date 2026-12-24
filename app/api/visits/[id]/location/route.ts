import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { setVisitLocation } from "@/lib/visits";

const bodySchema = z.object({
  mapUrl: z.string().trim().max(1000).regex(/^https?:\/\//i, "رابط الموقع يجب أن يبدأ بـ http أو https"),
});

// PUT /api/visits/:id/location  => تحديث رابط موقع عقد الزيارة (يظهر في كل زيارات العقد)
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("visits.manage");
    await requirePerm("visits.view");
    const id = z.string().uuid().parse((await params).id);
    const { mapUrl } = bodySchema.parse(await req.json());
    const r = await setVisitLocation(id, mapUrl, me.id);
    await audit(me, "contract.location", r.rootId, mapUrl);
    return NextResponse.json({ mapUrl: r.mapUrl });
  } catch (e) {
    return handleError(e);
  }
}

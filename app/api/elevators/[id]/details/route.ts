import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { elevatorDetails } from "@/lib/elevator-details";
import { fillElevatorDetails } from "@/lib/assets";

// GET /api/elevators/:id/details?contract=<rootId>  نافذة المصعد في صفحة العقد (كل قسم حسب صلاحيته)
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("contracts.view");
    const contract = new URL(req.url).searchParams.get("contract") ?? "";
    return NextResponse.json(await elevatorDetails((await params).id, contract, me));
  } catch (e) { return handleError(e); }
}

const body = z.object({
  plateSerial: z.string().max(100).optional(),
  type: z.string().max(100).optional(),
  floors: z.union([z.number().int(), z.literal("")]).optional(),
});

// PATCH /api/elevators/:id/details  إكمال بيانات المصعد (لوحة الصانع والنوع والأدوار) من الزيارة أو صفحة العقد؛
// يزيل وسم «بيانات ناقصة». للفني (visits.manage) ومن يعدّل العقود أو العملاء
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("visits.manage", "contracts.edit", "clients.manage");
    const { id } = await params;
    const b = body.parse(await req.json());
    await fillElevatorDetails(id, b);
    await audit(me, "elevator.details", id, [b.plateSerial && `plate=${b.plateSerial}`, b.type && `type=${b.type}`, b.floors !== undefined && `floors=${b.floors}`].filter(Boolean).join(" "));
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { setContractElevators } from "@/lib/assets";

const body = z.object({ elevatorIds: z.array(z.string()).max(1000) });

// PUT /api/contracts/:rootId/elevators  { elevatorIds }  المصاعد المشمولة بالعقد (من مباني عميله)، بعدد مصاعد أحدث مراجعة بالضبط (ترحيل 059)
export async function PUT(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    const me = await requirePerm("contracts.edit");
    const { rootId } = await params;
    const n = await setContractElevators(rootId, body.parse(await req.json()).elevatorIds, me.id);
    await audit(me, "contract.elevators", rootId, String(n));
    return NextResponse.json({ ok: true, count: n });
  } catch (e) { return handleError(e); }
}

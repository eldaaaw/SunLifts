import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { buildingFromContract } from "@/lib/assets";

// POST /api/clients/:id/buildings/from-contract  { rootId }  مبنى العميل ومصاعده من بيانات أحد عقوده
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("clients.manage");
    const b = await req.json().catch(() => ({}));
    const rootId = typeof b.rootId === "string" ? b.rootId : "";
    const elevators = await buildingFromContract((await params).id, rootId);
    await audit(me, "building.from_contract", rootId, `${elevators} مصعد`);
    return NextResponse.json({ elevators }, { status: 201 });
  } catch (e) { return handleError(e); }
}

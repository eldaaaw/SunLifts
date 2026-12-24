import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { createElevator } from "@/lib/assets";

// POST /api/buildings/:id/elevators  { name, type, floors }  مصعد جديد في المبنى
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("clients.manage");
    const b = await req.json().catch(() => ({}));
    const id = await createElevator((await params).id, b);
    await audit(me, "elevator.create", id, typeof b.name === "string" ? b.name.slice(0, 100) : "");
    return NextResponse.json({ id }, { status: 201 });
  } catch (e) { return handleError(e); }
}

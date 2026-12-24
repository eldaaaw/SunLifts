import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { clientBuildingChoices, createBuilding } from "@/lib/assets";

// GET /api/clients/:id/buildings  مباني العميل لاختيار موقع عرض السعر (مع العقد الفعّال لكل مبنى)
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("quotes.create", "quotes.edit", "clients.manage");
    return NextResponse.json({ buildings: await clientBuildingChoices((await params).id) });
  } catch (e) { return handleError(e); }
}

// POST /api/clients/:id/buildings  { label, name, address }  (label = اسم المبنى، name = الموقع)  مبنى جديد للعميل
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("clients.manage");
    const b = await req.json().catch(() => ({}));
    const id = await createBuilding((await params).id, b);
    await audit(me, "building.create", id, [b.label, b.name].filter((x) => typeof x === "string" && x.trim()).join(" - ").slice(0, 400));
    return NextResponse.json({ id }, { status: 201 });
  } catch (e) { return handleError(e); }
}

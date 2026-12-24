import { NextResponse } from "next/server";
import { z } from "zod";
import { addUnit, listUnits } from "@/lib/units";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";

export async function GET() {
  try {
    await requirePerm("quotes.view", "quotes.edit", "catalog.manage");
    return NextResponse.json(await listUnits());
  } catch (e) { return handleError(e); }
}
// POST /api/units {name} => إضافة وحدة جديدة (من عرض السعر أو المكتبة)
export async function POST(req: Request) {
  try {
    await requirePerm("quotes.edit", "catalog.manage");
    const b = z.object({ name: z.string() }).parse(await req.json());
    return NextResponse.json(await addUnit(b.name), { status: 201 });
  } catch (e) { return handleError(e); }
}

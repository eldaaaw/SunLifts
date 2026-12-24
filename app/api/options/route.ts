import { NextResponse } from "next/server";
import { z } from "zod";
import { addOption, listOptions } from "@/lib/options";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";

const body = z.object({ kind: z.string(), value: z.string() });

// GET /api/options => خيارات القوائم المنسدلة (نوع الباب وحجمه)
export async function GET(req: Request) {
  try {
    await requirePerm("contracts.view", "quotes.view");
    return NextResponse.json(await listOptions()); } catch (e) { return handleError(e); }
}
// POST /api/options {kind, value} => إضافة خيار جديد
export async function POST(req: Request) {
  try {
    await requirePerm("contracts.edit", "quotes.edit");
    const b = body.parse(await req.json());
    return NextResponse.json(await addOption(b.kind, b.value), { status: 201 });
  } catch (e) { return handleError(e); }
}

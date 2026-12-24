import { NextResponse } from "next/server";
import { z } from "zod";
import { createAgent, listAgents } from "@/lib/agents";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";

const body = z.object({ name: z.string().trim().min(1, "اسم المندوب مطلوب"), phone: z.string().trim().optional(), defaultPercent: z.number().min(0).max(100).nullable().optional(), notes: z.string().trim().optional() });

export async function GET(req: Request) {
  try {
    await requirePerm("agents.view");
    return NextResponse.json(await listAgents()); } catch (e) { return handleError(e); }
}
// POST /api/agents  => إضافة مندوب
export async function POST(req: Request) {
  try {
    await requirePerm("agents.manage");
    return NextResponse.json(await createAgent(body.parse(await req.json())), { status: 201 });
  } catch (e) { return handleError(e); }
}

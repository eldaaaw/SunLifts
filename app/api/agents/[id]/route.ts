import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteAgent, updateAgent } from "@/lib/agents";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";

const body = z.object({ name: z.string().trim().min(1).optional(), phone: z.string().trim().optional(), defaultPercent: z.number().min(0).max(100).nullable().optional(), notes: z.string().trim().optional(), active: z.boolean().optional() });

// PATCH /api/agents/:id  => تعديل بيانات مندوب أو إيقافه/تفعيله
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("agents.manage");
    const { id } = await params;
    return NextResponse.json(await updateAgent(id, body.parse(await req.json())));
  } catch (e) { return handleError(e); }
}

// DELETE /api/agents/:id  => حذف مندوب لا عقود له (وإلا 409: أوقفه بدل الحذف)
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("agents.manage");
    const { id } = await params;
    await deleteAgent(id);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

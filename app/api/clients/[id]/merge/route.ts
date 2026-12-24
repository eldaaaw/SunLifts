import { NextResponse } from "next/server";
import { z } from "zod";
import { mergeClients } from "@/lib/clients";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";

// POST /api/clients/:id/merge  body: { intoId }  => دمج هذا العميل في عميل آخر (تنتقل وثائقه ويُحذف)
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("clients.manage");
    const { id } = await params;
    const { intoId } = z.object({ intoId: z.string().uuid() }).parse(await req.json());
    return NextResponse.json(await mergeClients(id, intoId));
  } catch (e) { return handleError(e); }
}

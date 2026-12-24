import { NextResponse } from "next/server";
import { confirmDocument } from "@/lib/documents";
import { handleError } from "@/lib/http";
import { requireDoc } from "@/lib/auth";

// POST /api/documents/:id/confirm  => منح الرقم التسلسلي + القفل
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireDoc((await params).id, "approve");
    const { id } = await params;
    return NextResponse.json(await confirmDocument(id));
  } catch (e) {
    return handleError(e);
  }
}

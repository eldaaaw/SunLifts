import { NextResponse } from "next/server";
import { duplicateDocument } from "@/lib/documents";
import { handleError } from "@/lib/http";
import { requireDoc } from "@/lib/auth";

// POST /api/documents/:id/duplicate  => مسودة جديدة منسوخة من وثيقة (أي حالة). تُعيد id المسودة.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireDoc((await params).id, "create");
    const { id } = await params;
    return NextResponse.json({ id: await duplicateDocument(id) }, { status: 201 });
  } catch (e) {
    return handleError(e);
  }
}

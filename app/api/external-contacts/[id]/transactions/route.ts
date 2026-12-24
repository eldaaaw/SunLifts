import { NextResponse } from "next/server";
import { requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { contactTransactions } from "@/lib/external-transactions";

// GET /api/external-contacts/:id/transactions  سجل تعاملات الجهة على العقود (لمن يرى التكلفة)
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("costs.view");
    return NextResponse.json(await contactTransactions((await params).id));
  } catch (e) { return handleError(e); }
}

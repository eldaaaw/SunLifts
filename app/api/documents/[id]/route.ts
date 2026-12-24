import { NextResponse } from "next/server";
import { deleteDraft } from "@/lib/documents";
import { handleError } from "@/lib/http";
import { requireDoc } from "@/lib/auth";

// DELETE /api/documents/:id  => حذف مسودة غير معتمدة فقط (المعتمدة تُرفض بـ 409)
// يعيد نوع الوثيقة وأصلها ليعرف المتصفح أين يعود.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireDoc((await params).id, "edit");
    const { id } = await params;
    return NextResponse.json(await deleteDraft(id));
  } catch (e) {
    return handleError(e);
  }
}

import { NextResponse } from "next/server";
import { getSupportProof, PROOF_MAX_BYTES, setSupportProof } from "@/lib/civil-defense";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

export const runtime = "nodejs";

// GET /api/civil-defense/:id/proof  => مستند الإثبات نفسه (للعرض داخل الصفحة أو التحميل)
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("contracts.view");
    const f = await getSupportProof((await params).id);
    if (!f) throw new HttpError(404, "لا يوجد إثبات لهذه المساندة");
    return new NextResponse(new Uint8Array(f.data), {
      headers: {
        "Content-Type": f.mime,
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) { return handleError(e); }
}

// PUT /api/civil-defense/:id/proof  (multipart: file)  => رفع الإثبات أو استبداله
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("contracts.edit");
    const { id } = await params;
    const file = (await req.formData()).get("file");
    if (!(file instanceof File) || file.size === 0) throw new HttpError(400, "اختر ملف الإثبات");
    if (file.size > PROOF_MAX_BYTES) throw new HttpError(400, "حجم الملف أكبر من 8 م.ب");
    const support = await setSupportProof(id, { name: file.name, mime: file.type, data: Buffer.from(await file.arrayBuffer()) });
    await audit(me, "civil-defense.proof", id, file.name.slice(0, 200));
    return NextResponse.json({ support });
  } catch (e) { return handleError(e); }
}

// DELETE /api/civil-defense/:id/proof  => حذف الإثبات
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("contracts.edit");
    const { id } = await params;
    const support = await setSupportProof(id, null);
    await audit(me, "civil-defense.proof-delete", id);
    return NextResponse.json({ support });
  } catch (e) { return handleError(e); }
}

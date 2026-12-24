import { NextResponse } from "next/server";
import { getBlacklistFile } from "@/lib/clients";
import { requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

export const runtime = "nodejs";

// GET /api/clients/blacklist-files/:fileId  => مستند إثبات الحظر نفسه، لمن يرى ملفات العملاء
export async function GET(_req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  try {
    await requirePerm("clients.manage");
    const f = await getBlacklistFile((await params).fileId);
    if (!f) throw new HttpError(404, "المستند غير موجود");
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

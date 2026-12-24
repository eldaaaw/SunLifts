import { NextResponse } from "next/server";
import { requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { claimOptions } from "@/lib/ledger";

// GET /api/claims/options?contract=<rootId> | ?quote=<rootId>  ما يمكن المطالبة به من الصفحة الحالية ومتبقي كلٍّ منه
export async function GET(req: Request) {
  try {
    await requirePerm("payments.manage");
    const sp = new URL(req.url).searchParams;
    return NextResponse.json(await claimOptions({ contract: sp.get("contract") ?? undefined, quote: sp.get("quote") ?? undefined }));
  } catch (e) { return handleError(e); }
}

import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { IMPORT_MAX_BYTES } from "@/lib/contract-import-format";
import { commitImport, previewImport } from "@/lib/contract-import";

// POST /api/contracts/import  (FormData: file = ملف CSV، mode = preview | commit)
// المعاينة لا تحفظ شيئاً. الاستيراد يعيد التحقق كاملاً داخل المعاملة، فلا يُعتمد على معاينة سابقة.
export async function POST(req: Request) {
  try {
    const me = await requirePerm("contracts.create");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "اختر ملف CSV");
    if (file.size === 0) throw new HttpError(400, "الملف فارغ");
    if (file.size > IMPORT_MAX_BYTES) throw new HttpError(413, "الملف أكبر من 2 ميجابايت. قسّمه إلى ملفات أصغر.");
    if (/\.(xlsx?|ods)$/i.test(file.name)) throw new HttpError(415, "احفظ الملف من Excel بصيغة «CSV UTF-8» ثم ارفعه");
    const bytes = new Uint8Array(await file.arrayBuffer());
    let text: string;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { throw new HttpError(415, "ترميز الملف ليس UTF-8. احفظه من Excel بصيغة «CSV UTF-8 (Comma delimited)»"); }

    const canCreateAgents = can(me, "agents.manage");
    if (form!.get("mode") !== "commit") return NextResponse.json(await previewImport(text, canCreateAgents));

    const summary = await commitImport(text, canCreateAgents, me.id);
    if (summary.imported > 0)
      await audit(me, "contracts.import", file.name.slice(0, 200), `${summary.imported} عقداً، ${summary.newClients.length} عميلاً جديداً، ${summary.newAgents.length} مندوباً جديداً، تُخطّي ${summary.skipped.length}`);
    return NextResponse.json(summary, { status: summary.imported > 0 || summary.errors.length + summary.missing.length === 0 ? 200 : 422 });
  } catch (e) { return handleError(e); }
}

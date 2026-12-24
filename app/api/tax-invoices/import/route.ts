import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { importPurchaseInvoices } from "@/lib/purchase-invoices";
import { IMPORT_MAX_BYTES } from "@/lib/purchase-types";
import { parseCsv, readXlsx } from "@/lib/xlsx";

export const runtime = "nodejs";

// POST /api/tax-invoices/import  (FormData: file = Excel أو CSV، mode = preview | commit)
// المعاينة لا تحفظ شيئاً، والتنفيذ يعيد التحقق كاملاً داخل معاملة واحدة.
export async function POST(req: Request) {
  try {
    const me = await requirePerm("purchases.create");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "اختر ملف Excel أو CSV");
    if (file.size === 0) throw new HttpError(400, "الملف فارغ");
    if (file.size > IMPORT_MAX_BYTES) throw new HttpError(413, "الملف أكبر من 3 ميجابايت. قسّمه إلى ملفات أصغر.");
    const bytes = Buffer.from(await file.arrayBuffer());
    let table: string[][];
    if (/\.xlsx$/i.test(file.name) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) {
      try { table = readXlsx(bytes); }
      catch (e) { throw new HttpError(415, (e as Error).message === "XLSX_TOO_LARGE" ? "الملف كبير جداً. قسّمه إلى ملفات أصغر." : "تعذّرت قراءة ملف Excel. احفظه بصيغة xlsx أو CSV UTF-8 ثم أعد المحاولة."); }
    } else if (/\.xls$/i.test(file.name)) {
      throw new HttpError(415, "صيغة xls القديمة غير مدعومة. احفظ الملف من Excel بصيغة xlsx ثم ارفعه.");
    } else {
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
      catch { throw new HttpError(415, "ترميز ملف CSV ليس UTF-8. احفظه من Excel بصيغة «CSV UTF-8» أو ارفعه بصيغة xlsx."); }
      table = parseCsv(text);
    }
    const commit = form!.get("mode") === "commit";
    const report = await importPurchaseInvoices(table, commit, me.id);
    if (commit && report.imported > 0) await audit(me, "purchase.import", file.name.slice(0, 200), `${report.imported} فاتورة، ${report.newSuppliers.length} مورداً جديداً، تُخطّي ${report.duplicates.length} مكرراً و${report.errors.length} صفاً به خطأ`);
    return NextResponse.json(report);
  } catch (e) { return handleError(e); }
}

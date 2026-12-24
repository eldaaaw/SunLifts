import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { renderPdf } from "@/lib/pdf";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/documents";
import { PART_LABEL, enabledAttachments, isPart } from "@/lib/attachments";
import { contentDisposition, documentFileName } from "@/lib/file-name";
import { loadDocument } from "@/lib/documents";
import type { PdfMode } from "@/lib/types";
import { requireDoc, requirePerm } from "@/lib/auth";
import { requireCompanyIdentity } from "@/lib/company";

export const runtime = "nodejs"; // Puppeteer لا يعمل على Edge

// GET /api/documents/:id/pdf?mode=full|clean&part=contract|commitment|fire|tech|bundle|reports[&inline=1]
// reports = المشاهد والتقرير (المرفقات المفعّلة وحدها) في ملف واحد باسم reports_and_certificates.pdf
// inline=1: يُفتح في المتصفح للعرض بدل التنزيل (زر «عرض» في بطاقة الملفات)
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireDoc((await params).id, "export");
    const { id } = await params;
    const mode = (new URL(req.url).searchParams.get("mode") ?? "full") as PdfMode;
    if (mode !== "full" && mode !== "clean") throw new HttpError(400, "mode غير صالح");
    const part = new URL(req.url).searchParams.get("part") ?? "contract";
    if (!isPart(part)) throw new HttpError(400, "part غير صالح");

    const { rows } = await pool.query(
      `select d.status, d.serial_number, d.doc_type, c.name as client_name, nullif(btrim(d.internal_name), '') as building
         from documents d left join clients c on c.id = d.client_id where d.id=$1`, [id]);
    if (!rows[0]) throw new HttpError(404, "الوثيقة غير موجودة");
    if (rows[0].status === "draft") throw new HttpError(409, "اعتمد الوثيقة أولاً قبل التصدير");

    if (part === "internal") {                       // النسخة الداخلية (بالتكلفة والربح): لعروض الأسعار فقط
      await requirePerm("costs.view");
      if ((await loadDocument(id))?.docType !== "quote") throw new HttpError(404, "النسخة الداخلية لعروض الأسعار فقط");
    } else if (part !== "contract") {                // المرفقات: للعقود فقط، وللمفعَّل منها فقط
      const doc = await loadDocument(id);
      const allowed = enabledAttachments(doc!);
      if (part === "bundle" || part === "reports" ? allowed.length === 0 : !allowed.includes(part)) throw new HttpError(404, "هذا المرفق غير مفعّل في العقد");
    }
    // النسخة الرسمية (الورق الرسمي والتوقيع والختم، ومنها الشهادات والمشاهد) تصدر باسم المنشأة: لا تصدير قبل اكتمال هويتها
    if (mode === "full") await requireCompanyIdentity();
    const pdf = await renderPdf(id, mode, part);
    // الاسم: «اسم العميل - اسم المبنى (إن وُجد) - رقم العقد»، وللمرفقات والنسخ الأخرى وصفها بين قوسين
    const r = rows[0];
    const suffix = part === "contract" ? "" : part === "bundle" ? "-with-attachments" : `-${part}`;   // internal => -internal
    const ascii = part === "reports"
      ? `reports_and_certificates${mode === "clean" ? "-clean" : ""}.pdf`
      : `${r.serial_number}${suffix}${mode === "clean" ? "-clean" : ""}.pdf`;
    const what = part === "contract" ? "" : part === "bundle" ? "مع المرفقات" : part === "reports" ? "المشاهد والتقارير" : PART_LABEL[part];
    const name = documentFileName([r.client_name, r.building, r.serial_number], [what, mode === "clean" ? "محتوى فقط" : ""].filter(Boolean).join("، "));
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(new URL(req.url).searchParams.get("inline") === "1" ? "inline" : "attachment", name, ascii),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return handleError(e);
  }
}

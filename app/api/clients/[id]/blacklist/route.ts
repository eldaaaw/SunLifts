import { NextResponse } from "next/server";
import { BLACKLIST_MAX_FILES, checkBlacklistInput, setClientBlacklist } from "@/lib/clients";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { audit, confirmAdminPassword, requirePerm } from "@/lib/auth";

export const runtime = "nodejs";

// POST /api/clients/:id/blacklist  (multipart: password, blocked=1|0, reason, files[])  => حظر العميل أو رفع حظره
// للمدير فقط، والرقم السري يُتحقق منه هنا مع التنفيذ نفسه (لا تأكيد منفصل يمكن تجاوزه)، ولا يُحفظ أي ملف قبله
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("clients.manage");
    const { id } = await params;
    const form = await req.formData();
    const text = (k: string) => { const v = form.get(k); return typeof v === "string" ? v : ""; };
    const password = text("password"), blocked = text("blocked") === "1";
    if (!password || password.length > 200) throw new HttpError(400, "أدخل الرقم السري");
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length > BLACKLIST_MAX_FILES) throw new HttpError(400, `الحد ${BLACKLIST_MAX_FILES} ملفات`);
    const uploads = await Promise.all(files.map(async (f) => ({ name: f.name, mime: f.type, data: Buffer.from(await f.arrayBuffer()) })));
    // أخطاء الإدخال (السبب، نوع الملف وحجمه) قبل الرقم السري: لا يُسجَّل «تأكيد» لإجراء لن يُنفَّذ
    if (blocked) checkBlacklistInput(text("reason"), uploads);

    const action = blocked ? "client.blacklist" : "client.unblacklist";
    await confirmAdminPassword(me, password, action);
    await setClientBlacklist(id, blocked ? { by: me.id, reason: text("reason"), files: uploads } : null);
    await audit(me, action, id, blocked ? `${files.length} مستند` : undefined);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

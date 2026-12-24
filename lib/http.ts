import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { HttpError } from "./errors";

/** الحماية على مستوى الطلب كله في middleware.ts (تسجيل الدخول بجلسة) والصلاحيات في lib/auth.ts، وخلف Cloudflare Access عند تفعيله. */

export function handleError(e: unknown) {
  if (e instanceof ZodError) return NextResponse.json({ error: "بيانات غير صالحة", issues: e.issues }, { status: 400 });
  if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
  // رسالة الـ Trigger عند محاولة تعديل وثيقة مقفلة
  if (e instanceof Error && /locked/i.test(e.message))
    return NextResponse.json({ error: "الوثيقة مقفلة بعد الاعتماد. أنشئ مراجعة جديدة للتعديل." }, { status: 409 });
  console.error(e);
  return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
}

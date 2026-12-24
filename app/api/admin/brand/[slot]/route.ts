import { NextResponse } from "next/server";
import { audit, confirmOwnPassword, requireUser } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { brandSlotUrl, brandStatus, removeBrandAsset, uploadBrandAsset } from "@/lib/brand-assets";
import { isBrandSlot, SLOT, type BrandSlot } from "@/lib/brand-slots";

export const runtime = "nodejs";

// ملفات هوية المنشأة: لمدير النظام فقط. استبدال أو حذف توقيع أو ختم قائم يتطلب كلمة مرور المدير نفسه (تعتمد الوثائق).
async function guard(params: Promise<{ slot: string }>) {
  const me = await requireUser();
  if (!me.isAdmin) throw new HttpError(403, "ملفات المنشأة لمدير النظام فقط");
  const { slot } = await params;
  if (!isBrandSlot(slot)) throw new HttpError(404, "خانة غير معروفة");
  return { me, slot: slot as BrandSlot };
}
async function confirmIfSensitive(me: Awaited<ReturnType<typeof requireUser>>, slot: BrandSlot, password: unknown) {
  if (SLOT[slot].sensitive && (await brandSlotUrl(slot)))
    await confirmOwnPassword(me, typeof password === "string" ? password : "", `brand.${slot}`);
}

// PUT /api/admin/brand/:slot  multipart: file [+ password]
export async function PUT(req: Request, { params }: { params: Promise<{ slot: string }> }) {
  try {
    const { me, slot } = await guard(params);
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "اختر صورة");
    if (file.size > SLOT[slot].maxBytes) throw new HttpError(400, "حجم الملف كبير جداً");
    await confirmIfSensitive(me, slot, form?.get("password"));
    const s = await uploadBrandAsset(slot, Buffer.from(await file.arrayBuffer()));
    await audit(me, "brand.upload", SLOT[slot].label, `${s.size} بايت`);
    return NextResponse.json({ slots: await brandStatus() });
  } catch (e) { return handleError(e); }
}

// DELETE /api/admin/brand/:slot  body: { password? }
export async function DELETE(req: Request, { params }: { params: Promise<{ slot: string }> }) {
  try {
    const { me, slot } = await guard(params);
    const body = (await req.json().catch(() => ({}))) as { password?: unknown };
    await confirmIfSensitive(me, slot, body.password);
    await removeBrandAsset(slot);
    await audit(me, "brand.remove", SLOT[slot].label);
    return NextResponse.json({ slots: await brandStatus() });
  } catch (e) { return handleError(e); }
}

import { NextResponse } from "next/server";
import { audit, requireUser } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { handleError } from "@/lib/http";
import { deleteInstallation, getInstallation, installationAccess, saveInstallation, withoutCosts } from "@/lib/installations";
import { installationSchema } from "@/lib/installation-types";

async function manager() {
  const me = await requireUser();
  if (!installationAccess(me).manage) throw new HttpError(403, "ليست لديك صلاحية لهذا الإجراء");
  return me;
}

// GET /api/installations/:id  التركيبة بمراحلها وبنودها (لفكّها أصنافاً في عرض السعر). بلا رؤية التكلفة: بلا أسعار التكلفة
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const access = installationAccess(await requireUser());
    if (!access.view) throw new HttpError(403, "ليست لديك صلاحية لهذا الإجراء");
    const it = await getInstallation((await params).id);
    if (!it) throw new HttpError(404, "التركيبة غير موجودة (ربما حُذفت)");
    return NextResponse.json(access.costs ? it : withoutCosts(it));
  } catch (e) { return handleError(e); }
}

// PUT /api/installations/:id  حفظ التركيبة كاملة (المراحل والبنود تُستبدل بما في النموذج)
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await manager();
    const { id } = await params;
    if (!(await getInstallation(id))) throw new HttpError(404, "التركيبة غير موجودة (ربما حُذفت)");
    const d = installationSchema.parse(await req.json());
    await saveInstallation(d, me.id, id);
    await audit(me, "installation.update", d.name);
    return NextResponse.json({ id });
  } catch (e) { return handleError(e); }
}

// DELETE /api/installations/:id
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await manager();
    const { id } = await params;
    if (!(await getInstallation(id))) throw new HttpError(404, "التركيبة غير موجودة (ربما حُذفت)");
    await audit(me, "installation.delete", await deleteInstallation(id));
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

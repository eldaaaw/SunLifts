import { NextResponse } from "next/server";
import { audit, requireUser } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { handleError } from "@/lib/http";
import { installationAccess, listInstallations, saveInstallation, withoutCosts } from "@/lib/installations";
import { installationSchema } from "@/lib/installation-types";

// GET /api/installations  قائمة التركيبات (لـ«إدراج تركيبة جاهزة» في عرض السعر). بلا رؤية التكلفة: سعر البيع وحده
export async function GET() {
  try {
    const access = installationAccess(await requireUser());
    if (!access.view) throw new HttpError(403, "ليست لديك صلاحية لهذا الإجراء");
    const list = await listInstallations();
    return NextResponse.json(access.costs ? list : list.map((it) => withoutCosts(it)));
  } catch (e) { return handleError(e); }
}

// POST /api/installations  تركيبة جديدة في المكتبة (بمراحلها وبنودها)
export async function POST(req: Request) {
  try {
    const me = await requireUser();
    if (!installationAccess(me).add) throw new HttpError(403, "ليست لديك صلاحية لهذا الإجراء");
    const d = installationSchema.parse(await req.json());
    const id = await saveInstallation(d, me.id);
    await audit(me, "installation.create", d.name);
    return NextResponse.json({ id }, { status: 201 });
  } catch (e) { return handleError(e); }
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { getVisit, updateVisit } from "@/lib/visits";

type Context = { params: Promise<{ id: string }> };
export async function GET(_req: Request, { params }: Context) {
  try {
    await requirePerm("visits.view");
    return NextResponse.json(
      await getVisit(
        z
          .string()
          .uuid()
          .parse((await params).id),
      ),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return handleError(e);
  }
}
export async function PATCH(req: Request, { params }: Context) {
  try {
    const me = await requirePerm("visits.manage");
    await requirePerm("visits.view");
    return NextResponse.json(
      await updateVisit(
        z
          .string()
          .uuid()
          .parse((await params).id),
        await req.json(),
        me.id,
      ),
    );
  } catch (e) {
    return handleError(e);
  }
}

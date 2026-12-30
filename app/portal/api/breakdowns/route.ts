import { NextResponse } from "next/server";
import { audit } from "@/lib/auth";
import { portalActor, portalRoute } from "@/lib/portal-auth";
import { createBreakdown } from "@/lib/portal-data";
import { portalBreakdownSchema } from "@/lib/portal-types";

// POST /portal/api/breakdowns  بلاغ عطل لمصعد من المباني الممنوحة
export const POST = (req: Request) => portalRoute(async (me) => {
  const r = await createBreakdown(me, portalBreakdownSchema.parse(await req.json()));
  if (!r.existing) await audit(portalActor(me), "portal.ticket", r.id, `#${r.number}`);
  return NextResponse.json({ number: r.number }, { status: r.existing ? 200 : 201 });
});

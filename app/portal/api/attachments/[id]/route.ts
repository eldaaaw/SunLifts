import { portalRoute } from "@/lib/portal-auth";
import { portalAttachment } from "@/lib/portal-data";

export const runtime = "nodejs";

// GET /portal/api/attachments/:id  صورة أو توقيع من زيارة ممنوحة. بلا تخزين مؤقت: إلغاء الوصول يسري فوراً
export const GET = (_req: Request, { params }: { params: Promise<{ id: string }> }) => portalRoute(async (me) => {
  const f = await portalAttachment(me, (await params).id);
  return new Response(new Uint8Array(f.data), { headers: { "Content-Type": f.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
});

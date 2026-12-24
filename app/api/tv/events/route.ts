import { tvTenant } from "@/lib/tv-board";
import { onTvRefresh } from "@/lib/tv-events";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET /api/tv/events?k=…  اتصال دائم (Server-Sent Events) تستقبل به شاشة المكتب الأوامر الفورية (force-refresh).
// بلا جلسة: رمز الشاشة نفسه كـ /api/tv/board. نبضة كل 25 ثانية فلا يقطع الوسيط الاتصال الصامت، والمتصفح يعيد الاتصال وحده.
export async function GET(req: Request) {
  const tenantId = await tvTenant(new URL(req.url).searchParams.get("k"));
  if (!tenantId) return new Response("رابط الشاشة غير صالح أو تغيّر", { status: 403 });
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = (s: string) => { try { controller.enqueue(enc.encode(s)); } catch { cleanup(); } };
      send("retry: 5000\n\n");
      const off = onTvRefresh(tenantId, (e) => send(`event: force-refresh\ndata: ${JSON.stringify(e)}\n\n`));
      const beat = setInterval(() => send(": ping\n\n"), 25_000);
      cleanup = () => { off(); clearInterval(beat); };
      req.signal.addEventListener("abort", () => { cleanup(); try { controller.close(); } catch { /* أُغلق */ } });
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

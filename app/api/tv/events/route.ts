import { tvTenant } from "@/lib/tv-board";
import { onTvRefresh } from "@/lib/tv-events";
import { isActiveTenant } from "@/lib/tenants";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET /api/tv/events?k=…  اتصال دائم (Server-Sent Events) تستقبل به شاشة المكتب الأوامر الفورية (force-refresh).
// بلا جلسة: رمز الشاشة نفسه كـ /api/tv/board. نبضة كل 25 ثانية فلا يقطع الوسيط الاتصال الصامت، والمتصفح يعيد الاتصال وحده.
// الاتصال طويل: حالة المنشأة تُفحص مع كل نبضة وكل أمر، والموقوفة يُغلق اتصالها (وإعادة الاتصال تُرد 403 كالرمز الخاطئ).
export async function GET(req: Request) {
  const tenantId = await tvTenant(new URL(req.url).searchParams.get("k"));
  if (!tenantId) return new Response("رابط الشاشة غير صالح أو تغيّر", { status: 403 });
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const close = () => { if (closed) return; closed = true; cleanup(); try { controller.close(); } catch { /* أُغلق */ } };
      const send = (s: string) => { try { controller.enqueue(enc.encode(s)); } catch { cleanup(); } };
      // يرسل s إن بقيت المنشأة نشطة، وإلا يُنهي الاتصال (تعذّر الفحص لا يقطعه: يُعاد في النبضة التالية)
      const sendIfActive = (s: string) => void isActiveTenant(tenantId).then((ok) => (ok ? send(s) : close()), () => send(s));
      send("retry: 5000\n\n");
      const off = onTvRefresh(tenantId, (e) => sendIfActive(`event: force-refresh\ndata: ${JSON.stringify(e)}\n\n`));
      const beat = setInterval(() => sendIfActive(": ping\n\n"), 25_000);
      cleanup = () => { off(); clearInterval(beat); };
      req.signal.addEventListener("abort", close);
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

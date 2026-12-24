// سيرفر الإنتاج: Next نفسه، بعد تصحيح ترويسات عنوان العميل (npm start => node server.mjs).
// Next لا يتيح عنوان المقبس للمسارات، ويقبل x-forwarded-for كما يرسله العميل؛ لذلك يحدد هذا الملف العنوان من المقبس
// قبل أن يرى Next الطلب (lib/client-ip-core.mjs). يمرّ كل شيء آخر إلى Next كما هو: البث (SSE لشاشة التلفاز)،
// والـ upgrade (WebSocket)، وطلبات Puppeteer الداخلية إلى 127.0.0.1 لتوليد PDF.
//
// الإعداد: PORT (أو -p)، والعنوان -H (افتراضياً كل الواجهات)، وTRUSTED_PROXIES (فارغ = لا وسيط موثوق؛
// في docker-compose = عنوان حاوية cloudflared الثابت فقط، فلا يُقبل CF-Connecting-IP إلا منها).
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseTrustedProxies, prepareRequest, SHIM_ENV } from "./lib/client-ip-core.mjs";

// مثل أمر next start: الإنتاج افتراضياً (lib/secrets.ts وغيره يعتمد عليه)
process.env.NODE_ENV ||= "production";

const arg = (short, long) => {
  const i = process.argv.findIndex((a) => a === short || a === long);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const port = Number(arg("-p", "--port") ?? process.env.PORT ?? 3000);
const hostname = arg("-H", "--hostname");          // بلا قيمة: كل الواجهات (IPv6 وIPv4) كما في next start
if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(`invalid port: ${port}`);

const trusted = parseTrustedProxies(process.env.TRUSTED_PROXIES);
// رمز عشوائي لكل تشغيل: التطبيق يقبل x-elev-client-ip فقط مع هذا الرمز (lib/client-ip.ts). لا يُطبع ولا يُخزَّن
const token = randomBytes(32).toString("hex");
process.env[SHIM_ENV] = token;
// Puppeteer يفتح التطبيق على المنفذ نفسه (lib/pdf.ts)
process.env.PORT = String(port);

const { default: next } = await import("next");
const app = next({ dev: false, dir: fileURLToPath(new URL(".", import.meta.url)), hostname: hostname ?? "localhost", port });
const handle = app.getRequestHandler();
await app.prepare();
const upgrade = app.getUpgradeHandler();

const server = createServer((req, res) => {
  prepareRequest(req, { trusted, token });
  handle(req, res).catch((err) => {
    console.error("[server] request failed", err);
    if (!res.headersSent) { res.statusCode = 500; res.end("Internal Server Error"); } else res.destroy();
  });
});
// المقابس بعد upgrade تخرج من متابعة سيرفر HTTP (closeAllConnections لا يراها)، وما لا يعالجه Next منها يبقى مفتوحاً،
// فنتابعها بأنفسنا لنغلقها عند الإيقاف
const upgraded = new Set();
server.on("upgrade", (req, socket, head) => {
  upgraded.add(socket);
  socket.once("close", () => upgraded.delete(socket));
  prepareRequest(req, { trusted, token });
  upgrade(req, socket, head).catch((err) => { console.error("[server] upgrade failed", err); socket.destroy(); });
});

server.listen(port, hostname, () => {
  const where = hostname ?? "0.0.0.0";
  console.log(`▲ Ready on http://${where}:${port} (client IP from: ${trusted.entries.length ? `socket, or headers from ${trusted.entries.join(", ")}` : "socket only"})`);
});

// الإيقاف (docker stop يرسل SIGTERM ثم يقتل بعد 10 ثوانٍ): لا اتصالات جديدة، ومهلة 3 ثوانٍ للطلبات الجارية،
// ثم تُغلق الاتصالات الباقية (بث SSE لشاشة التلفاز؛ المتصفح يعيد الاتصال وحده)، والخروج قسراً بعد 8 ثوانٍ قبل القتل.
let closing = false;
for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => {
    if (closing) return;
    closing = true;
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    setTimeout(() => { server.closeAllConnections(); for (const s of upgraded) s.destroy(); }, 3_000).unref();
    setTimeout(() => process.exit(0), 8_000).unref();
  });
}

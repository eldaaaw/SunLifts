// عنوان العميل الموثوق (JavaScript عادي: يستورده server.mjs قبل Next، وlib/client-ip.ts داخل التطبيق، والاختبارات).
//
// لماذا هنا لا داخل Next: Next 16 يضع x-forwarded-for = عنوان المقبس فقط «إن لم يرسله العميل» (base-server.js: ??=)،
// ولا يتيح عنوان المقبس للمسارات. فالعميل كان يختار عنوانه بنفسه. server.mjs يصحّح الترويسات قبل أن يراها Next:
//  - العنوان = عنوان المقبس، إلا إن كان المقبس وسيطاً موثوقاً (TRUSTED_PROXIES): فيؤخذ CF-Connecting-IP،
//    وإلا أقصى عنوان من اليمين في X-Forwarded-For ليس وسيطاً موثوقاً.
//  - تُحذف كل ترويسات التوجيه الواردة من غير الوسيط الموثوق، ثم يُكتب x-forwarded-for وx-forwarded-proto الصحيحان،
//    وx-elev-client-ip مع x-elev-shim (رمز عشوائي لكل تشغيل) فلا يمكن لطلب خارجي انتحالهما.
import { BlockList, isIP } from "node:net";

export const CLIENT_IP_HEADER = "x-elev-client-ip";
export const SHIM_HEADER = "x-elev-shim";
/** متغير البيئة الذي يضع فيه server.mjs رمز التشغيل (يقرؤه التطبيق في العملية نفسها) */
export const SHIM_ENV = "ELEV_SHIM_TOKEN";

/** ترويسات لا تُقبل إلا من وسيط موثوق، وترويساتنا الداخلية (تُحذف من كل طلب وارد ثم تُكتب من جديد) */
const UNTRUSTED_HEADERS = [
  "x-forwarded-for", "x-forwarded-proto", "x-forwarded-host", "x-forwarded-port", "forwarded",
  "x-real-ip", "cf-connecting-ip", "true-client-ip", "x-client-ip", "x-cluster-client-ip", "fastly-client-ip",
];
const INTERNAL_HEADERS = [CLIENT_IP_HEADER, SHIM_HEADER];

/** "::ffff:1.2.3.4" => "1.2.3.4"، ويحذف معرّف النطاق (fe80::1%eth0) والأقواس. "" إن لم يكن عنواناً صالحاً */
export function normalizeIp(raw) {
  if (typeof raw !== "string") return "";
  let v = raw.trim().toLowerCase();
  if (v.startsWith("[") && v.includes("]")) v = v.slice(1, v.indexOf("]"));   // [::1]:443
  const pct = v.indexOf("%");
  if (pct > 0) v = v.slice(0, pct);
  if (v.startsWith("::ffff:") && isIP(v.slice(7)) === 4) v = v.slice(7);
  if (isIP(v) === 0 && /^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(v)) v = v.slice(0, v.lastIndexOf(":"));   // 1.2.3.4:5678
  return isIP(v) ? v : "";
}

/**
 * TRUSTED_PROXIES: عناوين أو نطاقات CIDR مفصولة بفواصل أو مسافات (فارغ = لا وسيط موثوق: كل الترويسات تُتجاهل).
 * قيمة غير صالحة ترمي خطأً عند التشغيل، فلا يعمل السيرفر بإعداد ثقة لم يُقصد.
 */
export function parseTrustedProxies(raw) {
  const list = new BlockList();
  const entries = [];
  for (const item of String(raw ?? "").split(/[\s,]+/).filter(Boolean)) {
    const [addr, prefixRaw, extra] = item.split("/");
    const ip = normalizeIp(addr);
    const family = isIP(ip);
    const max = family === 6 ? 128 : 32;
    const prefix = prefixRaw === undefined ? max : Number(prefixRaw);
    if (!family || extra !== undefined || !Number.isInteger(prefix) || prefix < 0 || prefix > max || (prefixRaw !== undefined && !/^\d+$/.test(prefixRaw)))
      throw new Error(`TRUSTED_PROXIES: invalid entry "${item}" (expected an IP or CIDR such as 172.31.250.2 or 10.0.0.0/8)`);
    list.addSubnet(ip, prefix, family === 6 ? "ipv6" : "ipv4");
    entries.push(`${ip}/${prefix}`);
  }
  return { entries, has: (ip) => { const n = normalizeIp(ip); return !!n && list.check(n, isIP(n) === 6 ? "ipv6" : "ipv4"); } };
}

const first = (v) => (Array.isArray(v) ? v[0] : v);

/**
 * يحدد عنوان العميل وبروتوكوله من عنوان المقبس والترويسات وقائمة الوسطاء الموثوقين.
 * proxied = جاء عبر وسيط موثوق (فقُبلت ترويساته).
 */
export function resolveClient({ peer, headers, trusted, encrypted = false }) {
  const peerIp = normalizeIp(peer) || "0.0.0.0";
  const socketProto = encrypted ? "https" : "http";
  if (!trusted.has(peerIp)) return { ip: peerIp, proto: socketProto, proxied: false };

  let ip = normalizeIp(first(headers["cf-connecting-ip"]));
  if (!ip) {
    // أقصى اليمين أولاً: كل وسيط يُلحق عنوان من أرسل إليه، فأول عنوان غير موثوق من اليمين هو آخر ما لا نتحكم فيه
    const hops = String(first(headers["x-forwarded-for"]) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    for (let i = hops.length - 1; i >= 0; i--) {
      const hop = normalizeIp(hops[i]);
      if (!hop) break;                       // قيمة تالفة: لا نثق بما قبلها
      if (!trusted.has(hop)) { ip = hop; break; }
    }
  }
  const fwdProto = String(first(headers["x-forwarded-proto"]) ?? "").split(",")[0].trim().toLowerCase();
  return { ip: ip || peerIp, proto: fwdProto === "https" || fwdProto === "http" ? fwdProto : socketProto, proxied: true };
}

/** يحذف ترويسة من req.headers ومن req.rawHeaders معاً (Next يقرأ الأولى، وبعض المكتبات الثانية) */
function dropHeaders(req, names) {
  for (const n of names) delete req.headers[n];
  if (Array.isArray(req.rawHeaders)) {
    const out = [];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      if (!names.includes(String(req.rawHeaders[i]).toLowerCase())) out.push(req.rawHeaders[i], req.rawHeaders[i + 1]);
    }
    req.rawHeaders.length = 0;
    req.rawHeaders.push(...out);
  }
}
function setHeader(req, name, value) {
  req.headers[name] = value;
  if (Array.isArray(req.rawHeaders)) req.rawHeaders.push(name, value);
}

/**
 * يُطبَّق على كل طلب (وكل upgrade) قبل Next. يحذف ترويستينا الداخليتين دائماً، وترويسات التوجيه إلا من وسيط موثوق
 * (ويبقي منه x-forwarded-host)، ثم يكتب القيم الصحيحة ورمز التشغيل.
 */
export function prepareRequest(req, { trusted, token }) {
  const client = resolveClient({ peer: req.socket?.remoteAddress, headers: req.headers, trusted, encrypted: !!req.socket?.encrypted });
  const keepHost = client.proxied ? first(req.headers["x-forwarded-host"]) : undefined;
  dropHeaders(req, [...UNTRUSTED_HEADERS, ...INTERNAL_HEADERS]);
  setHeader(req, "x-forwarded-for", client.ip);
  setHeader(req, "x-forwarded-proto", client.proto);
  if (keepHost) setHeader(req, "x-forwarded-host", keepHost);
  setHeader(req, CLIENT_IP_HEADER, client.ip);
  setHeader(req, SHIM_HEADER, token);
  return client;
}

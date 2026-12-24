import { createHash } from "node:crypto";
import { HttpError } from "./errors";
import { EMPTY_SHA256, amzDate, encodePath, sha256hex, signV4 } from "./sigv4";
import type { StorageDriver, StoredBlob, StoredFile } from "./storage";

/**
 * مشغّل S3/R2 للتخزين (STORAGE_DRIVER=s3): PUT/GET/HEAD/DELETE موقَّعة بـ SigV4 (lib/sigv4.ts) عبر fetch، بلا @aws-sdk.
 *  - المفتاح الفعلي: ${S3_PREFIX}default/<المفتاح المنطقي>؛ عند تعدد المستأجرين يصير <المستأجر>/<المفتاح> في دالة واحدة (physicalKey).
 *  - بصمة المحتوى موقَّعة (x-amz-content-sha256)، ويُطلب من المخزن التحقق منها (x-amz-checksum-sha256)، وتُحفظ في x-amz-meta-sha256.
 *  - مهلة لكل محاولة، وإعادة مع تباطؤ متزايد عند أخطاء الشبكة و5xx و429. بيانات الاعتماد لا تظهر في أي رسالة.
 */
export type S3Config = {
  endpoint: URL; bucket: string; region: string; accessKeyId: string; secretAccessKey: string;
  prefix: string; pathStyle: boolean; timeoutMs: number; retries: number;
};

const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const PREFIX = /^([a-z0-9][a-z0-9._-]*\/)*$/;
const localHost = (h: string) => h === "localhost" || h === "127.0.0.1" || h === "[::1]";

/** يقرأ إعدادات S3 من البيئة ويعيد المشكلات (بلا قيم سرية في الرسائل) */
export function s3ConfigFromEnv(env: NodeJS.ProcessEnv = process.env): { config: S3Config | null; problems: string[] } {
  const problems: string[] = [];
  const v = (k: string) => (env[k] ?? "").trim();
  let endpoint: URL | null = null;
  if (!v("S3_ENDPOINT")) problems.push("S3_ENDPOINT is not set");
  else {
    try {
      endpoint = new URL(v("S3_ENDPOINT"));
      if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && localHost(endpoint.hostname)))
        problems.push("S3_ENDPOINT must be https:// (http:// only for localhost)");
      if (endpoint.pathname !== "/" || endpoint.search || endpoint.username) problems.push("S3_ENDPOINT must be a bare origin (no path, query or credentials)");
    } catch { problems.push("S3_ENDPOINT is not a valid URL"); }
  }
  if (!BUCKET.test(v("S3_BUCKET"))) problems.push("S3_BUCKET is missing or not a valid bucket name");
  if (!v("S3_ACCESS_KEY_ID")) problems.push("S3_ACCESS_KEY_ID is not set");
  if (!v("S3_SECRET_ACCESS_KEY")) problems.push("S3_SECRET_ACCESS_KEY is not set");
  const prefix = v("S3_PREFIX");
  if (!PREFIX.test(prefix)) problems.push("S3_PREFIX must be empty or lowercase path segments ending with /");
  const region = v("S3_REGION") || "auto";
  if (!/^[a-z0-9-]{2,32}$/.test(region)) problems.push("S3_REGION is not valid");
  const timeoutMs = Number(v("S3_TIMEOUT_MS") || 10_000);
  if (problems.length || !endpoint) return { config: null, problems };
  return {
    config: {
      endpoint, bucket: v("S3_BUCKET"), region, accessKeyId: v("S3_ACCESS_KEY_ID"), secretAccessKey: v("S3_SECRET_ACCESS_KEY"),
      prefix, pathStyle: v("S3_FORCE_PATH_STYLE") !== "false", timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 10_000,
      retries: Math.min(5, Math.max(0, Number(v("S3_RETRIES") || 2))),
    },
    problems: [],
  };
}

/** المفتاح الفعلي في المخزن. tenant ثابت «default» الآن؛ يُمرَّر صراحةً عند تعدد المستأجرين (لا من سياق الطلب) */
export const physicalKey = (cfg: Pick<S3Config, "prefix">, logical: string, tenant = "default") => `${cfg.prefix}${tenant}/${logical}`;
/** مفتاح فحص الاتصال: خارج مساحة المستأجرين، ولا يُكتب أبداً (404 يكفي دليلاً على صحة الاعتماد والوصول) */
export const probeKey = (cfg: Pick<S3Config, "prefix">) => `${cfg.prefix}__healthcheck__`;

const unavailable = (what: string, status?: number) =>
  new HttpError(503, `تعذّر الوصول إلى مخزن الملفات (${what}${status ? ` ${status}` : ""}). حاول بعد قليل.`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function s3Driver(cfg: S3Config): StorageDriver & { probe(): Promise<void> } {
  const urlFor = (key: string) => {
    const path = cfg.pathStyle ? `/${cfg.bucket}/${encodePath(key)}` : `/${encodePath(key)}`;
    const host = cfg.pathStyle ? cfg.endpoint.host : `${cfg.bucket}.${cfg.endpoint.host}`;
    return { url: `${cfg.endpoint.protocol}//${host}${path}`, host, path };
  };

  async function send(method: string, key: string, opts: { body?: Buffer; headers?: Record<string, string>; payloadHash?: string } = {}): Promise<Response> {
    const { url, host, path } = urlFor(key);
    let lastErr: unknown = null;
    for (let attempt = 0; attempt <= cfg.retries; attempt++) {
      if (attempt) await sleep(Math.min(2000, 150 * 2 ** attempt) + Math.floor(Math.random() * 100));
      // يُعاد التوقيع لكل محاولة (x-amz-date يتغير)
      const headers: Record<string, string> = {
        host, "x-amz-date": amzDate(new Date()), "x-amz-content-sha256": opts.payloadHash ?? EMPTY_SHA256, ...(opts.headers ?? {}),
      };
      const { authorization } = signV4({ method, path, headers, region: cfg.region, service: "s3", accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey });
      const { host: _host, ...sendHeaders } = headers;   // fetch يضبط Host من الرابط نفسه
      void _host;
      try {
        const res = await fetch(url, { method, headers: { ...sendHeaders, authorization }, body: opts.body ? new Uint8Array(opts.body) : undefined,
          signal: AbortSignal.timeout(cfg.timeoutMs) });
        if (res.status >= 500 || res.status === 429) { lastErr = res.status; await res.arrayBuffer().catch(() => null); continue; }
        return res;
      } catch (e) { lastErr = e; }
    }
    throw unavailable(`${method}`, typeof lastErr === "number" ? lastErr : undefined);
  }
  const fail = async (res: Response, op: string): Promise<never> => {
    await res.arrayBuffer().catch(() => null);
    throw unavailable(op, res.status);
  };
  const meta = (key: string, res: Response, size: number): StoredFile => ({
    key, mime: res.headers.get("content-type") ?? "application/octet-stream", size,
    sha256: (res.headers.get("x-amz-meta-sha256") ?? "").toLowerCase(),
    createdAt: new Date(res.headers.get("last-modified") ?? Date.now()).toISOString(),
  });

  return {
    async put(key, mime, data) {
      const hex = sha256hex(data);
      const res = await send("PUT", physicalKey(cfg, key), { body: data, payloadHash: hex, headers: {
        "content-type": mime, "x-amz-checksum-sha256": createHash("sha256").update(data).digest("base64"), "x-amz-meta-sha256": hex,
      } });
      if (!res.ok) await fail(res, "PUT");
      await res.arrayBuffer().catch(() => null);
      return { key, mime, size: data.length, sha256: hex, createdAt: new Date().toISOString() };
    },
    async get(key): Promise<StoredBlob | null> {
      const res = await send("GET", physicalKey(cfg, key));
      if (res.status === 404) { await res.arrayBuffer().catch(() => null); return null; }
      if (!res.ok) await fail(res, "GET");
      const data = Buffer.from(await res.arrayBuffer());
      const m = meta(key, res, data.length);
      return { ...m, sha256: m.sha256 || sha256hex(data), data };
    },
    async head(key) {
      const res = await send("HEAD", physicalKey(cfg, key));
      if (res.status === 404) return null;
      if (!res.ok) await fail(res, "HEAD");
      return meta(key, res, Number(res.headers.get("content-length") ?? 0));
    },
    async delete(key) {
      const res = await send("DELETE", physicalKey(cfg, key));
      await res.arrayBuffer().catch(() => null);
      if (!res.ok && res.status !== 404) throw unavailable("DELETE", res.status);
    },
    /** فحص حي اختياري: HEAD على مفتاح لا يُكتب؛ 200 أو 404 = اعتماد سليم ووصول (يعمل مع رموز R2 المحصورة في الكائنات) */
    async probe() {
      const res = await send("HEAD", probeKey(cfg));
      if (res.status !== 200 && res.status !== 404) throw unavailable("HEAD", res.status);
    },
  };
}

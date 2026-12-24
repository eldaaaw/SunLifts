import { createHash, createHmac } from "node:crypto";

/**
 * توقيع AWS Signature Version 4 لطلبات S3 (يعمل مع Cloudflare R2 وMinIO وAWS) بـ Node crypto فقط، بلا @aws-sdk.
 * يُختبر على مثال AWS المنشور (GET Object في توثيق S3) في tests/storage.test.ts.
 * المرجع: https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
 */
export const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
export const sha256hex = (d: string | Buffer) => createHash("sha256").update(d).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data, "utf8").digest();

/** ترميز RFC 3986: كل ما عدا A-Z a-z 0-9 - _ . ~ (encodeURIComponent يترك ! ' ( ) * فنرمّزها) */
export const encodeRfc3986 = (s: string) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
/** مسار S3: كل مقطع مرمَّز مرة واحدة، والشرطات المائلة كما هي */
export const encodePath = (path: string) => path.split("/").map(encodeRfc3986).join("/");
/** 2013-05-24T00:00:00.000Z => 20130524T000000Z */
export const amzDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export type SignInput = {
  method: string;
  /** المسار مرمَّزاً كما يُرسل (يبدأ بـ /) */
  path: string;
  query?: Record<string, string>;
  /** بأسماء صغيرة؛ يجب أن تشمل host وx-amz-date وx-amz-content-sha256. كلها تُوقَّع */
  headers: Record<string, string>;
  region: string; service: string; accessKeyId: string; secretAccessKey: string;
};

export function signV4(i: SignInput) {
  const date = i.headers["x-amz-date"], payload = i.headers["x-amz-content-sha256"];
  if (!date || !payload || !i.headers.host) throw new Error("signV4: host وx-amz-date وx-amz-content-sha256 مطلوبة");
  const day = date.slice(0, 8);
  const names = Object.keys(i.headers).map((n) => n.toLowerCase()).sort();
  const value = (n: string) => String(i.headers[n]).trim().replace(/\s+/g, " ");
  const canonicalHeaders = names.map((n) => `${n}:${value(n)}\n`).join("");
  const signedHeaders = names.join(";");
  const canonicalQuery = Object.keys(i.query ?? {}).sort()
    .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(i.query![k])}`).join("&");
  const canonicalRequest = [i.method.toUpperCase(), i.path, canonicalQuery, canonicalHeaders, signedHeaders, payload].join("\n");
  const scope = `${day}/${i.region}/${i.service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", date, scope, sha256hex(canonicalRequest)].join("\n");
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${i.secretAccessKey}`, day), i.region), i.service), "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");
  return {
    authorization: `AWS4-HMAC-SHA256 Credential=${i.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    signature, canonicalRequest, stringToSign,
  };
}

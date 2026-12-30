/** عنوان الموقع العام لروابط المشاركة: PUBLIC_BASE_URL إن وُجد، وإلا من ترويسات الطلب (Cloudflare Tunnel) */
export function publicBaseUrl(req: Request): string {
  const env = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  if (env) return env;
  const h = req.headers, host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  return `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`;
}

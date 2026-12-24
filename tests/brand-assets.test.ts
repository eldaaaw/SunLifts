import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Pool } from "pg";
import { imageInfo, sniffImage } from "../lib/image-check";
import { BRAND_SLOTS, slotSource } from "../lib/brand-slots";
import { isPhotoFile } from "../lib/upload-check";

// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.BRAND_TEST_DATABASE_URL;
if (!url || !/^elevator_brand_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set BRAND_TEST_DATABASE_URL to a dedicated elevator_brand_test_* database; its schema will be reset.");
process.env.DATABASE_URL = url;

let db: typeof import("../lib/db");
let storage: typeof import("../lib/storage");
let brand: typeof import("../lib/brand-assets");
let company: typeof import("../lib/company");
const setup = new Pool({ connectionString: url });
setup.on("connect", (c) => { c.on("notice", () => {}); });
const q = (sql: string, p: unknown[] = []) => db.pool.query(sql, p);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
let freshRow: Record<string, unknown>;

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  freshRow = (await setup.query(`select logo_url, logo_header_url, letterhead_url, signature_url, stamp_url, tech_signature_url, icon_url from company_settings`)).rows[0];
  db = await import("../lib/db");
  storage = await import("../lib/storage");   // dynamic: lib/db reads DATABASE_URL when first imported
  brand = await import("../lib/brand-assets");
  company = await import("../lib/company");
});
after(async () => { await setup.end(); await db?.pool.end(); });

/* ---------- synthetic image headers (only the header is parsed; nothing is decoded) ---------- */
const be32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const png = (w: number, h: number) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), be32(13), Buffer.from("IHDR"), be32(w), be32(h),
  Buffer.from([8, 6, 0, 0, 0]), Buffer.alloc(4), be32(0), Buffer.from("IEND"), Buffer.alloc(4)]);
const jpeg = (w: number, h: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from("JFIF\0"), Buffer.alloc(9),
  Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 0xff, w >> 8, w & 0xff, 0x03]), Buffer.alloc(9), Buffer.from([0xff, 0xd9])]);
const riff = (chunk: string, body: Buffer) => Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.from(chunk), Buffer.alloc(4), body]);
const webpX = (w: number, h: number) => { const b = Buffer.alloc(10); b.writeUIntLE(w - 1, 4, 3); b.writeUIntLE(h - 1, 7, 3); return riff("VP8X", b); };
const webpLossy = (w: number, h: number) => { const b = Buffer.alloc(10); b.set([0x9d, 0x01, 0x2a], 3); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8); return riff("VP8 ", b); };
const webpLossless = (w: number, h: number) => {
  const v = (w - 1) | ((h - 1) << 14); const b = Buffer.alloc(5); b[0] = 0x2f; b.writeUInt32LE(v >>> 0, 1); return riff("VP8L", b);
};

// Neutral sample images (tests/fixtures): no company's real logo, letterhead, signature or stamp is in the repo.
const FIX = { letterhead: "tests/fixtures/sample-letterhead.jpg", logo: "tests/fixtures/sample-logo.png", icon: "tests/fixtures/sample-icon.webp" };

test("image headers: real files (JPEG, PNG, lossy WebP) and synthetic JPEG/PNG/WebP (VP8X, VP8, VP8L); SVG and junk are not images", () => {
  const real: [string, number, number, string][] = [
    [FIX.letterhead, 620, 877, "image/jpeg"], [FIX.logo, 400, 160, "image/png"], [FIX.icon, 256, 256, "image/webp"], ["public/app-icon.png", 512, 512, "image/png"],
  ];
  for (const [f, w, h, mime] of real) assert.deepEqual(imageInfo(readFileSync(f)), { mime, width: w, height: h }, f);
  assert.deepEqual(imageInfo(jpeg(800, 600)), { mime: "image/jpeg", width: 800, height: 600 });
  assert.deepEqual(imageInfo(png(300, 200)), { mime: "image/png", width: 300, height: 200 });
  assert.deepEqual(imageInfo(webpX(640, 480)), { mime: "image/webp", width: 640, height: 480 });
  assert.deepEqual(imageInfo(webpLossy(320, 240)), { mime: "image/webp", width: 320, height: 240 });
  assert.deepEqual(imageInfo(webpLossless(1000, 700)), { mime: "image/webp", width: 1000, height: 700 });
  assert.equal(imageInfo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), null);
  assert.equal(sniffImage(Buffer.from("GIF89a")), null);
  assert.equal(imageInfo(Buffer.from([0xff, 0xd8, 0xff])), null, "truncated JPEG has no size");
});

test("slot validation: SVG rejected everywhere; byte, dimension (decompression bomb) and shape caps; letterhead JPEG/PNG only", () => {
  const bad = (slot: (typeof BRAND_SLOTS)[number], data: Buffer, re: RegExp) =>
    assert.throws(() => brand.checkBrandImage(slot, data), (e: { status?: number; message?: string }) => e.status === 400 && re.test(e.message ?? ""), `${slot}: ${re}`);
  for (const slot of BRAND_SLOTS) bad(slot, Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), /SVG/);
  bad("logo", png(50_000, 50_000), /كبيرة جداً/);                     // a few hundred bytes claiming 2.5 gigapixels
  bad("logo", Buffer.concat([png(400, 200), Buffer.alloc(1024 * 1024)]), /حجم الملف/);
  bad("letterhead", webpX(1654, 2339), /JPG أو PNG/);
  bad("letterhead", jpeg(2339, 1654), /عمودية/);
  bad("icon", png(512, 300), /مربعة/);
  bad("signature", png(8, 8), /صغيرة/);
  bad("stamp", Buffer.alloc(0), /فارغ/);
  assert.equal(brand.checkBrandImage("letterhead", readFileSync(FIX.letterhead)).mime, "image/jpeg");
  assert.equal(brand.checkBrandImage("icon", readFileSync(FIX.icon)).mime, "image/webp");
  assert.equal(brand.checkBrandImage("icon", webpLossless(256, 256)).mime, "image/webp");
});

test("storage keys are strict and tenant-prefix friendly; the table enforces the same rule", async () => {
  const { isValidKey, storageKey } = storage;
  for (const ok of ["brand/logo", "t/acme-1/brand/logo", "a.b_c-d/e"]) assert.ok(isValidKey(ok), ok);
  for (const bad of ["", "../etc/passwd", "brand/../x", "/brand/logo", "brand//logo", "Brand/Logo", "brand/logo/", "a".repeat(256), "brand/ logo"])
    assert.ok(!isValidKey(bad), JSON.stringify(bad));
  assert.throws(() => storageKey("brand", "../x"), { status: 400 });
  await assert.rejects(q(`insert into stored_files (key, mime, size, sha256, data) values ('a/../b', 'image/png', 1, $1, '\\x00')`, ["0".repeat(64)]));
  await assert.rejects(q(`insert into stored_files (key, mime, size, sha256, data) values ('a/b', 'image/png', 5, $1, '\\x00')`, ["0".repeat(64)]), "size must match the data");
});

test("storage round-trip: put/head/get/overwrite/delete with sha256; unknown driver fails loudly", async () => {
  const a = Buffer.from("first"), b = Buffer.from("second!");
  const put = await storage.storage.put("test/one", "image/png", a);
  assert.deepEqual([put.size, put.sha256], [5, sha(a)]);
  assert.equal((await storage.storage.get("test/one"))!.data.toString(), "first");
  await storage.storage.put("test/one", "image/jpeg", b);
  const h = (await storage.storage.head("test/one"))!;
  assert.deepEqual([h.mime, h.size, h.sha256], ["image/jpeg", 7, sha(b)]);
  await storage.storage.delete("test/one");
  await storage.storage.delete("test/one");   // idempotent
  assert.equal(await storage.storage.get("test/one"), null);
  assert.equal(await storage.storage.get("../escape"), null);
  process.env.STORAGE_DRIVER = "ftp";
  try { await assert.rejects(storage.storage.head("test/one"), /غير مدعوم/); } finally { delete process.env.STORAGE_DRIVER; }
});

test("upload sets a versioned /api/brand URL; remove clears it; nothing else counts as a brand asset", async () => {
  const icon = readFileSync("public/app-icon.png");
  const s = await brand.uploadBrandAsset("icon", icon);
  assert.equal(s.url, `/api/brand/icon?v=${sha(icon).slice(0, 12)}`);
  assert.equal((await q(`select icon_url from company_settings`)).rows[0].icon_url, s.url);
  assert.equal(slotSource(s.url), "uploaded");
  assert.equal(slotSource("/brand/logo.png"), "none", "a static repo path is not a brand asset");
  assert.equal(slotSource("https://example.com/logo.png"), "none");
  assert.equal(slotSource(null), "none");
  await brand.removeBrandAsset("icon");
  assert.equal((await q(`select icon_url from company_settings`)).rows[0].icon_url, null);
  assert.equal(await brand.readBrandAsset("icon"), null);
  const st = await brand.brandStatus();
  assert.deepEqual(st.map((x) => x.slot), [...BRAND_SLOTS]);
});

test("063 keeps only uploaded assets: static paths, external URLs and mismatched slots are cleared", async () => {
  const logo = await brand.uploadBrandAsset("logo", readFileSync(FIX.logo));
  await q(`update company_settings set logo_header_url = '/brand/logo-header.png', letterhead_url = 'https://evil.example/lh.jpg',
             signature_url = '/api/brand/stamp?v=abc', stamp_url = '/api/brand/stamp?v=0123456789ab', tech_signature_url = '', icon_url = '/brand/icon.png' where id = 1`);
  await q(readFileSync("db/migrations/063_brand_urls_uploaded_only.sql", "utf8"));
  const r = (await q(`select logo_url, logo_header_url, letterhead_url, signature_url, stamp_url, tech_signature_url, icon_url from company_settings`)).rows[0];
  assert.deepEqual(r, { logo_url: logo.url, logo_header_url: null, letterhead_url: null, signature_url: null, stamp_url: "/api/brand/stamp?v=0123456789ab",
    tech_signature_url: null, icon_url: null });
  await q(readFileSync("db/migrations/063_brand_urls_uploaded_only.sql", "utf8"));
  assert.equal((await q(`select logo_url from company_settings`)).rows[0].logo_url, logo.url, "re-running keeps uploaded assets");
  await brand.removeBrandAsset("logo");
  await q(`update company_settings set stamp_url = null`);
});

test("fresh install: no brand asset is set, so the UI shows the name and the neutral app icon", async () => {
  assert.equal(Object.keys(freshRow).length, 7);
  assert.ok(Object.values(freshRow).every((v) => v === null), JSON.stringify(freshRow));
  assert.equal((await company.companyBrand()).iconUrl, null);
});

test("serving: public slots need no session, private slots are gated by the middleware; responses are inert images", async () => {
  const { middleware } = await import("../middleware");
  const { NextRequest } = await import("next/server");
  const gate = async (path: string) => (await middleware(new NextRequest(`http://app.local${path}`))).status;
  for (const p of ["/api/brand/logo", "/api/brand/logo_header", "/api/brand/icon", "/app-icon.png"]) assert.equal(await gate(p), 200, p);
  for (const p of ["/api/brand/letterhead", "/api/brand/signature", "/api/brand/stamp", "/api/brand/tech_signature"]) assert.equal(await gate(p), 401, p);

  const logo = readFileSync(FIX.logo);
  const s = await brand.uploadBrandAsset("logo", logo);
  const { GET } = await import("../app/api/brand/[slot]/route");
  const res = await GET(new Request(`http://app.local${s.url}`), { params: Promise.resolve({ slot: "logo" }) });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.match(res.headers.get("content-security-policy") ?? "", /default-src 'none'; sandbox/);
  assert.match(res.headers.get("cache-control") ?? "", /^public, max-age=31536000, immutable$/);
  assert.equal(Buffer.from(await res.arrayBuffer()).equals(logo), true);
  const { internalKey } = await import("../lib/session-cookie");
  await brand.uploadBrandAsset("signature", readFileSync(FIX.logo));
  const priv = await GET(new Request("http://app.local/api/brand/signature", { headers: { "x-internal-key": await internalKey() } }), { params: Promise.resolve({ slot: "signature" }) });
  assert.equal(priv.status, 200, "the PDF renderer reads private slots with the internal key");
  assert.match(priv.headers.get("cache-control") ?? "", /^private, no-cache$/);
  const nope = await GET(new Request("http://app.local/api/brand/nope"), { params: Promise.resolve({ slot: "nope" }) });
  assert.equal(nope.status, 404);
});

test("inspection photos: the content must match the declared type", async () => {
  const p = png(800, 600), j = jpeg(800, 600);
  assert.ok(isPhotoFile("image/png", p) && isPhotoFile("image/jpeg", j));
  assert.ok(!isPhotoFile("image/jpeg", p), "PNG bytes declared as JPEG");
  assert.ok(!isPhotoFile("image/png", Buffer.from("<html>")));
  const { addPhoto } = await import("../lib/inspections");
  await assert.rejects(addPhoto(randomUUID(), "image/jpeg", p), (e: { status?: number; message?: string }) => e.status === 400 && /ليس صورة/.test(e.message ?? ""));
  await assert.rejects(addPhoto(randomUUID(), "image/png", p), { status: 404 }, "valid content passes the check and reaches the inspection lookup");
});

test("PDF renderer guard: only the app's own origin is requested, and only it receives the internal key", async () => {
  const { guardPrintPage, printRequestAllowed } = await import("../lib/pdf");
  assert.ok(printRequestAllowed("http://127.0.0.1:3000/api/brand/logo", "http://127.0.0.1:3000"));
  assert.ok(printRequestAllowed("data:image/png;base64,AAAA", "http://127.0.0.1:3000"));
  assert.ok(!printRequestAllowed("http://localhost:3000/x", "http://127.0.0.1:3000"), "a different host name is a different origin");
  assert.ok(!printRequestAllowed("http://169.254.169.254/latest/meta-data", "http://127.0.0.1:3000"));
  assert.ok(!printRequestAllowed("file:///etc/passwd", "http://127.0.0.1:3000"));

  const seen: { a: { path: string; headers: IncomingHttpHeaders }[]; b: string[] } = { a: [], b: [] };
  const listen = (s: Server) => new Promise<number>((r) => s.listen(0, "127.0.0.1", () => r((s.address() as AddressInfo).port)));
  const other = createServer((req, res) => { seen.b.push(req.url ?? ""); res.end("x"); });
  const otherPort = await listen(other);
  const app = createServer((req, res) => {
    seen.a.push({ path: req.url ?? "", headers: req.headers });
    if (req.url === "/page") {
      res.setHeader("Content-Type", "text/html");
      res.end(`<img src="/own.png"><img src="http://127.0.0.1:${otherPort}/leak.png"><img src="http://localhost:${otherPort}/leak2.png">
        <script>fetch("http://127.0.0.1:${otherPort}/fetch").catch(() => {})</script>`);
    } else { res.setHeader("Content-Type", "image/png"); res.end(png(1, 1)); }
  });
  const appPort = await listen(app);
  const puppeteer = (await import("puppeteer")).default;
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    await guardPrintPage(page, `http://127.0.0.1:${appPort}`, "secret-key");
    await page.goto(`http://127.0.0.1:${appPort}/page`, { waitUntil: "networkidle0" });
    assert.deepEqual(seen.b, [], "nothing reached the other origin");
    const own = seen.a.find((x) => x.path === "/own.png");
    assert.equal(own?.headers["x-internal-key"], "secret-key");
    assert.equal(seen.a.find((x) => x.path === "/page")?.headers["x-internal-key"], "secret-key");
  } finally {
    await browser.close(); other.close(); app.close();
  }
});

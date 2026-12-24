import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Pool } from "pg";
import { encodeRfc3986, signV4 } from "../lib/sigv4";

// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.STORAGE_TEST_DATABASE_URL;
if (!url || !/^elevator_storage_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set STORAGE_TEST_DATABASE_URL to a dedicated elevator_storage_test_* database; its schema will be reset.");
process.env.DATABASE_URL = url;

let db: typeof import("../lib/db");
let st: typeof import("../lib/storage");
let gc: typeof import("../lib/storage-gc");
let brand: typeof import("../lib/brand-assets");
const setup = new Pool({ connectionString: url });
setup.on("connect", (c) => { c.on("notice", () => {}); });
const q = (sql: string, p: unknown[] = []) => db.pool.query(sql, p);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const png = readFileSync("tests/fixtures/sample-logo.png");

/* ---------- fake S3: path-style, re-verifies every SigV4 signature and payload hash ---------- */
const AK = "AKTESTKEY", SK = "test/secret+key", BUCKET = "files";
type Obj = { data: Buffer; mime: string; sha: string; at: Date };
const s3 = { objects: new Map<string, Obj>(), log: [] as string[], faults: new Map<string, { status: number; times: number }>(), delay: new Map<string, number>(), deny: new Set<string>() };
let server: Server, endpoint = "";
const body = (req: IncomingMessage) => new Promise<Buffer>((r) => { const c: Buffer[] = []; req.on("data", (d) => c.push(d)).on("end", () => r(Buffer.concat(c))); });
function verify(req: IncomingMessage, payload: Buffer): string | null {
  const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/.exec(req.headers.authorization ?? "");
  if (!m || m[1] !== AK) return "bad authorization header";
  const headers: Record<string, string> = {};
  for (const h of m[4].split(";")) headers[h] = String(req.headers[h] ?? "");
  const [path] = (req.url ?? "").split("?");
  const again = signV4({ method: req.method!, path, headers, region: m[3], service: "s3", accessKeyId: AK, secretAccessKey: SK });
  if (again.signature !== m[5]) return "signature mismatch";
  const declared = headers["x-amz-content-sha256"];
  if (declared !== sha(payload)) return "payload hash mismatch";
  const cks = req.headers["x-amz-checksum-sha256"];
  if (req.method === "PUT" && cks !== createHash("sha256").update(payload).digest("base64")) return "checksum mismatch";
  return null;
}
before(async () => {
  server = createServer(async (req, res) => {
    const payload = await body(req);
    const [rawPath] = (req.url ?? "").split("?");
    const parts = rawPath.split("/").slice(1).map(decodeURIComponent);
    const key = parts.slice(1).join("/");
    s3.log.push(`${req.method} ${key}`);
    const bad = verify(req, payload);
    if (bad) { res.statusCode = 403; return res.end(bad); }
    if (parts[0] !== BUCKET) { res.statusCode = 404; return res.end(); }
    if (!key) { res.statusCode = 403; return res.end(); }            // HeadBucket with an object-scoped token (R2)
    if (s3.deny.has(key)) { res.statusCode = 403; return res.end(); }
    const d = s3.delay.get(key); if (d) await new Promise((r) => setTimeout(r, d));
    const f = s3.faults.get(key);
    if (f && f.times > 0) { f.times--; res.statusCode = f.status; return res.end(); }
    const o = s3.objects.get(key);
    if (req.method === "PUT") {
      s3.objects.set(key, { data: payload, mime: String(req.headers["content-type"]), sha: String(req.headers["x-amz-meta-sha256"]), at: new Date() });
      res.statusCode = 200; return res.end();
    }
    if (req.method === "DELETE") { s3.objects.delete(key); res.statusCode = 204; return res.end(); }
    if (!o) { res.statusCode = 404; return res.end(); }
    res.setHeader("content-type", o.mime); res.setHeader("content-length", String(o.data.length));
    res.setHeader("x-amz-meta-sha256", o.sha); res.setHeader("last-modified", o.at.toUTCString());
    res.end(req.method === "HEAD" ? undefined : o.data);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // database as it was before 064 (bytea columns), with legacy rows, then migration 064
  const schema = readFileSync("db/schema.sql", "utf8");
  const cut = schema.indexOf("\n-- الإصدار 64");
  assert.ok(cut > 0, "064 marker in schema.sql");
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(schema.slice(0, cut));
  await seedLegacy();
  await setup.query(readFileSync("db/migrations/064_storage_unified.sql", "utf8"));
  db = await import("../lib/db");
  st = await import("../lib/storage");
  gc = await import("../lib/storage-gc");
  brand = await import("../lib/brand-assets");
});
after(async () => { server?.close(); await setup.end(); await db?.pool.end(); });

const s3Env = (extra: Record<string, string> = {}) => ({ ...process.env, STORAGE_DRIVER: "s3", S3_ENDPOINT: endpoint, S3_BUCKET: BUCKET, S3_REGION: "auto",
  S3_ACCESS_KEY_ID: AK, S3_SECRET_ACCESS_KEY: SK, S3_PREFIX: "test/", S3_TIMEOUT_MS: "400", S3_RETRIES: "2", ...extra });
async function withS3<T>(fn: () => Promise<T>, extra: Record<string, string> = {}): Promise<T> {
  const saved = { ...process.env };
  Object.assign(process.env, s3Env(extra));
  try { return await fn(); } finally { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); }
}

/* ---------- legacy rows (pre-064) ---------- */
const legacy = { photo: Buffer.from("legacy-photo-bytes"), proof: Buffer.from("%PDF-legacy"), file: Buffer.from("legacy-blacklist"), logo: png };
const ids: Record<string, string> = {};
async function seedLegacy() {
  ids.client = (await setup.query(`insert into clients (name) values ('عميل قديم') returning id`)).rows[0].id;
  ids.inspection = (await setup.query(`insert into inspections (serial) values ('INS-OLD-1') returning id`)).rows[0].id;
  ids.photo = (await setup.query(`insert into inspection_photos (inspection_id, mime, size, data, caption) values ($1, 'image/jpeg', $2, $3, 'واجهة') returning id`,
    [ids.inspection, legacy.photo.length, legacy.photo])).rows[0].id;
  ids.file = (await setup.query(`insert into client_blacklist_files (client_id, name, mime, size, data) values ($1, 'إثبات.pdf', 'application/pdf', $2, $3) returning id`,
    [ids.client, legacy.file.length, legacy.file])).rows[0].id;
  ids.support = (await setup.query(`insert into civil_defense_supports (shift_date, agent, amount) values ('2026-01-01', 'مندوب', 100) returning id`)).rows[0].id;
  await setup.query(`insert into civil_defense_proofs (support_id, name, mime, size, data) values ($1, 'proof.pdf', 'application/pdf', $2, $3)`, [ids.support, legacy.proof.length, legacy.proof]);
  await setup.query(`insert into stored_files (key, mime, size, sha256, data) values ('brand/logo', 'image/png', $1, $2, $3)`, [legacy.logo.length, sha(legacy.logo), legacy.logo]);
}

test("AWS SigV4 reference vector (S3 docs, GET Object) and RFC 3986 encoding", () => {
  const r = signV4({ method: "GET", path: "/test.txt", region: "us-east-1", service: "s3",
    accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    headers: { host: "examplebucket.s3.amazonaws.com", range: "bytes=0-9",
      "x-amz-content-sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "x-amz-date": "20130524T000000Z" } });
  assert.equal(r.signature, "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
  assert.match(r.authorization, /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20130524\/us-east-1\/s3\/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=/);
  assert.equal(encodeRfc3986("a b!*'()~é"), "a%20b%21%2A%27%28%29~%C3%A9");
});

test("migration 064 moved every bytea row into storage, kept metadata, dropped data, and moved the old brand key", async () => {
  const cols = (await q(`select table_name from information_schema.columns where table_schema = 'public' and column_name = 'data'
                           and table_name in ('inspection_photos', 'client_blacklist_files', 'civil_defense_proofs')`)).rows;
  assert.deepEqual(cols, [], "data columns dropped");
  const p = (await q(`select storage_key, sha256, caption, size from inspection_photos where id = $1`, [ids.photo])).rows[0];
  assert.deepEqual([p.storage_key, p.sha256, p.caption, p.size], [`inspection-photos/${ids.photo}`, sha(legacy.photo), "واجهة", legacy.photo.length]);
  assert.ok((await st.storage.get(p.storage_key))!.data.equals(legacy.photo));
  const f = (await q(`select storage_key, sha256, name from client_blacklist_files where id = $1`, [ids.file])).rows[0];
  assert.deepEqual([f.storage_key, f.sha256, f.name], [`blacklist/${ids.file}`, sha(legacy.file), "إثبات.pdf"]);
  const pr = (await q(`select storage_key, sha256 from civil_defense_proofs where support_id = $1`, [ids.support])).rows[0];
  assert.match(pr.storage_key, /^civil-defense\/[0-9a-f-]{36}$/);
  assert.ok((await st.storage.get(pr.storage_key))!.data.equals(legacy.proof));
  const b = (await q(`select storage_key, sha256 from brand_assets where slot = 'logo'`)).rows[0];
  assert.match(b.storage_key, /^brand\/logo\/[0-9a-f-]{36}$/);
  assert.equal(b.sha256, sha(legacy.logo));
  assert.equal(await st.storage.get("brand/logo"), null, "the overwrite-in-place key is gone");
  // idempotent: re-running changes nothing
  await q(readFileSync("db/migrations/064_storage_unified.sql", "utf8"));
  assert.equal((await q(`select storage_key from inspection_photos where id = $1`, [ids.photo])).rows[0].storage_key, p.storage_key);
  assert.equal(Number((await q(`select count(*) n from storage_gc`)).rows[0].n), 0, "migration queues nothing for deletion");
});

test("config validation never touches the network; unknown drivers and bad S3 settings are reported", () => {
  const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
  assert.deepEqual(st.storageConfigProblems(env({})), []);
  assert.deepEqual(st.storageConfigProblems(env({ STORAGE_DRIVER: "postgres" })), []);
  assert.match(st.storageConfigProblems(env({ STORAGE_DRIVER: "ftp" }))[0], /not supported/);
  assert.deepEqual(st.storageConfigProblems(s3Env()), []);
  const p = (extra: Record<string, string>) => st.storageConfigProblems(s3Env(extra)).join(" | ");
  assert.match(p({ S3_ENDPOINT: "" }), /S3_ENDPOINT is not set/);
  assert.match(p({ S3_ENDPOINT: "http://files.example.com" }), /https/);
  assert.match(p({ S3_ENDPOINT: "https://x.example.com/bucket" }), /bare origin/);
  assert.match(p({ S3_BUCKET: "Bad_Bucket" }), /S3_BUCKET/);
  assert.match(p({ S3_SECRET_ACCESS_KEY: "" }), /S3_SECRET_ACCESS_KEY/);
  assert.match(p({ S3_PREFIX: "no-slash" }), /S3_PREFIX/);
  assert.ok(!p({ S3_SECRET_ACCESS_KEY: "" }).includes(SK), "no secret values in messages");
});

/* ---------- one contract, two drivers ---------- */
for (const name of ["postgres", "s3"] as const) {
  test(`driver contract (${name}): put/head/get/delete, idempotent delete, missing keys are null`, async () => {
    const run = async () => {
      const d = st.createDriver(name);
      const key = `contract/${name}/${randomUUID()}`;
      const data = Buffer.from(`hello ${name} ✓`);
      const put = await d.put(key, "text/plain", data);
      assert.deepEqual([put.size, put.sha256], [data.length, sha(data)]);
      const h = (await d.head(key))!;
      assert.deepEqual([h.mime, h.size, h.sha256], ["text/plain", data.length, sha(data)]);
      const g = (await d.get(key))!;
      assert.ok(g.data.equals(data));
      assert.equal(g.sha256, sha(data));
      await d.delete(key);
      await d.delete(key);
      assert.equal(await d.get(key), null);
      assert.equal(await d.head(key), null);
      await d.probe();
    };
    if (name === "s3") await withS3(run); else await run();
  });
}

test("S3: physical keys are <prefix>default/<logical>; retries transient 5xx; 403/timeout/persistent 5xx surface as 503", async () => {
  await withS3(async () => {
    const d = st.createDriver("s3");
    await d.put("brand/logo/abc", "image/png", png);
    assert.ok(s3.objects.has("test/default/brand/logo/abc"), "tenant-ready physical key");
    s3.faults.set("test/default/flaky", { status: 503, times: 2 });
    await d.put("flaky", "text/plain", Buffer.from("x"));                  // 2 failures, then success (S3_RETRIES=2)
    assert.equal(s3.log.filter((l) => l === "PUT test/default/flaky").length, 3);
    s3.faults.set("test/default/down", { status: 500, times: 99 });
    await assert.rejects(d.get("down"), { status: 503 });
    s3.deny.add("test/default/locked");
    await assert.rejects(d.get("locked"), { status: 503 }, "a 403 is an error, not a missing file");
    s3.delay.set("test/default/slow", 2000);
    await assert.rejects(d.head("slow"), { status: 503 }, "timeout");
    // probe: HEAD on an object key that is never written; 404 means credentials and reach are fine,
    // even though HeadBucket (key-less) returns 403 for an object-scoped R2 token
    await d.probe();
    s3.deny.add("test/__healthcheck__");
    await assert.rejects(d.probe(), { status: 503 });
    s3.deny.delete("test/__healthcheck__");
  });
});

test("a wrong secret is rejected by the server (signature mismatch -> 503), never treated as 'not found'", async () => {
  await withS3(async () => {
    await assert.rejects(st.createDriver("s3").get("anything"), { status: 503 });
  }, { S3_SECRET_ACCESS_KEY: "wrong" });
});

/* ---------- cleanup (storage_gc) ---------- */
const gcRow = async (key: string) => (await q(`select reason, delete_after > now() + interval '50 minutes' as later from storage_gc where key = $1`, [key])).rows[0];

test("aborted upload: the pre-upload reservation sweeps the file an hour later, on Postgres and on S3", async () => {
  for (const driver of ["postgres", "s3"] as const) {
    const run = async () => {
      const f = await gc.storeNew("inspection-photos", "image/png", png);    // uploaded, but no row ever claims it
      assert.deepEqual(await gcRow(f.key), { reason: "pending", later: true });
      await gc.sweepDue();
      assert.ok(await st.storage.head(f.key), "not due yet: kept");
      await q(`update storage_gc set delete_after = now() - interval '1 second' where key = $1`, [f.key]);
      const r = await gc.sweepDue();
      assert.ok(r.deleted >= 1);
      assert.equal(await st.storage.head(f.key), null, `${driver}: swept`);
      assert.equal(await gcRow(f.key), undefined);
    };
    if (driver === "s3") await withS3(run); else await run();
  }
});

test("a claimed upload leaves no reservation; the sweeper never deletes a referenced file", async () => {
  const { addPhoto, getPhoto } = await import("../lib/inspections");
  const id = await addPhoto(ids.inspection, "image/png", png);
  const key = (await q(`select storage_key from inspection_photos where id = $1`, [id])).rows[0].storage_key;
  assert.equal(await gcRow(key), undefined);
  assert.ok((await getPhoto(id))!.data.equals(png));
  await q(`insert into storage_gc (key, delete_after, reason) values ($1, now() - interval '1 second', 'stale')`, [key]);
  const r = await gc.sweepDue();
  assert.ok(r.kept >= 1);
  assert.ok(await st.storage.head(key), "still there");
  assert.equal(await gcRow(key), undefined, "stale queue entry removed");
});

test("cascade: deleting an inspection removes all its photo files", async () => {
  const { addPhoto, deleteInspection } = await import("../lib/inspections");
  const ins = (await q(`insert into inspections (serial) values ($1) returning id`, [`INS-T-${randomUUID().slice(0, 8)}`])).rows[0].id;
  await addPhoto(ins, "image/png", png); await addPhoto(ins, "image/png", png);
  const keys = (await q(`select storage_key from inspection_photos where inspection_id = $1`, [ins])).rows.map((r) => r.storage_key);
  assert.equal(new Set(keys).size, 2, "same image twice = two distinct keys");
  await deleteInspection(ins);
  for (const k of keys) assert.equal(await st.storage.head(k), null);
});

test("blacklist files: replacement removes the old files; a merge moves files without losing them", async () => {
  const clients = await import("../lib/clients");
  const pdf = (s: string) => Buffer.from(`%PDF-1.4 ${s}`);
  const newClient = async (n: string) => (await q(`insert into clients (name) values ($1) returning id`, [n])).rows[0].id as string;
  const keysOf = async (id: string) => (await q(`select storage_key from client_blacklist_files where client_id = $1 order by created_at`, [id])).rows.map((r) => r.storage_key as string);
  const user = (await q(`insert into users (username, display_name, password_hash, role_id) select 'u' || floor(random()*1e9)::text, 'x', 'x', id from roles where is_admin limit 1 returning id`)).rows[0].id;
  const block = (id: string, ...names: string[]) => clients.setClientBlacklist(id, { by: user, reason: "سبب", files: names.map((n) => ({ name: `${n}.pdf`, mime: "application/pdf", data: pdf(n) })) });

  // replacement
  const a = await newClient("أ");
  await block(a, "one");
  const [first] = await keysOf(a);
  await block(a, "two", "three");
  assert.equal(await st.storage.head(first), null, "replaced file removed");
  const aKeys = await keysOf(a);
  assert.equal(aKeys.length, 2);

  // merge: the blocked client (a) is merged into an unblocked one (b): a's files move to b and keep their files
  const b = await newClient("ب");
  await clients.mergeClients(a, b);
  assert.deepEqual(await keysOf(b), aKeys, "rows moved, keys unchanged");
  for (const k of aKeys) assert.ok(await st.storage.head(k), "moved files still exist");
  assert.equal((await clients.getBlacklistFile((await q(`select id from client_blacklist_files where storage_key = $1`, [aKeys[0]])).rows[0].id))!.data.toString(), pdf("two").toString());

  // merge: both blocked, merged into the blocked one: the absorbed client's rows are dropped and so are their files
  const c = await newClient("ج");
  await block(c, "c");
  const [cKey] = await keysOf(c);
  await clients.mergeClients(c, b);
  assert.deepEqual(await keysOf(b), aKeys, "into keeps its own block files");
  assert.equal(await st.storage.head(cKey), null, "absorbed client's file removed with its row");
});

test("civil-defense proof: replacing and deleting the shift remove the old files", async () => {
  const cd = await import("../lib/civil-defense");
  const sid = (await q(`insert into civil_defense_supports (shift_date, agent, amount) values ('2026-02-02', 'م', 50) returning id`)).rows[0].id;
  await cd.setSupportProof(sid, { name: "a.png", mime: "image/png", data: png });
  const k1 = (await q(`select storage_key from civil_defense_proofs where support_id = $1`, [sid])).rows[0].storage_key;
  await cd.setSupportProof(sid, { name: "b.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4 b") });
  const k2 = (await q(`select storage_key from civil_defense_proofs where support_id = $1`, [sid])).rows[0].storage_key;
  assert.notEqual(k1, k2);
  assert.equal(await st.storage.head(k1), null);
  assert.equal((await cd.getSupportProof(sid))!.mime, "application/pdf");
  await cd.deleteSupport(sid);
  assert.equal(await st.storage.head(k2), null);
});

test("brand: replacing a slot removes only its old file; the same image in two slots survives removing one (also on S3)", async () => {
  for (const driver of ["postgres", "s3"] as const) {
    const run = async () => {
      await brand.uploadBrandAsset("logo", png);
      const old = (await q(`select storage_key from brand_assets where slot = 'logo'`)).rows[0].storage_key;
      await brand.uploadBrandAsset("logo", png);
      const cur = (await q(`select storage_key from brand_assets where slot = 'logo'`)).rows[0].storage_key;
      assert.notEqual(old, cur);
      assert.equal(await st.storage.head(old), null, `${driver}: replaced file removed`);
      await brand.uploadBrandAsset("logo_header", png);                     // identical bytes in a second slot
      const header = (await q(`select storage_key from brand_assets where slot = 'logo_header'`)).rows[0].storage_key;
      await brand.removeBrandAsset("logo");
      assert.equal(await st.storage.head(cur), null);
      assert.ok(await st.storage.head(header), `${driver}: the other slot's identical image is untouched`);
      assert.ok((await brand.readBrandAsset("logo_header"))!.data.equals(png));
      await brand.removeBrandAsset("logo_header");
    };
    if (driver === "s3") await withS3(run); else await run();
  }
});

test("storage-copy: postgres -> s3 copies every referenced file, verifies, and skips on re-run", async () => {
  const { copyAll } = await import("../scripts/storage-copy");
  await withS3(async () => {
    const first = await copyAll("postgres", "s3");
    assert.ok(first.total >= 3 && first.copied === first.total && !first.failed.length && !first.missing.length, JSON.stringify(first));
    const photoKey = (await q(`select storage_key from inspection_photos where id = $1`, [ids.photo])).rows[0].storage_key;
    assert.ok(s3.objects.get(`test/default/${photoKey}`)!.data.equals(legacy.photo));
    const again = await copyAll("postgres", "s3");
    assert.equal(again.skipped, again.total);
  });
});

test("/api/health: misconfigured storage fails (503) without any network call; live check only with ?storage=1", async () => {
  const { GET } = await import("../app/api/health/route");
  await withS3(async () => {
    const before = s3.log.length;
    assert.equal((await GET(new Request("http://app.local/api/health"))).status, 200);
    assert.equal(s3.log.length, before, "the routine check does not call S3");
    const live = await GET(new Request("http://app.local/api/health?storage=1"));
    assert.deepEqual([live.status, await live.json()], [200, { ok: true, storage: "ok" }]);
    assert.equal(s3.log.at(-1), "HEAD test/__healthcheck__");
  });
  await withS3(async () => {
    assert.equal((await GET(new Request("http://app.local/api/health"))).status, 503);
  }, { S3_BUCKET: "" });
});

test("internal sweeper endpoint requires the internal key", async () => {
  const { POST } = await import("../app/api/internal/storage-gc/route");
  const { internalKey } = await import("../lib/session-cookie");
  assert.equal((await POST(new Request("http://app.local/api/internal/storage-gc", { method: "POST" }))).status, 401);
  const ok = await POST(new Request("http://app.local/api/internal/storage-gc", { method: "POST", headers: { "x-internal-key": await internalKey() } }));
  assert.equal(ok.status, 200);
  assert.deepEqual(Object.keys(await ok.json()).sort(), ["deleted", "failed", "kept"]);
});

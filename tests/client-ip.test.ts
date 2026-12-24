import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request, type IncomingMessage } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { CLIENT_IP_HEADER, SHIM_HEADER, normalizeIp, parseTrustedProxies, prepareRequest, resolveClient } from "../lib/client-ip-core.mjs";
import { SlidingWindowLimiter } from "../lib/rate-limit";

const NONE = parseTrustedProxies("");
const TUNNEL = parseTrustedProxies("172.31.250.2");
const SPOOF = {
  "x-forwarded-for": "6.6.6.6", "cf-connecting-ip": "7.7.7.7", "x-real-ip": "8.8.8.8", "true-client-ip": "9.9.9.9",
  forwarded: "for=5.5.5.5", "x-forwarded-proto": "https", "x-forwarded-host": "evil.example",
};

test("normalizeIp: mapped IPv4, brackets, zones, ports; garbage is rejected", () => {
  assert.equal(normalizeIp("::ffff:192.168.3.10"), "192.168.3.10");
  assert.equal(normalizeIp(" 10.0.0.1 "), "10.0.0.1");
  assert.equal(normalizeIp("[2001:db8::1]:443"), "2001:db8::1");
  assert.equal(normalizeIp("FE80::1%eth0"), "fe80::1");
  assert.equal(normalizeIp("1.2.3.4:5678"), "1.2.3.4");
  for (const bad of ["", "unknown", "1.2.3", "999.1.1.1", "<script>", "1.2.3.4, 5.6.7.8", undefined, null, 42])
    assert.equal(normalizeIp(bad), "", String(bad));
});

test("parseTrustedProxies: IPs and CIDRs (v4/v6), empty means none, invalid entries fail fast", () => {
  const t = parseTrustedProxies("172.31.250.2, 10.0.0.0/8  2001:db8::/32");
  assert.deepEqual(t.entries, ["172.31.250.2/32", "10.0.0.0/8", "2001:db8::/32"]);
  assert.ok(t.has("172.31.250.2") && t.has("::ffff:172.31.250.2") && t.has("10.200.1.1") && t.has("2001:db8:1::5"));
  assert.ok(!t.has("172.31.250.3") && !t.has("11.0.0.1") && !t.has("") && !t.has("garbage"));
  assert.deepEqual(NONE.entries, []);
  assert.ok(!NONE.has("127.0.0.1"));
  for (const bad of ["not-an-ip", "10.0.0.0/33", "10.0.0.0/x", "1.2.3.4/8/1", "::/129", "10.0.0.0/"])
    assert.throws(() => parseTrustedProxies(bad), /TRUSTED_PROXIES: invalid entry/, bad);
});

test("direct peer: every forwarding header is ignored, the socket address wins", () => {
  assert.deepEqual(resolveClient({ peer: "::ffff:192.168.3.20", headers: SPOOF, trusted: NONE }), { ip: "192.168.3.20", proto: "http", proxied: false });
  // A LAN client sending CF-Connecting-IP straight to port 3000 is still just its own address, even with TRUSTED_PROXIES set
  assert.deepEqual(resolveClient({ peer: "192.168.3.20", headers: SPOOF, trusted: TUNNEL }), { ip: "192.168.3.20", proto: "http", proxied: false });
  assert.equal(resolveClient({ peer: "192.168.3.20", headers: {}, trusted: NONE, encrypted: true }).proto, "https");
  assert.equal(resolveClient({ peer: undefined, headers: {}, trusted: NONE }).ip, "0.0.0.0");
});

test("trusted proxy: CF-Connecting-IP first, else the rightmost untrusted X-Forwarded-For hop", () => {
  const peer = "172.31.250.2";
  assert.deepEqual(resolveClient({ peer, headers: { "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.1.1.1", "x-forwarded-proto": "https" }, trusted: TUNNEL }),
    { ip: "203.0.113.9", proto: "https", proxied: true });
  // client-supplied "1.1.1.1" on the left is ignored; the proxy appended the real client on the right
  assert.equal(resolveClient({ peer, headers: { "x-forwarded-for": "1.1.1.1, 203.0.113.9" }, trusted: TUNNEL }).ip, "203.0.113.9");
  // several trusted hops are skipped from the right
  const chain = parseTrustedProxies("172.31.250.2, 10.0.0.0/8");
  assert.equal(resolveClient({ peer, headers: { "x-forwarded-for": "1.1.1.1, 203.0.113.9, 10.1.1.1, 10.2.2.2" }, trusted: chain }).ip, "203.0.113.9");
  // a garbage hop stops the walk: fall back to the peer rather than trust anything left of it
  assert.equal(resolveClient({ peer, headers: { "x-forwarded-for": "203.0.113.9, nonsense" }, trusted: TUNNEL }).ip, peer);
  assert.equal(resolveClient({ peer, headers: { "cf-connecting-ip": "not-an-ip" }, trusted: TUNNEL }).ip, peer);
  assert.equal(resolveClient({ peer, headers: {}, trusted: TUNNEL }).ip, peer);
  // only http/https are accepted as a protocol
  assert.equal(resolveClient({ peer, headers: { "x-forwarded-proto": "javascript" }, trusted: TUNNEL }).proto, "http");
  assert.equal(resolveClient({ peer, headers: { "x-forwarded-proto": ["https", "http"] }, trusted: TUNNEL }).proto, "https");
});

type FakeReq = { headers: Record<string, string | string[] | undefined>; rawHeaders: string[]; socket: { remoteAddress: string; encrypted?: boolean } };
const fakeReq = (peer: string, headers: Record<string, string>): FakeReq => ({
  headers: { ...headers }, rawHeaders: Object.entries(headers).flatMap(([k, v]) => [k.toUpperCase(), v]), socket: { remoteAddress: peer },
});
const rawMap = (r: FakeReq) => { const m: Record<string, string[]> = {}; for (let i = 0; i < r.rawHeaders.length; i += 2) (m[r.rawHeaders[i].toLowerCase()] ??= []).push(r.rawHeaders[i + 1]); return m; };

test("prepareRequest: strips spoofed and internal headers (headers + rawHeaders) and writes the trusted values", () => {
  const req = fakeReq("192.168.3.20", { ...SPOOF, [CLIENT_IP_HEADER]: "1.2.3.4", [SHIM_HEADER]: "guessed", host: "app.local", cookie: "a=b" });
  const client = prepareRequest(req as unknown as IncomingMessage, { trusted: TUNNEL, token: "boot-token" });
  assert.deepEqual(client, { ip: "192.168.3.20", proto: "http", proxied: false });
  for (const view of [req.headers, Object.fromEntries(Object.entries(rawMap(req)).map(([k, v]) => [k, v.length === 1 ? v[0] : v]))]) {
    assert.equal(view["x-forwarded-for"], "192.168.3.20");
    assert.equal(view["x-forwarded-proto"], "http");
    assert.equal(view[CLIENT_IP_HEADER], "192.168.3.20");
    assert.equal(view[SHIM_HEADER], "boot-token");
    for (const h of ["cf-connecting-ip", "x-real-ip", "true-client-ip", "forwarded", "x-forwarded-host"]) assert.equal(view[h], undefined, h);
    assert.equal(view.host, "app.local");                 // unrelated headers untouched
    assert.equal(view.cookie, "a=b");
  }
});

test("prepareRequest: from the trusted tunnel it uses CF-Connecting-IP and keeps x-forwarded-host", () => {
  const req = fakeReq("172.31.250.2", { "cf-connecting-ip": "203.0.113.9", "x-forwarded-proto": "https", "x-forwarded-host": "contracts.example", [CLIENT_IP_HEADER]: "1.1.1.1" });
  prepareRequest(req as unknown as IncomingMessage, { trusted: TUNNEL, token: "t" });
  assert.equal(req.headers[CLIENT_IP_HEADER], "203.0.113.9");
  assert.equal(req.headers["x-forwarded-for"], "203.0.113.9");
  assert.equal(req.headers["x-forwarded-proto"], "https");
  assert.equal(req.headers["x-forwarded-host"], "contracts.example");
  assert.equal(req.headers["cf-connecting-ip"], undefined);
});

/** A real HTTP server wired exactly like server.mjs (prepareRequest before the handler, also on upgrade) */
async function shimServer(trusted = NONE) {
  const server = createServer((req, res) => {
    prepareRequest(req, { trusted, token: "boot-token" });
    res.setHeader("content-type", "application/json");
    // streaming: two chunks, flushed separately
    res.write(JSON.stringify({ headers: req.headers }));
    setTimeout(() => res.end(), 20);
  });
  server.on("upgrade", (req, socket) => {
    prepareRequest(req, { trusted, token: "boot-token" });
    socket.end(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nx-echo-client-ip: ${req.headers[CLIENT_IP_HEADER]}\r\nx-echo-shim: ${req.headers[SHIM_HEADER]}\r\n\r\n`);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: (server.address() as AddressInfo).port };
}

test("over a real socket: spoofed client-IP and shim headers never reach the handler", async () => {
  const { server, port } = await shimServer();
  try {
    const body = await new Promise<string>((resolve, reject) => {
      const r = request({ host: "127.0.0.1", port, path: "/x", headers: { ...SPOOF, [CLIENT_IP_HEADER]: "1.2.3.4", [SHIM_HEADER]: "guessed" } }, (res) => {
        let s = ""; res.on("data", (d) => (s += d)); res.on("end", () => resolve(s));
      });
      r.on("error", reject); r.end();
    });
    const { headers } = JSON.parse(body);
    assert.equal(headers[CLIENT_IP_HEADER], "127.0.0.1");
    assert.equal(headers[SHIM_HEADER], "boot-token");
    assert.equal(headers["x-forwarded-for"], "127.0.0.1");
    assert.equal(headers["cf-connecting-ip"], undefined);
  } finally { server.close(); }
});

test("over a real socket: WebSocket upgrade requests are normalised too", async () => {
  const { server, port } = await shimServer();
  try {
    const reply = await new Promise<string>((resolve, reject) => {
      const s = connect(port, "127.0.0.1", () => s.write(
        `GET /ws HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nX-Forwarded-For: 6.6.6.6\r\n${CLIENT_IP_HEADER}: 1.2.3.4\r\n${SHIM_HEADER}: guessed\r\n\r\n`));
      let out = ""; s.on("data", (d) => (out += d)); s.on("end", () => resolve(out)); s.on("error", reject);
    });
    assert.match(reply, /^HTTP\/1\.1 101/);
    assert.match(reply, /x-echo-client-ip: 127\.0\.0\.1/);
    assert.match(reply, /x-echo-shim: boot-token/);
  } finally { server.close(); }
});

test("SlidingWindowLimiter: limit per window, sliding expiry, independent keys", () => {
  const l = new SlidingWindowLimiter({ limit: 3, windowMs: 1000, maxKeys: 10 });
  assert.deepEqual([0, 1, 2, 3].map((i) => l.hit("a", 100 + i)), [false, false, false, true]);
  assert.equal(l.hit("b", 105), false);                 // another key is unaffected
  assert.equal(l.hit("a", 1099), true);                 // hits at 100..103 are all still inside the 1 s window
  assert.equal(l.hit("a", 1101.5), true);               // rejected hits count too: 102, 103, 1099 + this one = 4
  assert.equal(l.hit("a", 2200), false);                // a full quiet window later: allowed again
});

test("SlidingWindowLimiter: bounded keys evict least-recently-used only (no global reset)", () => {
  const l = new SlidingWindowLimiter({ limit: 2, windowMs: 60_000, maxKeys: 3 });
  for (let i = 0; i < 3; i++) l.hit("abuser", i);       // abuser is over the limit
  assert.equal(l.hit("abuser", 3), true);
  for (const k of ["k1", "k2"]) l.hit(k, 10);            // fills to 3 keys; abuser stays (recently used)
  assert.equal(l.size, 3);
  l.hit("abuser", 11);                                   // touch: most recent again
  l.hit("k3", 12);                                       // evicts k1 (least recent), not everyone
  assert.equal(l.size, 3);
  assert.equal(l.hit("abuser", 13), true, "the abuser's limit survives other keys arriving");
  for (let i = 0; i < 1000; i++) l.hit(`flood${i}`, 20); // a flood of new keys cannot grow memory past maxKeys
  assert.equal(l.size, 3);
});

import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { missingSecrets, secret } from "../lib/secrets";
import { internalKey, isInternal, signSid, verifySigned } from "../lib/session-cookie";
import { signShare, verifyShare, SHARE_DAYS } from "../lib/share";
import { signPrintToken, verifyPrintToken } from "../lib/print-token";

// Every variable lib/secrets.ts reads, plus the retired PRINT_SECRET (set on purpose to prove it is ignored).
const KEYS = ["SESSION_SECRET", "RENDER_SECRET", "LINK_SECRET", "PRINT_SECRET", "NODE_ENV"] as const;
type Env = Partial<Record<(typeof KEYS)[number], string>>;
const env = process.env as Record<string, string | undefined>;
const saved = Object.fromEntries(KEYS.map((k) => [k, env[k]]));
function setEnv(e: Env) { for (const k of KEYS) { if (e[k] === undefined) delete env[k]; else env[k] = e[k]; } }
afterEach(() => setEnv(saved as Env));

const PROD_SPLIT: Env = { NODE_ENV: "production", SESSION_SECRET: "s".repeat(64), RENDER_SECRET: "r".repeat(64), LINK_SECRET: "l".repeat(64) };
const OLD = "o".repeat(64);
const SID = "a1".repeat(32);
const DOC = "0f8fad5b-d9cb-469f-a165-70867728950e";
const TENANT = "7c9e6679-7425-40de-944b-e07fc1f90ae7", OTHER = "16fd2706-8baf-433b-82eb-8c7fada847da";

// The exact formats signed with the retired PRINT_SECRET, pinned here so we can prove they no longer verify.
const hmacHex = (key: string, msg: string) => createHmac("sha256", key).update(msg).digest("hex");
const oldCookie = (key: string, sid: string) => `${sid}.${hmacHex(key, `session:${sid}`)}`;
const oldShare = (key: string, id: string, exp: number) => `${id}.${exp}.${hmacHex(key, `share:${id}:${exp}`).slice(0, 40)}`;
// current format: the tenant is inside the signed payload
const share = (key: string, tenant: string, id: string, exp: number) => `${tenant}.${id}.${exp}.${hmacHex(key, `share:${tenant}:${id}:${exp}`).slice(0, 40)}`;

test("development: three distinct fallbacks, never PRINT_SECRET for signing", () => {
  setEnv({ NODE_ENV: "development", PRINT_SECRET: OLD });
  const s = secret("session"), r = secret("render"), l = secret("link");
  assert.equal(new Set([s, r, l]).size, 3);
  assert.ok(![s, r, l].includes(OLD));
  assert.deepEqual(missingSecrets(), []);
});

test("development: a value signed for one purpose does not verify for another", async () => {
  setEnv({ NODE_ENV: "development" });
  const cookie = await signSid(SID);
  assert.equal(await verifySigned(cookie), SID);
  // The session MAC is not the internal key, and a cookie MAC never passes as a print token or the internal key.
  assert.notEqual(cookie.split(".")[1], await internalKey());
  assert.equal(await isInternal(cookie.split(".")[1]), false);
  assert.equal(verifyPrintToken("internal", "print", await internalKey(), ""), false);
});

test("production with nothing set: fails fast and health reports all three", () => {
  setEnv({ NODE_ENV: "production" });
  for (const p of ["session", "render", "link"] as const) assert.throws(() => secret(p), /_SECRET is not set/);
  assert.deepEqual(missingSecrets(), ["SESSION_SECRET", "RENDER_SECRET", "LINK_SECRET"]);
});

test("production with only the retired PRINT_SECRET: nothing can be signed and health reports all three as missing", async () => {
  setEnv({ NODE_ENV: "production", PRINT_SECRET: OLD });
  assert.deepEqual(missingSecrets(), ["SESSION_SECRET", "RENDER_SECRET", "LINK_SECRET"]);
  for (const p of ["session", "render", "link"] as const) assert.throws(() => secret(p), /_SECRET is not set/);
  await assert.rejects(signSid(SID), /SESSION_SECRET is not set/);
  await assert.rejects(verifySigned(oldCookie(OLD, SID)), /SESSION_SECRET is not set/);
  assert.throws(() => signShare(TENANT, DOC, 1_000), /LINK_SECRET is not set/);
});

test("session: only SESSION_SECRET verifies; a cookie signed with PRINT_SECRET is rejected even while it is still set", async () => {
  setEnv({ ...PROD_SPLIT, PRINT_SECRET: OLD });
  assert.equal(await verifySigned(oldCookie(OLD, SID)), null);
  const fresh = await signSid(SID);
  assert.equal(fresh, oldCookie(PROD_SPLIT.SESSION_SECRET!, SID));
  assert.equal(await verifySigned(fresh), SID);
});

test("session: tampered, malformed or cross-signed cookies are rejected", async () => {
  setEnv({ ...PROD_SPLIT, PRINT_SECRET: OLD });
  const fresh = await signSid(SID);
  for (const bad of [undefined, null, "", "nodot", `.${fresh.split(".")[1]}`, fresh.slice(0, -1) + (fresh.endsWith("0") ? "1" : "0"),
    `${"b2".repeat(32)}.${fresh.split(".")[1]}`, oldCookie(PROD_SPLIT.RENDER_SECRET!, SID), oldCookie(PROD_SPLIT.LINK_SECRET!, SID), oldCookie(OLD, SID)]) {
    assert.equal(await verifySigned(bad), null, `should reject ${bad}`);
  }
});

test("share links: LINK_SECRET only; links signed with PRINT_SECRET are rejected; expiry still applies", () => {
  setEnv({ ...PROD_SPLIT, PRINT_SECRET: OLD });
  const now = 1_700_000_000_000;
  const { token, expiresAt } = signShare(TENANT, DOC, now);
  assert.equal(expiresAt, now + SHARE_DAYS * 86400_000);
  assert.equal(token, share(PROD_SPLIT.LINK_SECRET!, TENANT, DOC, expiresAt));
  assert.deepEqual(verifyShare(token, now), { tenantId: TENANT, docId: DOC });
  assert.equal(verifyShare(token.replace(TENANT, OTHER), now), null, "the tenant is signed: it cannot be swapped");
  assert.equal(verifyShare(oldShare(PROD_SPLIT.LINK_SECRET!, DOC, expiresAt), now), null, "pre-tenancy links are not accepted");
  assert.equal(verifyShare(token, expiresAt + 1), null);                        // expired
  assert.equal(verifyShare(oldShare(OLD, DOC, expiresAt), now), null);           // retired secret
  assert.equal(verifyShare(oldShare(PROD_SPLIT.SESSION_SECRET!, DOC, expiresAt), now), null);
  assert.equal(verifyShare(token.replace(/.$/, (c) => (c === "0" ? "1" : "0")), now), null);
});

test("render: print tokens and the internal key use RENDER_SECRET; old print-token format is not accepted", async () => {
  setEnv({ ...PROD_SPLIT, PRINT_SECRET: OLD });
  const t = signPrintToken(DOC, "full", "contract");
  assert.equal(t, hmacHex(PROD_SPLIT.RENDER_SECRET!, `print:${DOC}:full:contract`));
  assert.ok(verifyPrintToken(DOC, "full", t, "contract"));
  assert.ok(!verifyPrintToken(DOC, "clean", t, "contract"));
  assert.ok(!verifyPrintToken(DOC, "full", t, "attachments"));
  assert.ok(!verifyPrintToken(DOC, "full", hmacHex(OLD, `${DOC}:full:contract`), "contract"));   // same-process only: no legacy
  assert.equal(await internalKey(), hmacHex(PROD_SPLIT.RENDER_SECRET!, "internal:print"));
  assert.ok(await isInternal(await internalKey()));
  assert.ok(!(await isInternal(hmacHex(OLD, "internal:print"))));
  assert.ok(!(await isInternal(null)));
});

test("independence: rotating one secret leaves the other two purposes intact", async () => {
  setEnv(PROD_SPLIT);
  const now = 1_700_000_000_000;
  const cookie = await signSid(SID), shared = signShare(TENANT, DOC, now).token, print = signPrintToken(DOC, "full"), internal = await internalKey();
  const intact = async () => ({
    cookie: (await verifySigned(cookie)) === SID, share: verifyShare(shared, now)?.docId === DOC,
    print: verifyPrintToken(DOC, "full", print), internal: await isInternal(internal),
  });
  setEnv({ ...PROD_SPLIT, SESSION_SECRET: "S".repeat(64) });
  assert.deepEqual(await intact(), { cookie: false, share: true, print: true, internal: true });
  setEnv({ ...PROD_SPLIT, LINK_SECRET: "L".repeat(64) });
  assert.deepEqual(await intact(), { cookie: true, share: false, print: true, internal: true });
  setEnv({ ...PROD_SPLIT, RENDER_SECRET: "R".repeat(64) });
  assert.deepEqual(await intact(), { cookie: true, share: true, print: false, internal: false });
});

test("partly configured server: each missing secret is reported on its own; PRINT_SECRET never fills a gap", () => {
  setEnv({ NODE_ENV: "production", SESSION_SECRET: PROD_SPLIT.SESSION_SECRET, PRINT_SECRET: OLD });
  assert.equal(secret("session"), PROD_SPLIT.SESSION_SECRET);
  assert.throws(() => secret("render"), /RENDER_SECRET is not set/);
  assert.throws(() => secret("link"), /LINK_SECRET is not set/);
  assert.deepEqual(missingSecrets(), ["RENDER_SECRET", "LINK_SECRET"]);
  setEnv({ ...PROD_SPLIT, PRINT_SECRET: OLD });
  assert.deepEqual(missingSecrets(), [], "all three set: ready (PRINT_SECRET is simply ignored)");
});

test("whitespace-only values count as unset", () => {
  setEnv({ NODE_ENV: "production", SESSION_SECRET: "   ", RENDER_SECRET: "\n", LINK_SECRET: "" });
  assert.deepEqual(missingSecrets(), ["SESSION_SECRET", "RENDER_SECRET", "LINK_SECRET"]);
});

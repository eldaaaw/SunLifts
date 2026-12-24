import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { Pool } from "pg";
import { bankGaps, ibanError, identityGaps, PRODUCT_NAME, brandName, quotedCompany } from "../lib/company-identity";

// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.COMPANY_TEST_DATABASE_URL;
if (!url || !/^elevator_company_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set COMPANY_TEST_DATABASE_URL to a dedicated elevator_company_test_* database; its schema will be reset.");
process.env.DATABASE_URL = url;

let db: typeof import("../lib/db");
let company: typeof import("../lib/company");
let documents: typeof import("../lib/documents");
type DocumentInput = import("../lib/schemas").DocumentInput;
const setup = new Pool({ connectionString: url });
setup.on("connect", (c) => { c.on("notice", () => {}); });
const q = (sql: string, p: unknown[] = []) => db.pool.query(sql, p);
let userId: string, clientId: string;

// Example values only: a ZATCA-shaped VAT, a 10-digit CR, and the IBAN registry's published example for Saudi Arabia.
const VAT = "300000000000003", CR = "1010000000", IBAN = "SA0380000000608010167519";
const FULL = {
  companyName: "شركة اختبار للمصاعد", taxLegalName: "شركة اختبار", vatNumber: VAT, crNumber: CR, address: "", postalCode: "", hqText: "",
  phone: "", email: "", signerName: "", signerTitle: "", signerPhone: "", bankBeneficiary: "", bankName: "", bankIban: "", quotePrefix: "QUO", contractPrefix: "ELEV",
};

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  // install.sh applies every migration after schema.sql on a fresh install: do the same, so migration seeds are checked too
  for (const f of readdirSync("db/migrations").filter((x) => x.endsWith(".sql")).sort())
    await setup.query(readFileSync(join("db/migrations", f), "utf8"));
  db = await import("../lib/db");
  company = await import("../lib/company");
  documents = await import("../lib/documents");
  const role = (await q(`select id from roles where is_admin limit 1`)).rows[0].id;
  userId = (await q(`insert into users (username, display_name, password_hash, role_id) values ('boss','boss','x',$1) returning id`, [role])).rows[0].id;
  clientId = (await q(`insert into clients (name) values ('عميل') returning id`)).rows[0].id;
});
after(async () => { await setup.end(); await db?.pool.end(); });

const draft = (vatRate = 15) => documents.saveDraft({
  docType: "quote", title: "عرض", issueDate: "2026-01-01", vatRate, client: { id: clientId, name: "عميل" }, meta: {},
  items: [{ description: "بند", unit: "عدد", quantity: 1, unitPrice: 100 }], clauses: [],
} as unknown as DocumentInput, userId);

test("a fresh install (schema.sql + every migration) carries no company identity, people, or city data", async () => {
  const s = (await q(`select * from company_settings where id = 1`)).rows[0];
  assert.equal(s.company_name, "");
  for (const k of ["tax_legal_name", "vat_number", "cr_number", "address", "phone", "email", "signer_name", "signer_phone",
                   "letterhead_url", "signature_url", "stamp_url", "tech_signature_url", "bank_iban", "logo_url", "logo_header_url", "configured_at"])
    assert.equal(s[k], null, `${k} should be empty on a fresh install`);
  assert.equal(Number((await q(`select count(*) n from civil_defense_supports`)).rows[0].n), 0, "no seeded civil-defense shifts");
  assert.equal(Number((await q(`select count(*) n from field_options where kind = 'location'`)).rows[0].n), 0, "no seeded neighbourhoods");
  const p = await company.loadCompany();
  assert.deepEqual(identityGaps(p), ["اسم المنشأة", "الاسم النظامي", "رقم السجل التجاري", "الرقم الضريبي"]);
  assert.equal((await company.companyBrand()).name, PRODUCT_NAME);
});

test("confirming a document is refused (409) until the company identity is complete", async () => {
  const id = await draft();
  await assert.rejects(documents.confirmDocument(id), (e: { status?: number; message?: string }) => e.status === 409 && /بيانات المنشأة ناقصة/.test(e.message ?? ""));
  assert.equal((await q(`select status from documents where id = $1`, [id])).rows[0].status, "draft");
  await company.updateCompany(company.checkCompanyInput(FULL, 15));
  const done = await documents.confirmDocument(id);
  assert.match(done.serialNumber, /^QUO-\d{4}-\d{4}$/);
});

test("validation: VAT required when VAT applies, valid CR/IBAN/email/prefix, name required", () => {
  const bad = (patch: Record<string, unknown>, rate = 15) => assert.throws(() => company.checkCompanyInput({ ...FULL, ...patch }, rate), { status: 400 });
  bad({ vatNumber: "" });
  bad({ vatNumber: "310000000000001" });              // must end with 3
  bad({ crNumber: "123" });
  bad({ bankIban: IBAN.slice(0, -1) + "8" });          // checksum fails
  bad({ email: "not-an-email" });
  bad({ quotePrefix: "q-1" });
  bad({ companyName: "  " });
  assert.equal(company.checkCompanyInput({ ...FULL, vatNumber: "" }, 0).vatNumber, "", "empty VAT is accepted when the VAT rate is 0");
  const ok = company.checkCompanyInput({ ...FULL, vatNumber: " ٣٠٠٠٠٠٠٠٠٠٠٠٠٠٣ ", bankIban: "sa03 8000 0000 6080 1016 7519", quotePrefix: "ofr" }, 15);
  assert.deepEqual([ok.vatNumber, ok.bankIban, ok.quotePrefix], [VAT, IBAN, "OFR"]);
});

test("IBAN check (ISO 13616 mod-97) and the bank guard for claim letters", async () => {
  assert.equal(ibanError(IBAN), null);
  assert.match(ibanError("GB82WEST12345698765432") ?? "", /SA/);
  assert.match(ibanError("SA03800000006080101675") ?? "", /24/);
  assert.match(ibanError("SA1380000000608010167519") ?? "", /التحقق/);
  assert.deepEqual(bankGaps({ bankBeneficiary: "", bankName: "", bankIban: "" }), ["اسم المستفيد", "اسم البنك", "رقم الآيبان"]);
  await assert.rejects(company.requireBankDetails(), (e: { status?: number; message?: string }) => e.status === 409 && /البنك/.test(e.message ?? ""));
  await company.updateCompany(company.checkCompanyInput({ ...FULL, bankBeneficiary: "شركة اختبار", bankName: "بنك اختبار", bankIban: IBAN }, 15));
  assert.equal((await company.requireBankDetails()).bankIban, IBAN);
});

test("configured_at follows completeness; changed fields are reported for the audit log", async () => {
  const r = await company.updateCompany(company.checkCompanyInput({ ...FULL, crNumber: "", bankBeneficiary: "شركة اختبار", bankName: "بنك اختبار", bankIban: IBAN }, 15));
  assert.deepEqual(r.changed, ["crNumber"]);
  assert.equal(r.profile.configuredAt, null, "incomplete identity clears configured_at");
  const r2 = await company.updateCompany(company.checkCompanyInput({ ...FULL, bankBeneficiary: "شركة اختبار", bankName: "بنك اختبار", bankIban: IBAN }, 15));
  assert.ok(r2.profile.configuredAt);
});

test("061 backfill marks an existing, filled-in server configured and leaves its values untouched", async () => {
  await q(`update company_settings set company_name = 'شركة قائمة', tax_legal_name = 'قائمة', vat_number = $1, cr_number = $2, phone = '0500000000',
             configured_at = null, logo_url = null, logo_header_url = null, bank_iban = null where id = 1`, [VAT, CR]);
  await q(`delete from data_migrations where name = '061_company_identity'`);
  await q(readFileSync("db/migrations/061_company_identity.sql", "utf8"));
  const s = (await q(`select * from company_settings where id = 1`)).rows[0];
  assert.ok(s.configured_at);
  assert.deepEqual([s.company_name, s.vat_number, s.phone, s.logo_url, s.logo_header_url, s.bank_iban],
    ["شركة قائمة", VAT, "0500000000", null, null, null], "values untouched; no logo is invented");
  // a blank (fresh) row is not marked configured by the same backfill
  await q(`update company_settings set company_name = '', vat_number = null, configured_at = null, logo_url = null where id = 1`);
  await q(`delete from data_migrations where name = '061_company_identity'`);
  await q(readFileSync("db/migrations/061_company_identity.sql", "utf8"));
  const blank = (await q(`select configured_at, logo_url from company_settings where id = 1`)).rows[0];
  assert.deepEqual([blank.configured_at, blank.logo_url], [null, null]);
});

test("display helpers: neutral product name and quoted company name in legal text", () => {
  assert.equal(brandName("  "), PRODUCT_NAME);
  assert.equal(brandName("شركة س"), "شركة س");
  assert.equal(quotedCompany("شركة النور للمصاعد"), 'شركة "النور للمصاعد"');
  assert.equal(quotedCompany("النور"), '"النور"');
});

/* ---------- repo scan: no company's real identity in code, schema, migrations or deploy files ---------- */
// Nothing identifying is written here in plain text. Every word, every pair of adjacent words and every domain in a
// scanned file is hashed and compared with the SHA-256 of a former company's names, signer, supplier, bank and domains;
// numeric identifiers (VAT, CR, phone) likewise. No Saudi IBAN-shaped value may appear at all, so none needs listing.
const TEXT_HASHES = new Set([
  "e681621b92f460fd6f013305989a61aab59eb2c17af57c9b63d18894f0e0eaa7", "ef60bbd1ab8bea49885a4c318f2d2ad52345d1f89b3b4bbed653699e573afacb",
  "3d4796b35db95b4f4cdc7c5e58ead9b0a69ed026c134c1413fef27b37c811598", "601063c5df8132bd4613177afad6f24da15009ed00190dd502f5099084ecf9c1",
  "6d44271bb2c874d1dbcbc0cfcbae4e8ea2761b2458f5b5ee1c39ef14dfc28c31", "3a0d3172c3135760fee4cd6c2b6c473eaa45de54a4a9f91f467492b5523de9cb",
  "d951a713fae864273ef4fccf290ebb83071ed79ffb36077ba89512474b6c6b78",
]);
/** words, adjacent word pairs and domains of a text (what TEXT_HASHES is compared against) */
function textTerms(text: string): string[] {
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  const pairs = words.slice(1).map((w, i) => `${words[i]} ${w}`);
  const domains = (text.match(/[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi) ?? []).flatMap((d) => {
    const parts = d.toLowerCase().split(".");
    return parts.slice(0, -1).map((_, i) => parts.slice(i).join("."));       // a.b.c -> a.b.c, b.c
  });
  return [...words.map((w) => w.toLowerCase()), ...pairs, ...domains];
}
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const SCAN_DIRS = ["app", "components", "lib", "db", "deploy", "scripts", "public"];
const SKIP_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip", ".woff", ".woff2"]);
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : SKIP_EXT.has(extname(n).toLowerCase()) ? [] : [p];
  });
}
// SHA-256 of the previously hard-coded VAT number, CR number and phone (with and without the leading 0)
const FORBIDDEN_NUMBER_HASHES = new Set([
  "1c76e612a14f1f2bcd4c0f3c704c815f48fafc6b151265a0286226c827a79c41",
  "701f8e5aa03b638b4300cb09eca1a3dcd87165dde59416d8102a3fa55ae08b7f",
  "cb0d03481f3bdbfa645afc4ca21b8574df866cd7caafe27ec2c9273b7404c330",
  "722b4248d3ec1614c78b8716578ec9d0701d979115596658bc018292901488f5",
]);

test("repo scan: no hard-coded company identity or static brand files in app/, components/, lib/, db/, deploy/", () => {
  const hits: string[] = [];
  for (const f of SCAN_DIRS.flatMap(files)) {
    const text = readFileSync(f, "utf8");
    if (textTerms(text).some((t) => TEXT_HASHES.has(sha(t)))) hits.push(`${f}: former company name, person or domain`);
    if (/\bSA\d{2}[0-9A-Z]{20}\b/.test(text)) hits.push(`${f}: Saudi IBAN-shaped value`);
    // no static brand files: images come only from uploads (/api/brand/<slot>); a bare /brand/ path or public/brand is a regression
    if (/(?<![A-Za-z0-9_])\/brand\/|public\/brand/.test(text)) hits.push(`${f}: static /brand/ path`);
    for (const m of text.matchAll(/(?:\+?966|\b0)?5\d{8}\b|\b\d{10,15}\b/g)) {
      const digits = m[0].replace(/\D/g, "");
      const variants = [digits, digits.replace(/^966/, "0"), digits.replace(/^0/, "")];
      if (variants.some((v) => FORBIDDEN_NUMBER_HASHES.has(sha(v)))) hits.push(`${f}: identity number`);
    }
  }
  assert.deepEqual(hits, []);
  assert.ok(!existsSync("public/brand"), "public/brand must not exist");
});

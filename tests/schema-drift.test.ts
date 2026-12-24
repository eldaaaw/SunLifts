import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { Pool } from "pg";

// db/schema.sql (what a fresh install runs) must contain everything the migrations build (what existing servers run).
// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.SCHEMA_TEST_DATABASE_URL;
if (!url || !/^elevator_schema_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set SCHEMA_TEST_DATABASE_URL to a dedicated elevator_schema_test_* database; its schema will be reset.");
const pool = new Pool({ connectionString: url, max: 1 });
pool.on("connect", (c) => { c.on("notice", () => {}); });   // "already exists, skipping" notices are expected

const MIGRATIONS = readdirSync("db/migrations").filter((f) => f.endsWith(".sql")).sort();

/** Everything that defines the schema, one normalised line per object (column order and OIDs ignored) */
const SNAPSHOT = [
  `select 'TABLE '||c.relname||' rls='||c.relrowsecurity from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','p')`,
  `select 'VIEW '||c.relname||' '||md5(pg_get_viewdef(c.oid)) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('v','m')`,
  `select 'COL '||a.attrelid::regclass||'.'||a.attname||' '||format_type(a.atttypid,a.atttypmod)||' notnull='||a.attnotnull||' def='||coalesce(pg_get_expr(d.adbin,d.adrelid),'')||' identity='||a.attidentity::text||' gen='||a.attgenerated::text
     from pg_attribute a join pg_class c on c.oid=a.attrelid left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
    where c.relnamespace='public'::regnamespace and c.relkind='r' and a.attnum>0 and not a.attisdropped`,
  `select 'CON '||conrelid::regclass||' '||conname||' '||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace`,
  `select 'IDX '||indexname||' '||indexdef from pg_indexes where schemaname='public'`,
  `select 'TRG '||tgrelid::regclass||' '||tgname||' '||pg_get_triggerdef(oid) from pg_trigger where not tgisinternal`,
  `select 'FN '||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(pg_get_functiondef(p.oid)) from pg_proc p where p.pronamespace='public'::regnamespace`,
  `select 'ENUM '||t.typname||' '||string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_type t join pg_enum e on e.enumtypid=t.oid where t.typnamespace='public'::regnamespace group by t.typname`,
  `select 'POL '||tablename||' '||policyname||' '||cmd||' '||coalesce(qual,'')||' '||coalesce(with_check,'') from pg_policies where schemaname='public'`,
  `select 'SEQ '||sequencename||' '||data_type||' '||increment_by from pg_sequences where schemaname='public'`,
  `select 'EXT '||extname from pg_extension`,
];
async function snapshot(): Promise<string[]> {
  const out: string[] = [];
  for (const q of SNAPSHOT) for (const r of (await pool.query(q)).rows) out.push(Object.values(r)[0] as string);
  return out.sort();
}
function assertSame(a: string[], b: string[], what: string) {
  const sa = new Set(a), sb = new Set(b);
  const onlyA = a.filter((x) => !sb.has(x)), onlyB = b.filter((x) => !sa.has(x));
  assert.ok(onlyA.length === 0 && onlyB.length === 0,
    `${what}\n  only in schema.sql:\n    ${onlyA.join("\n    ") || "-"}\n  only after migrations:\n    ${onlyB.join("\n    ") || "-"}`);
}
async function applyMigrations() {
  for (const f of MIGRATIONS) {
    try { await pool.query(readFileSync(`db/migrations/${f}`, "utf8")); }
    catch (e) { throw new Error(`migration ${f} failed: ${(e as Error).message}`); }
  }
}

let fresh: string[];
before(async () => { await pool.query("drop schema public cascade; create schema public"); });
after(async () => { await pool.end(); });

test("db/schema.sql applies cleanly on an empty database (what a fresh Docker install runs)", async () => {
  await pool.query(readFileSync("db/schema.sql", "utf8"));
  fresh = await snapshot();
  assert.ok(fresh.some((l) => l.startsWith("TABLE ")), "schema created tables");
});

test(`every migration (${MIGRATIONS.length}) applies on top of schema.sql and adds nothing schema.sql lacks`, async () => {
  assert.ok(fresh, "previous test must pass first");
  await applyMigrations();
  assertSame(fresh, await snapshot(),
    "db/schema.sql has drifted from db/migrations: copy the missing objects into schema.sql (or the migration into it) in the same commit");
});

test("migrations are idempotent: a second full run changes nothing", async () => {
  const once = await snapshot();
  await applyMigrations();
  assertSame(once, await snapshot(), "re-running the migrations changed the schema");
});

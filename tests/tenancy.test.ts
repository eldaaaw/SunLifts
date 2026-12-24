import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Pool, type PoolClient } from "pg";

// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.TENANCY_TEST_DATABASE_URL;
if (!url || !/^elevator_tenancy_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set TENANCY_TEST_DATABASE_URL to a dedicated elevator_tenancy_test_* database; its schema will be reset.");

const pool = new Pool({ connectionString: url, max: 4 });
pool.on("connect", (c) => { c.on("notice", () => {}); });
const q = (sql: string, p: unknown[] = []) => pool.query(sql, p);
const GLOBAL = ["auth_throttle", "data_migrations", "sessions", "tenants", "verification_codes"];
// global (read before the tenant is known, no RLS) but each row records its tenant, tied to the user by a composite FK
const TENANT_TAGGED = ["sessions", "verification_codes"];
// A non-owner role without BYPASSRLS: what the runtime role will be from Phase 4A step 3. The owner bypasses RLS.
const ROLE = "elevator_rls_test";
let A: string, B: string, DEF: string;

before(async () => {
  await q("drop schema public cascade; create schema public");
  await q(readFileSync("db/schema.sql", "utf8"));
  for (const f of ["001_multi_tenancy.sql"]) await q(readFileSync(`db/migrations/${f}`, "utf8"));   // re-run: must be a no-op
  await q(`do $$ begin create role ${ROLE} nologin nosuperuser nobypassrls; exception when duplicate_object then null; end $$`);
  await q(`grant usage on schema public to ${ROLE}; grant select, insert, update, delete on all tables in schema public to ${ROLE};
           grant usage, select on all sequences in schema public to ${ROLE}; grant execute on all functions in schema public to ${ROLE}`);
  DEF = (await q(`select id from tenants where slug = 'default'`)).rows[0].id;
  A = (await q(`select create_tenant('alpha', 'شركة ألفا')`)).rows[0].create_tenant;
  B = (await q(`select create_tenant('beta', 'شركة بيتا')`)).rows[0].create_tenant;
});
after(async () => {
  await q(`drop owned by ${ROLE}`).catch(() => {});
  await q(`drop role if exists ${ROLE}`).catch(() => {});   // still granted in another database: harmless, reused next run
  await pool.end();
});

/** runs fn as the non-owner role with app.tenant_id bound for this transaction only (null = nothing bound) */
async function asTenant<T>(tenant: string | null, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(`set local role ${ROLE}`);
    if (tenant) await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}
/** owner insert into a given tenant (as the app will do with a bound context) */
const ownerIn = async (tenant: string, sql: string, p: unknown[] = []) => {
  const c = await pool.connect();
  try {
    await c.query("begin"); await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
    const r = await c.query(sql, p); await c.query("commit"); return r;
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
};

test("every data table carries tenant_id (not null, FK, index) and the isolation policy; only the global tables do not", async () => {
  const tables = (await q(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1`)).rows.map((r) => r.relname as string);
  const missing: string[] = [];
  for (const t of tables.filter((x) => !GLOBAL.includes(x))) {
    const col = (await q(`select is_nullable, column_default from information_schema.columns where table_name = $1 and column_name = 'tenant_id'`, [t])).rows[0];
    const pol = (await q(`select qual, with_check from pg_policies where tablename = $1 and policyname = 'tenant_isolation'`, [t])).rows[0];
    const fk = (await q(`select 1 from pg_constraint where conrelid = $1::regclass and contype = 'f' and confrelid = 'tenants'::regclass`, [t])).rowCount;
    if (!col || col.is_nullable !== "NO" || !/insert_tenant_id\(\)/.test(col.column_default ?? "") || !pol || !/current_tenant_id\(\)/.test(pol.qual) || !fk) missing.push(t);
  }
  assert.deepEqual(missing, []);
  for (const t of GLOBAL.filter((x) => !TENANT_TAGGED.includes(x))) assert.equal((await q(`select 1 from information_schema.columns where table_name = $1 and column_name = 'tenant_id'`, [t])).rowCount, 0, t);
  for (const t of TENANT_TAGGED) {
    assert.equal((await q(`select is_nullable from information_schema.columns where table_name = $1 and column_name = 'tenant_id'`, [t])).rows[0].is_nullable, "NO", t);
    assert.equal((await q(`select 1 from pg_policies where tablename = $1`, [t])).rowCount, 0, t);
    assert.equal((await q(`select relrowsecurity from pg_class where oid = $1::regclass`, [t])).rows[0].relrowsecurity, false, t);
  }
  const views = (await q(`select relname, reloptions from pg_class where relnamespace = 'public'::regnamespace and relkind = 'v' order by 1`)).rows;
  assert.ok(views.length >= 3 && views.every((v) => (v.reloptions ?? []).includes("security_invoker=true")), "views run as the caller");
});

test("every foreign key between tenant tables is composite: a row cannot reference another tenant's row, even with a valid UUID", async () => {
  const single = (await q(`select conrelid::regclass::text t, conname from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace
                             and array_length(conkey, 1) = 1 and confrelid <> 'tenants'::regclass`)).rows.map((r) => r.t);
  assert.deepEqual(single, [], "no single-column FK between tenant data (sessions -> users is composite too)");
  const clientA = (await ownerIn(A, `insert into clients (name) values ('عميل أ') returning id`)).rows[0].id;
  await assert.rejects(ownerIn(B, `insert into buildings (client_id, name) values ($1, 'مبنى')`, [clientA]), /foreign key/, "B cannot attach a building to A's client");
  const building = (await ownerIn(A, `insert into buildings (client_id, name) values ($1, 'مبنى')`, [clientA]));
  assert.equal(building.rowCount, 1);
  // ON DELETE SET NULL clears only the referencing column, never tenant_id
  const role = (await q(`select id from roles where tenant_id = $1 and is_admin`, [A])).rows[0].id;
  const u = (await ownerIn(A, `insert into users (username, display_name, password_hash, role_id) values ('creator', 'c', 'x', $1) returning id`, [role])).rows[0].id;
  const task = (await ownerIn(A, `insert into tasks (title, due_date, created_by) values ('مهمة', current_date, $1) returning id`, [u])).rows[0].id;
  await q(`delete from users where id = $1`, [u]);
  assert.deepEqual((await q(`select created_by, tenant_id from tasks where id = $1`, [task])).rows[0], { created_by: null, tenant_id: A });
});

test("RLS through a non-owner role: only the bound tenant's rows; nothing when unbound; writes into another tenant are refused", async () => {
  await ownerIn(A, `insert into clients (name) values ('عميل ألفا 2')`);
  await ownerIn(B, `insert into clients (name) values ('عميل بيتا')`);
  const names = (tenant: string | null) => asTenant(tenant, async (c) => (await c.query(`select name from clients order by name`)).rows.map((r) => r.name));
  assert.ok((await names(A)).every((n: string) => n.includes("أ") || n.includes("ألفا")));
  assert.deepEqual(await names(B), ["عميل بيتا"]);
  assert.deepEqual(await names(null), [], "no tenant bound: fail closed");
  await assert.rejects(asTenant(A, (c) => c.query(`insert into clients (tenant_id, name) values ($1, 'تسلل')`, [B])), /row-level security/);
  const updated = await asTenant(A, async (c) => (await c.query(`update clients set name = 'x' where tenant_id = $1`, [B])).rowCount);
  assert.equal(updated, 0, "B's rows are invisible to A's updates");
  // own tenant row is readable, others are not
  assert.deepEqual(await asTenant(A, async (c) => (await c.query(`select slug from tenants`)).rows.map((r) => r.slug)), ["alpha"]);
});

test("views follow RLS: contract_balances shows only the bound tenant's contracts", async () => {
  const contract = async (tenant: string) => {
    const client = (await ownerIn(tenant, `insert into clients (name) values ('عميل عقد') returning id`)).rows[0].id;
    const id = (await ownerIn(tenant, `insert into documents (root_id, doc_type, status, client_id, title, meta, subtotal, total)
      values (gen_random_uuid(), 'contract', 'draft', $1, 'عقد', '{}', 1000, 1150) returning id`, [client])).rows[0].id;
    await q(`update documents set root_id = id where id = $1`, [id]);
    await q(`update documents set status = 'confirmed', confirmed_at = now(), serial_number = $2 where id = $1`, [id, `S-${id.slice(0, 6)}`]);
    return id;
  };
  const a = await contract(A), b = await contract(B);
  const seen = (t: string) => asTenant(t, async (c) => (await c.query(`select root_id from contract_balances`)).rows.map((r) => r.root_id));
  assert.deepEqual(await seen(A), [a]);
  assert.deepEqual(await seen(B), [b]);
});

test("per-tenant uniqueness and numbering: same username and serials in two tenants; counters start fresh per tenant", async () => {
  const role = async (t: string) => (await q(`select id from roles where tenant_id = $1 and is_admin`, [t])).rows[0].id;
  await ownerIn(A, `insert into users (username, display_name, password_hash, role_id) values ('admin', 'a', 'x', $1)`, [await role(A)]);
  await ownerIn(B, `insert into users (username, display_name, password_hash, role_id) values ('admin', 'b', 'x', $1)`, [await role(B)]);
  await assert.rejects(ownerIn(B, `insert into users (username, display_name, password_hash, role_id) values ('ADMIN', 'b2', 'x', $1)`, [await role(B)]), /duplicate key/);
  const elevator = async (t: string) => {
    const c = (await ownerIn(t, `insert into clients (name) values ('م') returning id`)).rows[0].id;
    const b = (await ownerIn(t, `insert into buildings (client_id, name) values ($1, 'ب') returning id`, [c])).rows[0].id;
    return (await ownerIn(t, `insert into elevators (building_id, name_or_number) values ($1, '1') returning serial_number`, [b])).rows[0].serial_number;
  };
  assert.deepEqual([await elevator(A), await elevator(A), await elevator(B)], ["E-1500", "E-1501", "E-1500"]);
  const ticket = async (t: string) => (await ownerIn(t, `insert into tickets (client, location, description, priority) values ('ع', 'م', 'و', 'normal') returning number`)).rows[0].number;
  assert.deepEqual([await ticket(A), await ticket(B), await ticket(A)], [1001, 1001, 1002]);
  const serial = async (t: string) => (await ownerIn(t, `select next_serial_value('quote', 2026) v`)).rows[0].v;
  assert.deepEqual([await serial(A), await serial(B), await serial(A)], [1, 1, 2]);
});

test("rows written by triggers and jobs take the source row's tenant, not the (absent) context", async () => {
  // storage cleanup queue
  const ins = (await ownerIn(B, `insert into inspections (serial) values ('INS-B-1') returning id`)).rows[0].id;
  await ownerIn(B, `insert into stored_files (key, mime, size, sha256, data) values ('inspection-photos/x1', 'image/png', 1, $1, '\\x00')`, ["0".repeat(64)]);
  await ownerIn(B, `insert into inspection_photos (inspection_id, mime, size, storage_key, sha256) values ($1, 'image/png', 1, 'inspection-photos/x1', $2)`, [ins, "0".repeat(64)]);
  await q(`delete from inspection_photos where inspection_id = $1`, [ins]);                     // no context bound
  assert.equal((await q(`select tenant_id from storage_gc where key = 'inspection-photos/x1'`)).rows[0].tenant_id, B);
  // monthly visits generated by the cron function (no context) belong to the contract's tenant, using its own start month
  const client = (await ownerIn(B, `insert into clients (name) values ('عميل زيارات') returning id`)).rows[0].id;
  const doc = (await ownerIn(B, `insert into documents (root_id, doc_type, status, client_id, title, meta, subtotal, total, issue_date)
    values (gen_random_uuid(), 'contract', 'draft', $1, 'عقد', '{"startDate":"2026-01-01","endDate":"2099-12-31","elevatorsCount":1}', 1000, 1150, '2026-01-01') returning id`, [client])).rows[0].id;
  await q(`update documents set root_id = id where id = $1`, [doc]);
  await q(`update documents set status = 'confirmed', confirmed_at = now(), serial_number = 'V-1' where id = $1`, [doc]);
  await q(`select generate_monthly_visits()`);
  const v = (await q(`select tenant_id, count(*) n from monthly_visits where contract_root_id = $1 group by tenant_id`, [doc])).rows;
  assert.equal(v.length, 1);
  assert.equal(v[0].tenant_id, B);
  const hist = (await q(`select distinct h.tenant_id from visit_history h join monthly_visits m on m.id = h.visit_id where m.contract_root_id = $1`, [doc])).rows;
  assert.deepEqual(hist.map((r) => r.tenant_id), [B]);
  assert.equal((await q(`select tenant_id from contract_tracking where root_id = $1`, [doc])).rows[0].tenant_id, B);
  // invoice VAT default comes from the invoice's own tenant settings
  await q(`update company_settings set vat_rate = 0 where tenant_id = $1`, [A]);
  const clientA = (await ownerIn(A, `insert into clients (name) values ('عميل مطالبة') returning id`)).rows[0].id;
  const inv = (await ownerIn(A, `insert into invoices (client_id, amount) values ($1, 100) returning vat_rate`, [clientA])).rows[0];
  assert.equal(Number(inv.vat_rate), 0);
});

test("create_tenant seeds exactly what a fresh install seeds (roles, options, units, settings, catalog, blank company)", async () => {
  const seed = async (t: string) => (await q(`
    select 'role ' || name || ' ' || is_admin || ' ' || array_to_string(array(select unnest(permissions) order by 1), ',') s from roles where tenant_id = $1
    union all select 'opt ' || kind || ' ' || value from field_options where tenant_id = $1
    union all select 'unit ' || name from units where tenant_id = $1
    union all select 'setting ' || key || ' ' || value::text from app_settings where tenant_id = $1 and key in ('monthly_visits_start', 'payroll')
    union all select 'catalog ' || description || ' ' || unit || ' ' || unit_price || ' ' || category from catalog_items where tenant_id = $1
    union all select 'company [' || company_name || '] ' || coalesce(vat_number, '-') || ' ' || serial_prefixes::text || ' ' || vat_rate from company_settings where tenant_id = $1
    order by 1`, [t])).rows.map((r) => r.s);
  const fresh = await seed(DEF), created = await seed((await q(`select create_tenant('gamma', 'شركة جاما')`)).rows[0].create_tenant);
  assert.ok(fresh.length >= 37);
  assert.deepEqual(created, fresh);
  await assert.rejects(q(`select create_tenant('Bad Slug!', 'x')`), /check constraint/);
});

/* ---------- step 3: enforcement ---------- */
const APP = "elevator_app";
async function asApp<T>(tenant: string | null, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(`set local role ${APP}`);
    if (tenant) await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}

test("the runtime role elevator_app: no superuser, no BYPASSRLS, owns nothing; FORCE RLS on every tenant data table", async () => {
  const r = (await q(`select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname = $1`, [APP])).rows[0];
  assert.deepEqual(r, { rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false });
  assert.equal(Number((await q(`select count(*) n from pg_class where relowner = (select oid from pg_roles where rolname = $1)`, [APP])).rows[0].n), 0);
  const notForced = (await q(`select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
                                 and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id')
                                 and not c.relforcerowsecurity order by 1`)).rows.map((x) => x.relname);
  assert.deepEqual(notForced, ["sessions", "tv_links", "verification_codes"], "only the global sessions / verification_codes tables and tv_links (read by the TV-code lookup as owner) are not forced");
});

test("strict inserts: without a bound tenant, inserting tenant data fails instead of landing in a default tenant", async () => {
  await assert.rejects(asApp(null, (c) => c.query(`insert into clients (name) values ('بلا مستأجر')`)), /no tenant is bound/);
  const ok = await asApp(A, async (c) => (await c.query(`insert into clients (name) values ('بمستأجر') returning tenant_id`)).rows[0].tenant_id);
  assert.equal(ok, A);
});

test("runtime role limits: cannot write tenants or create tenants; may call the narrow lookups; PUBLIC may not", async () => {
  await assert.rejects(asApp(A, (c) => c.query(`update tenants set name = 'x'`)), /permission denied/);
  await assert.rejects(asApp(A, (c) => c.query(`insert into tenants (slug, name) values ('evil', 'x')`)), /permission denied/);
  await assert.rejects(asApp(null, (c) => c.query(`select create_tenant('evil2', 'x')`)), /permission denied/);
  assert.equal(await asApp(null, async (c) => (await c.query(`select id from tenant_by_slug('alpha')`)).rows[0].id), A, "login lookup works before a tenant is bound");
  assert.equal(await asApp(null, async (c) => (await c.query(`select count(*)::int n from tenants`)).rows[0].n), 0, "the tenants table itself stays invisible");
  const publicExec = (await q(`select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
                                 and has_function_privilege('public', p.oid, 'execute') order by 1`)).rows.map((x) => x.proname);
  assert.deepEqual(publicExec, [], "no SECURITY DEFINER function is executable by PUBLIC");
  const searchPaths = (await q(`select p.proname, p.proconfig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef order by 1`)).rows;
  assert.ok(searchPaths.length >= 4 && searchPaths.every((x) => (x.proconfig ?? []).some((c: string) => c.startsWith("search_path=public, pg_temp"))), "fixed search_path");
});

test("Guardrail 1: lib/db.ts refuses a role that can bypass RLS, and works as elevator_app", async () => {
  const lib = await import("../lib/db");
  process.env.DATABASE_URL = url;                                   // this suite's admin (superuser) URL
  await assert.rejects(lib.unbound.query("select 1"), (e: Error) => e instanceof lib.PrivilegedRoleError && /superuser/.test(e.message));
  await assert.rejects(lib.withTenant(A, () => lib.db.query("select 1")), lib.PrivilegedRoleError);
  await lib.endPool();
  await q(`alter role ${APP} login password 'elevator_app_local'`);
  const u = new URL(url!); u.username = APP; u.password = "elevator_app_local";
  process.env.DATABASE_URL = u.toString();
  assert.equal((await lib.unbound.query("select current_user as u")).rows[0].u, APP);
  assert.equal(await lib.withTenant(A, async () => (await lib.db.query(`select slug from tenants`)).rows[0].slug), "alpha");
  await assert.rejects(lib.db.query("select 1"), lib.TenantUnboundError, "no tenant bound outside a request: refused");
  await lib.endPool();
});

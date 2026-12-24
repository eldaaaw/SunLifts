-- =====================================================================
-- 003: فرض العزل (Phase 4A، الخطوة 3). آمن لو أُعيد.
--  - elevator_app: دور التشغيل الذي يتصل به التطبيق. ليس مالكاً لأي جدول، بلا SUPERUSER ولا BYPASSRLS، فتسري عليه
--    سياسات tenant_isolation دائماً. يُنشأ هنا بلا دخول (NOLOGIN)؛ كلمة مروره ودخوله يضبطهما install.sh / update.sh
--    (APP_DB_PASSWORD في .env)، ولا تُكتب كلمة مرور في ترحيل. lib/db.ts يرفض العمل إن كان الدور المتصل يتجاوز RLS.
--  - FORCE ROW LEVEL SECURITY على كل جداول المستأجرين: حتى المالك (غير المشرف) لا يتجاوز السياسات. يُستثنى tenants وtv_links:
--    تقرؤهما دوال البحث SECURITY DEFINER (بصلاحية المالك) قبل معرفة المستأجر، ودور التشغيل خاضع لسياستهما على كل حال.
--  - sessions وauth_throttle (ومن الخطوة 4B.5 verification_codes) جداول عامة تُقرأ قبل معرفة المستأجر: بلا RLS، ودور التشغيل
--    يملك القراءة والكتابة فيها.
--  - insert_tenant_id() صارم: إدراج بلا مستأجر مربوط خطأ (لا رجوع إلى «default»).
-- =====================================================================
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'elevator_app') then
    create role elevator_app nologin nosuperuser nobypassrls nocreatedb nocreaterole noinherit;
  end if;
end $$;
alter role elevator_app nosuperuser nobypassrls nocreatedb nocreaterole;

grant usage on schema public to elevator_app;
grant select, insert, update, delete on all tables in schema public to elevator_app;
grant usage, select on all sequences in schema public to elevator_app;
grant execute on all functions in schema public to elevator_app;
alter default privileges in schema public grant select, insert, update, delete on tables to elevator_app;
alter default privileges in schema public grant usage, select on sequences to elevator_app;
alter default privileges in schema public grant execute on functions to elevator_app;
-- لا يكتب التطبيق في جدول المستأجرين ولا ينشئ منشأة (الإنشاء بدور الإدارة: scripts/create-tenant.ts)
revoke insert, update, delete on tenants from elevator_app;
revoke execute on function create_tenant(text, text) from elevator_app;
revoke all on data_migrations from elevator_app;

alter table sessions      disable row level security;
alter table auth_throttle disable row level security;

create or replace function insert_tenant_id() returns uuid language plpgsql stable as $$
declare t uuid := current_tenant_id();
begin
  if t is null then
    raise exception 'no tenant is bound for this insert (app.tenant_id)' using errcode = '42501';
  end if;
  return t;
end $$;

do $$
declare t text;
begin
  for t in select c.relname from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
              and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped)
              and c.relname not in ('sessions', 'tv_links', 'verification_codes')
            order by c.relname loop
    execute format('alter table %I force row level security', t);
  end loop;
end $$;

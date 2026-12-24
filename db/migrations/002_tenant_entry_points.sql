-- =====================================================================
-- 002: مداخل ما قبل معرفة المستأجر (Phase 4A، الخطوة 2). آمن لو أُعيد.
--  - sessions.tenant_id: الجلسة تحدد مستأجر الطلب (lib/request-tenant.ts). مفتاح مركّب إلى users فلا تختلف عنه.
--  - tv_links: رمز شاشة المكتب لكل مستأجر (كان في app_settings). البحث بالرمز عبر tenant_by_tv_code.
--  - دوال SECURITY DEFINER ضيقة لما يُحتاج قبل ربط مستأجر: tenant_by_slug (الدخول برمز المنشأة)، active_tenant_ids
--    (المهام الدورية تمر على المستأجرين واحداً واحداً)، sole_tenant_id (تثبيت بمنشأة واحدة)، tenant_by_tv_code.
--    مسار بحث ثابت (search_path)، ولا تنفيذ لعامة الأدوار؛ دور التشغيل يُمنح التنفيذ في الخطوة 3.
-- =====================================================================
alter table sessions add column if not exists tenant_id uuid;
update sessions s set tenant_id = u.tenant_id from users u where u.id = s.user_id and s.tenant_id is null;
delete from sessions where tenant_id is null;
alter table sessions alter column tenant_id set not null;
do $$
begin
  if exists (select 1 from pg_constraint where conrelid = 'sessions'::regclass and conname = 'sessions_user_id_fkey' and array_length(conkey, 1) = 1) then
    alter table sessions drop constraint sessions_user_id_fkey;
    alter table sessions add constraint sessions_user_id_fkey foreign key (tenant_id, user_id) references users (tenant_id, id) on delete cascade;
  end if;
end $$;
create index if not exists sessions_tenant_idx on sessions (tenant_id);

create table if not exists tv_links (
  tenant_id  uuid primary key default insert_tenant_id(),
  code       text not null unique,
  updated_at timestamptz not null default now(),
  constraint tv_links_tenant_fk foreign key (tenant_id) references tenants (id)   -- الاسم نفسه الذي يضعه 001 لكل جدول مستأجر
);
create index if not exists tv_links_tenant_idx on tv_links (tenant_id);
alter table tv_links enable row level security;
drop policy if exists tenant_isolation on tv_links;
create policy tenant_isolation on tv_links using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
insert into tv_links (tenant_id, code)
  select tenant_id, value #>> '{}' from app_settings where key = 'tv_board_token' and coalesce(value #>> '{}', '') <> ''
on conflict (tenant_id) do nothing;
delete from app_settings where key = 'tv_board_token';

create or replace function tenant_by_slug(p_slug text) returns table (id uuid, name text, status text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.name, t.status from tenants t where t.slug = lower(btrim(p_slug))
$$;
create or replace function active_tenant_ids() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select t.id from tenants t where t.status = 'active' order by t.created_at, t.id
$$;
create or replace function sole_tenant_id() returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when count(*) = 1 then (array_agg(t.id))[1] end from tenants t where t.status = 'active'
$$;
create or replace function tenant_by_tv_code(p_code text) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select l.tenant_id from tv_links l join tenants t on t.id = l.tenant_id where l.code = p_code and t.status = 'active'
$$;
revoke all on function tenant_by_slug(text), active_tenant_ids(), sole_tenant_id(), tenant_by_tv_code(text) from public;

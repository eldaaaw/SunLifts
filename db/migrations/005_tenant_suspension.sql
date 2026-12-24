-- =====================================================================
-- 005: إيقاف المنشأة يسري فوراً (Phase 4B.1). آمن لو أُعيد.
--  - كل طلب يُحسم مستأجره من الجلسة (أو من مولّد PDF بالمفتاح الداخلي) مع حالته: الموقوفة تُرفض في الطلب التالي مباشرة
--    (lib/request-tenant.ts و lib/db.ts requireTenantId). دور التشغيل لا يقرأ tenants قبل ربط مستأجر (RLS)، فالحالة
--    تأتي من دالتين ضيقتين SECURITY DEFINER بمسار بحث ثابت، لا تنفيذ لعامة الأدوار.
--  - status_changed_at: متى أُوقفت المنشأة أو أعيد تفعيلها (scripts/tenant-status.ts). created_via: من أنشأها.
-- =====================================================================
alter table tenants add column if not exists status_changed_at timestamptz;
alter table tenants add column if not exists created_via text not null default 'operator';
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'tenants'::regclass and conname = 'tenants_created_via_check') then
    alter table tenants add constraint tenants_created_via_check check (created_via in ('operator', 'signup'));
  end if;
end $$;

create or replace function session_tenant(p_token_hash text) returns table (tenant_id uuid, status text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.tenant_id, t.status from sessions s join tenants t on t.id = s.tenant_id
   where s.token_hash = p_token_hash and s.expires_at > now()
$$;
create or replace function tenant_status(p_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select t.status from tenants t where t.id = p_id
$$;
revoke all on function session_tenant(text), tenant_status(uuid) from public;
grant execute on function session_tenant(text), tenant_status(uuid) to elevator_app;

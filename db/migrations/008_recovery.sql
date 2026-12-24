-- =====================================================================
-- 008: استعادة كلمة المرور وتوثيق الجوال (Phase 4B.5). آمن لو أُعيد.
--  - verification_codes: رموز تحقق لمرة واحدة (مجزّأة HMAC، لا يُحفظ الرمز نفسه)، لمدة قصيرة وعدد محاولات محدود.
--    جدول عام كـ sessions: يُقرأ قبل معرفة المستأجر (صفحة /forgot)، فلا RLS عليه، ويحمل tenant_id بمفتاح مركّب إلى
--    المستخدم (حذف المستخدم أو المنشأة يحذف رموزه). مستثنى في حلقتي 001 و003.
--  - tenants.verified_at: وقت توثيق جوال مالك المنشأة. دور التشغيل لا يكتب في tenants، فالتوثيق عبر mark_tenant_verified()
--    (SECURITY DEFINER) للمنشأة المربوطة وحدها.
-- =====================================================================
alter table tenants add column if not exists verified_at timestamptz;

create table if not exists verification_codes (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null,
  user_id    uuid not null,
  purpose    text not null check (purpose in ('password_reset', 'phone_verify')),
  code_hash  text not null,
  attempts   integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz,
  constraint verification_codes_tenant_fk foreign key (tenant_id) references tenants (id) on delete cascade,
  constraint verification_codes_user_fk foreign key (tenant_id, user_id) references users (tenant_id, id) on delete cascade
);
create index if not exists verification_codes_user_idx on verification_codes (tenant_id, user_id, purpose, created_at desc);
alter table verification_codes disable row level security;
grant select, insert, update, delete on verification_codes to elevator_app;

create or replace function mark_tenant_verified() returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update tenants set verified_at = coalesce(verified_at, now()) where id = current_tenant_id()
$$;
revoke all on function mark_tenant_verified() from public;
grant execute on function mark_tenant_verified() to elevator_app;

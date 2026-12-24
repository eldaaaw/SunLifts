-- =====================================================================
-- 007: التسجيل الذاتي للمنشآت (Phase 4B.3). آمن لو أُعيد. مفعَّل فقط حين SIGNUP_ENABLED=true (لا في التثبيت المحلي).
--  - reserved_slugs(): رموز محجوزة لا تُسجَّل (مسارات وأسماء نظام). القائمة نفسها في lib/signup.ts (اختبار يطابقهما).
--  - signup_tenant(...): الطريق الوحيد لدور التشغيل لإنشاء منشأة (create_tenant ممنوع عليه): يتحقق من الرمز والحجز
--    والموافقة والصيغ، ثم ينشئ المنشأة (الأدوار والقوائم الأولية) ومالكها بدور المدير في استدعاء واحد (معاملة واحدة):
--    إما الاثنان أو لا شيء. كلمة المرور تصل مجزّأة (scrypt) من التطبيق.
--  - tenants.terms_accepted_at: وقت الموافقة على الشروط ومعالجة البيانات (نظام حماية البيانات الشخصية).
-- =====================================================================
alter table tenants add column if not exists terms_accepted_at timestamptz;

create or replace function reserved_slugs() returns text[] language sql immutable as $$
  select array['admin', 'api', 'app', 'www', 'support', 'help', 'login', 'signup', 'default', 'demo', 'test', 'status',
               'billing', 'docs', 'mail', 'static', 'tv', 's', 'print', 'root', 'system']
$$;

create or replace function signup_tenant(p_slug text, p_name text, p_username text, p_display text, p_password_hash text, p_phone text, p_terms boolean)
  returns table (tenant_id uuid, user_id uuid)
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s text := lower(btrim(coalesce(p_slug, '')));
  t uuid; r uuid; u uuid;
begin
  if s !~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$' then raise exception 'slug_invalid' using errcode = '22023'; end if;
  if s = any(reserved_slugs()) then raise exception 'slug_reserved' using errcode = '22023'; end if;
  if not coalesce(p_terms, false) then raise exception 'terms_required' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_name, ''))) not between 2 and 200 then raise exception 'name_invalid' using errcode = '22023'; end if;
  if coalesce(p_username, '') !~ '^[A-Za-z0-9._@-]{3,50}$' then raise exception 'username_invalid' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_display, ''))) not between 1 and 100 then raise exception 'display_invalid' using errcode = '22023'; end if;
  if coalesce(p_phone, '') !~ '^05[0-9]{8}$' then raise exception 'phone_invalid' using errcode = '22023'; end if;
  if coalesce(p_password_hash, '') !~ '^scrypt\$[0-9a-f]+\$[0-9a-f]+$' then raise exception 'password_invalid' using errcode = '22023'; end if;
  if exists (select 1 from tenants x where x.slug = s) then raise exception 'slug_taken' using errcode = '23505'; end if;

  t := create_tenant(s, btrim(p_name));             -- تسابق على الرمز نفسه: القيد الفريد يرفض الثاني (23505)
  update tenants set created_via = 'signup', terms_accepted_at = now() where id = t;
  perform set_config('app.tenant_id', t::text, true);
  select ro.id into r from roles ro where ro.tenant_id = t and ro.is_admin order by ro.created_at, ro.id limit 1;
  insert into users (tenant_id, username, display_name, password_hash, role_id, phone)
    values (t, p_username, btrim(p_display), p_password_hash, r, p_phone) returning id into u;
  return query select t, u;
end $$;
revoke all on function signup_tenant(text, text, text, text, text, text, boolean) from public;
grant execute on function signup_tenant(text, text, text, text, text, text, boolean) to elevator_app;

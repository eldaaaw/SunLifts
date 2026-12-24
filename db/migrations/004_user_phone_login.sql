-- =====================================================================
-- 004: الدخول برقم الجوال (Phase 4A، الخطوة 4). آمن لو أُعيد.
--  - users.phone (موجود: نص، '' = بلا جوال) يُحفظ بصيغة واحدة: جوال سعودي 05XXXXXXXX. تُقبل عند الإدخال 05… و5… و9665…
--    و+9665… و009665… بمسافات أو شرطات أو أرقام هندية (lib/phone.ts saudiMobile، ومطابقتها هنا normalize_sa_mobile).
--  - فريد داخل المنشأة (فهرس جزئي): الجوال يحدد حساباً واحداً عند الدخول. يتكرر بين منشأتين بلا مشكلة.
--  - البيانات القائمة: يُوحَّد ما يمكن توحيده؛ ما ليس جوالاً سعودياً، وما تكرر داخل المنشأة بعد أول مستخدم، يُفرَّغ.
-- =====================================================================
create or replace function normalize_sa_mobile(p text) returns text
  language sql immutable set search_path = pg_catalog as $$
  select case when d ~ '^5[0-9]{8}$' then '0' || d end
    from (select regexp_replace(regexp_replace(regexp_replace(regexp_replace(s, '[^0-9]', '', 'g'), '^00', ''), '^966', ''), '^0', '') as d
            from (select translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789') as s) a
           where s ~ '^\s*\+?[0-9\s()-]+$') b
$$;

update users set phone = coalesce(normalize_sa_mobile(phone), '')
 where phone is distinct from coalesce(normalize_sa_mobile(phone), '');
update users u set phone = ''
  from (select id, row_number() over (partition by tenant_id, phone order by created_at, id) as n from users where phone <> '') d
 where d.id = u.id and d.n > 1;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'users'::regclass and conname = 'users_phone_format') then
    alter table users add constraint users_phone_format check (phone = '' or phone ~ '^05[0-9]{8}$');
  end if;
end $$;
create unique index if not exists users_tenant_phone_key on users (tenant_id, phone) where phone <> '';

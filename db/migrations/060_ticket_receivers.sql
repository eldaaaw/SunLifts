-- =====================================================================
-- 060: مستلم البلاغ من المستخدمين بدل أربعة أسماء ثابتة في الكود (TICKET_RECEIVERS)
--  - receiver_user_id: المستخدم المستلم (نشط، ودوره يتابع البلاغات أو مدير؛ يتحقق الخادم عند التسجيل).
--  - receiver يبقى لقطة نصية للاسم وقت التسجيل: البلاغات القديمة وما حُذف مستخدمه تبقى مقروءة.
--  - ربط البلاغات القديمة لمرة واحدة: فقط حين يطابق النص اسم عرض مستخدم واحد بالضبط (بعد توحيد الهمزات والتاء والياء)،
--    وما سواه (لقب، اسم مكرر) يبقى نصاً كما هو. لا تُزرع أسماء في القاعدة الجديدة.
-- =====================================================================
alter table tickets add column if not exists receiver_user_id uuid references users(id) on delete set null;
create index if not exists tickets_receiver_user_idx on tickets (receiver_user_id) where receiver_user_id is not null;

do $$
begin
  if exists (select 1 from data_migrations where name = '060_ticket_receivers') then return; end if;
  with norm as (
    select u.id,
           lower(btrim(regexp_replace(replace(translate(regexp_replace(u.display_name, '[ً-ٰـ]', '', 'g'), 'أإآٱىةؤئ', 'اااايهوي'), 'ء', ''), '\s+', ' ', 'g'))) as k
      from users u
  ), uniq as (
    select k, (array_agg(id))[1] as id from norm where k <> '' group by k having count(*) = 1
  )
  update tickets t set receiver_user_id = uniq.id
    from uniq
   where t.receiver_user_id is null
     and lower(btrim(regexp_replace(replace(translate(regexp_replace(t.receiver, '[ً-ٰـ]', '', 'g'), 'أإآٱىةؤئ', 'اااايهوي'), 'ء', ''), '\s+', ' ', 'g'))) = uniq.k;
  insert into data_migrations (name) values ('060_ticket_receivers');
end $$;

-- ترحيل 054: صلاحية «حذف عروض الأسعار نهائياً» (quotes.delete). يُنفَّذ مرة واحدة فقط.
-- تُعطى للأدوار التي تملك «حذف العقد نهائياً»؛ وبعدها يتحكم بها المدير من جدول الصلاحيات (العلامة تمنع إعادتها).
do $$
begin
  if exists (select 1 from app_settings where key = 'quote_delete_v1') then return; end if;
  update roles set permissions = array(select distinct p from unnest(permissions || array['quotes.delete']) p order by p)
   where 'contracts.delete' = any(permissions) and not ('quotes.delete' = any(permissions));
  insert into app_settings (key, value) values ('quote_delete_v1', to_jsonb(now()::text));
end $$;

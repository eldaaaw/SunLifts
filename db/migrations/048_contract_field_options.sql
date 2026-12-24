-- ترحيل 048: قائمتا «موقع المبنى» و«نوع المصعد» في نموذج العقد (بحث + إضافة من النموذج). آمن لو أُعيد تشغيله.
--  - توسيع أنواع field_options: location = موقع المبنى (الحي) | elevator_type = نوع المصعد.
--  - البذرة تُزرع مرة واحدة فقط لكل نوع (عند خلوّه)، فما يحذفه المدير لاحقاً لا يعود مع كل تحديث.
--  - المواقع: تُزرع فقط من العقود الموجودة (لا قائمة أحياء مدينة بعينها). أنواع المصاعد: قائمة عامة + ما في العقود.
alter table field_options drop constraint if exists field_options_kind_check;
alter table field_options add constraint field_options_kind_check
  check (kind in ('door_type', 'door_size', 'location', 'elevator_type'));

do $$
begin
  if not exists (select 1 from field_options where kind = 'location') then
    insert into field_options (kind, value)
    select distinct 'location', btrim(regexp_replace(project_location, '\s+', ' ', 'g'))
      from documents
     where doc_type = 'contract' and length(btrim(coalesce(project_location, ''))) between 1 and 40
    on conflict (kind, value) do nothing;
  end if;
  if not exists (select 1 from field_options where kind = 'elevator_type') then
    insert into field_options (kind, value)
    select 'elevator_type', v from unnest(array['ركاب','أوتوماتيك','نصف أوتوماتيك','بانوراما','مطبخ','بضائع']) with ordinality t(v, o)
    order by o
    on conflict (kind, value) do nothing;
    insert into field_options (kind, value)
    select distinct 'elevator_type', btrim(regexp_replace(meta->>'elevatorType', '\s+', ' ', 'g'))
      from documents
     where doc_type = 'contract' and length(btrim(coalesce(meta->>'elevatorType', ''))) between 1 and 40
    on conflict (kind, value) do nothing;
  end if;
end $$;

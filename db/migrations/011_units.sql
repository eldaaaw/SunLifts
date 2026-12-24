-- ترحيل 011: قائمة وحدات القياس (عدد، مقطوعية، م.ط…) تُدار من النظام. آمن إن أُعيد تشغيله.
-- البذور (الوحدات الشائعة + وحدات الكتالوج والعروض القائمة) تُدرج مرة واحدة فقط عند إنشاء الجدول،
-- كي لا تعود وحدة حُذفت عند كل تحديث (تُطبَّق الترحيلات كلها في كل update.sh).
do $$
declare fresh boolean := to_regclass('public.units') is null;
begin
  if fresh then
    create table units (
      id         uuid primary key default gen_random_uuid(),
      seq        bigserial,
      name       text not null check (length(btrim(name)) > 0),
      created_at timestamptz not null default now(),
      unique (name)
    );
    alter table units enable row level security;
    insert into units (name) values
      ('عدد'), ('مقطوعية'), ('سنة'), ('عام'), ('شهر'), ('م.ط'), ('م²'), ('م³'),
      ('كجم'), ('طن'), ('لتر'), ('يوم'), ('ساعة'), ('زيارة')
    on conflict (name) do nothing;
    -- وحدات مكتوبة سابقاً بحرية في المكتبة والعروض
    insert into units (name)
      select distinct btrim(u) from (
        select unit as u from catalog_items
        union select unit from document_items
      ) s where btrim(coalesce(u, '')) <> '' and length(btrim(u)) <= 40
    on conflict (name) do nothing;
  end if;
end $$;

-- ترحيل 052: اسم المبنى (label) مستقلاً عن موقعه (name). آمن لو أُعيد تشغيله.
-- كان المبنى يُعرف بموقعه فقط، فعقدان لمبنيين مختلفين في الحي نفسه (شقق فواز 1 و2 في العزيزية) يقعان على مبنى واحد.
-- الآن: المبنى = اسمه + موقعه، ويُعرض «شقق فواز الذهبي 2 - العزيزية».
-- التعبئة الأولى (مرة واحدة): المبنى المربوط بعقود كلها باسم داخلي واحد يأخذ ذلك الاسم؛
-- والمربوط بعقود بأسماء مختلفة يبقى بلا اسم ويظهر عليه تنبيه في صفحة العميل ليُفصل يدوياً.
alter table buildings add column if not exists label text not null default '' check (length(label) <= 200);

do $$
begin
  if exists (select 1 from app_settings where key = 'building_label_v1') then return; end if;
  update buildings b set label = x.name
    from (
      select e.building_id, min(n.name) as name
        from contract_elevators_link l
        join elevators e on e.id = l.elevator_id
        join lateral (
          select regexp_replace(btrim(coalesce(d.internal_name, '')), '\s+', ' ', 'g') as name
            from documents d where d.root_id = l.contract_root_id
           order by (d.status = 'confirmed') desc, d.revision desc limit 1
        ) n on true
       where n.name <> ''
         -- التجديد يرث مصاعد أصله ولو تغيّر اسمه
         and not exists (select 1 from documents r where r.id = l.contract_root_id and r.renewal_of_contract_id is not null)
       group by e.building_id
      having count(distinct n.name) = 1
    ) x
   where b.id = x.building_id and b.label = '';
  insert into app_settings (key, value) values ('building_label_v1', to_jsonb(now()::text));
end $$;

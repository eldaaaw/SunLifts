-- ترحيل 036: تسجيل مباني ومصاعد العقود المعتمدة قبل الإنشاء التلقائي وربطها بها (مرة واحدة). آمن لو أُعيد تشغيله.
--  - نفس قواعد ensureContractAssets (lib/assets.ts) التي تعمل عند كل اعتماد:
--    المبنى = «الكائن في» (project_location) تحت عميل العقد، ويُستعمل المسجل بالاسم نفسه (بلا فرق مسافات/حالة) وإلا يُنشأ؛
--    المصاعد تُكمَّل حتى «عدد المصاعد» بأسماء «مصعد 1، 2…» بنوع العقد وأدواره، ثم تُربط كلها بالعقد.
--    المبنى المسجل بمصاعد أكثر من عدد العقد لا يُخمَّن ربطه (يبقى يدوياً من «ربط مصاعد»).
--  - العقد = سلسلة لها نسخة معتمدة بلا أي مصعد مرتبط؛ البيانات من أحدث نسخة معتمدة. الأقدم اعتماداً أولاً فيُعاد استعمال مبناه.
--  - مرة واحدة (data_migrations): الترحيلات تُعاد مع كل تحديث، والعقود الجديدة يتولاها الاعتماد نفسه.

create table if not exists data_migrations (name text primary key, applied_at timestamptz not null default now());

do $$
declare
  r record; v_name text; v_count int; v_type text; v_floors int; v_building uuid; v_have int; v_ids uuid[]; i int;
begin
  insert into data_migrations (name) values ('036_backfill_contract_elevators') on conflict do nothing;
  if not found then return; end if;

  for r in
    select * from (
      select distinct on (d.root_id) d.root_id, d.client_id, d.project_location, d.meta,
             (select min(x.confirmed_at) from documents x where x.root_id = d.root_id) as first_confirmed
        from documents d
       where d.doc_type = 'contract' and d.status = 'confirmed'
         and not exists (select 1 from contract_elevators_link l where l.contract_root_id = d.root_id)
       order by d.root_id, d.revision desc
    ) s order by s.first_confirmed nulls last, s.root_id
  loop
    v_name := left(btrim(regexp_replace(coalesce(r.project_location, ''), '\s+', ' ', 'g')), 200);
    v_count := case when coalesce(r.meta->>'elevatorsCount', '') ~ '^\d{1,4}$' then least(1000, (r.meta->>'elevatorsCount')::int) else 0 end;
    continue when v_name = '' or v_count = 0;

    select b.id into v_building from buildings b
     where b.client_id = r.client_id and lower(regexp_replace(btrim(b.name), '\s+', ' ', 'g')) = lower(v_name)
     order by b.created_at limit 1;
    if v_building is null then
      insert into buildings (client_id, name) values (r.client_id, v_name) returning id into v_building;
    end if;

    select coalesce(array_agg(e.id order by e.created_at, e.name_or_number), '{}') into v_ids from elevators e where e.building_id = v_building;
    v_have := coalesce(array_length(v_ids, 1), 0);
    continue when v_have > v_count;

    v_type := left(btrim(coalesce(r.meta->>'elevatorType', '')), 100);
    -- الأدوار: الرقم في بداية النص («8» أو «8 أدوار») كما في parseInt
    v_floors := nullif(substring(coalesce(r.meta->'attachments'->>'floors', '') from '^\s*(\d{1,3})'), '')::int;
    if v_floors is not null and v_floors not between 1 and 300 then v_floors := null; end if;
    for i in v_have + 1 .. v_count loop
      insert into elevators (building_id, name_or_number, type, floors) values (v_building, 'مصعد ' || i, v_type, v_floors);
    end loop;

    insert into contract_elevators_link (contract_root_id, elevator_id)
    select r.root_id, e.id from elevators e where e.building_id = v_building
    on conflict do nothing;
    v_building := null;
  end loop;
end $$;

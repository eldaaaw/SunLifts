-- ترحيل 059: مصاعد العقد المرتبطة (سجل المباني والمصاعد) مصدراً تشغيلياً واحداً. آمن لو أُعيد تشغيله.
--  - «عدد المصاعد» في نص العقد (meta.elevatorsCount) يبقى شرطاً تجارياً مطبوعاً ومسعَّراً لكل مراجعة، والمصاعد المرتبطة
--    (contract_elevators_link) هي الحقيقة التشغيلية: الزيارات والستيكرات والخطابات والبلاغات وسجل كل مصعد. يُفرض تطابقهما عند
--    الاعتماد والاستيراد والربط اليدوي (lib/assets.ts reconcileContractElevators / setContractElevators).
--  - المصاعد المُنشأة تلقائياً (بديلاً حتى تُكمَل بياناتها) تُعلَّم needs_details، ولوحة الرقم في plate_serial.
--  - الزيارة تحفظ مصاعدها لحظة توليدها (elevator_ids)، وبند قائمة الفحص يحمل elevatorId، وقوالب الفحص لكل مصعد (elevator_id):
--    فلا ينتقل سجل مصعد إلى غيره إن تغيّر الربط أو الترتيب.
--  - مرة واحدة (العلامة 059_contract_elevators): إكمال ربط العقود القائمة، وتحويل الزيارات والقوالب القديمة إلى المعرّفات حين
--    يطابق عددُ خاناتها المصاعدَ المرتبطة، وقائمة مراجعة (elevator_reconciliation) لما لا يُحسم بلا تخمين.
create table if not exists data_migrations (name text primary key, applied_at timestamptz not null default now());

-- 1) المصاعد: بيانات ناقصة، ولوحة الرقم (رقم الصانع)
alter table elevators add column if not exists needs_details boolean not null default false;
alter table elevators add column if not exists plate_serial  text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'elevators_plate_serial_len') then
    alter table elevators add constraint elevators_plate_serial_len check (length(plate_serial) <= 100);
  end if;
end $$;

-- 2) الزيارة: مصاعدها لحظة التوليد (بترتيب ELEVATOR_ORDER)
alter table monthly_visits add column if not exists elevator_ids uuid[] not null default '{}';

-- 3) قوالب الفحص لكل مصعد (والقديمة بالموضع تبقى إلى أن تُحوَّل)
alter table visit_checklist_templates add column if not exists elevator_id uuid references elevators(id) on delete cascade;
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'visit_checklist_templates_pkey' and pg_get_constraintdef(oid) like '%elevator_no%') then
    alter table visit_checklist_templates drop constraint visit_checklist_templates_pkey;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'visit_checklist_templates' and column_name = 'id') then
    alter table visit_checklist_templates add column id bigint generated always as identity primary key;
  end if;
end $$;
create unique index if not exists visit_checklist_templates_elevator_uq on visit_checklist_templates (contract_root_id, elevator_id) where elevator_id is not null;
create unique index if not exists visit_checklist_templates_position_uq on visit_checklist_templates (contract_root_id, elevator_no) where elevator_id is null;

-- 4) قائمة المراجعة: ما لا يُحسم تلقائياً (يُغلق عند ضبط مصاعد العقد بالعدد الصحيح)
create table if not exists elevator_reconciliation (
  id               bigint generated always as identity primary key,
  contract_root_id uuid not null references documents(id) on delete cascade,
  kind             text not null check (kind in ('more_linked', 'building_has_more', 'multi_building', 'visit_history_positional')),
  typed            int,
  linked           int,
  detail           text not null default '',
  created_at       timestamptz not null default now(),
  resolved_at      timestamptz,
  resolved_by      uuid references users(id) on delete set null
);
create unique index if not exists elevator_reconciliation_open_uq on elevator_reconciliation (contract_root_id, kind) where resolved_at is null;
alter table elevator_reconciliation enable row level security;

-- 5) حالة التطابق لكل عقد معتمد (النسخة المعتمدة الحالية): العدد المكتوب والمرتبط
create or replace view contract_elevator_status as
with cur as (
  select distinct on (d.root_id) d.root_id, d.serial_number, d.client_id,
         case when coalesce(d.meta->>'elevatorsCount', '') ~ '^\d{1,4}$' then least(1000, (d.meta->>'elevatorsCount')::int) else 0 end as typed
    from documents d where d.doc_type = 'contract' and d.status = 'confirmed'
   order by d.root_id, d.revision desc
), l as (
  select contract_root_id, count(*)::int as n from contract_elevators_link group by 1
)
select c.root_id, c.serial_number, c.client_id, coalesce(t.state, 'active') as state, c.typed, coalesce(l.n, 0) as linked,
       case when coalesce(l.n, 0) = c.typed then 'equal' when coalesce(l.n, 0) = 0 then 'none' when l.n < c.typed then 'fewer' else 'more' end as agreement
  from cur c left join contract_tracking t on t.root_id = c.root_id left join l on l.contract_root_id = c.root_id;

-- 6) توليد الزيارات: عدد الخانات = المصاعد المرتبطة (وبلا ربط بعدُ = العدد المكتوب، للعقود القديمة قيد المراجعة)، ومعرّفاتها
create or replace function generate_monthly_visits(p_today date default (now() at time zone 'Asia/Riyadh')::date)
returns integer language plpgsql as $$
declare c record; m date; due date; moved date; start_on date; end_on date;
        rollout date; added integer := 0; n integer; ids uuid[];
begin
  -- Serialize concurrent cron/page requests. The unique constraint is a second safeguard.
  perform pg_advisory_xact_lock(20261013,12);
  select (value #>> '{}')::date into rollout from app_settings where key='monthly_visits_start';
  for c in
    select distinct on(d.root_id) d.*, cl.name client_name, t.visit_day
      from documents d join clients cl on cl.id=d.client_id
      left join contract_tracking t on t.root_id=d.root_id
      where d.doc_type='contract' and d.status='confirmed' and coalesce(t.state,'active')='active'
        and coalesce(t.requires_periodic_visits,true)
      order by d.root_id,d.revision desc
  loop
    begin
      start_on := coalesce(nullif(c.meta->>'startDate','')::date,c.issue_date);
      end_on := coalesce(nullif(c.meta->>'endDate','')::date,(start_on + interval '1 year' - interval '1 day')::date);
    exception when invalid_datetime_format or datetime_field_overflow then
      update contract_tracking set next_visit_date=null where root_id=c.root_id;
      continue;
    end;
    if (end_on + (case when extract(isodow from end_on)=5 then 1 else 0 end)) < p_today then
      update contract_tracking set next_visit_date=null where root_id=c.root_id;
      continue;
    end if;
    -- مصاعد العقد بترتيبها الثابت (ELEVATOR_ORDER في lib/assets.ts)
    select coalesce(array_agg(e.id order by nullif(regexp_replace(e.serial_number, '\D', '', 'g'), '')::numeric nulls last, e.created_at, e.id), '{}')
      into ids from contract_elevators_link l join elevators e on e.id = l.elevator_id where l.contract_root_id = c.root_id;
    for m in select generate_series(greatest(date_trunc('month',start_on)::date,rollout),
        least(date_trunc('month',p_today)::date + interval '1 month',date_trunc('month',end_on)),interval '1 month')::date
    loop
      -- يوم ثابت للعقد (visit_day) إن حُدّد، وإلا يوم بداية العقد كما كان
      due := m + (coalesce(c.visit_day, least(extract(day from start_on)::int,extract(day from (m+interval '1 month - 1 day'))::int))-1);
      if due < start_on or due > end_on then continue; end if;
      -- الجمعة: للعقد ذي اليوم الثابت تُقدَّم للخميس (إلا اليوم الأول فيُؤخَّر للسبت كي لا يخرج من الشهر)، ولغيره تُؤخَّر للسبت كما كانت
      moved := due + case when extract(isodow from due)<>5 then 0
                          when c.visit_day is not null and extract(day from due) > 1 then -1 else 1 end;
      -- A Friday at contract expiry may be serviced on the following Saturday.
      insert into monthly_visits(contract_root_id,service_month,original_date,scheduled_date,site_name,floors,elevators_count,elevator_ids)
      values(c.root_id,m,due,moved,regexp_replace(btrim(c.client_name), '^(السيد|السيدة|شركة)\s*(/\s*(الشركة|السيد|السيدة))?\s*', '', 'i'),
        coalesce(nullif(c.meta->'attachments'->>'floors',''),c.meta->>'stops',''),
        case when cardinality(ids) > 0 then least(1000, cardinality(ids))
             else greatest(1,least(1000,coalesce((c.meta->>'elevatorsCount')::int,1))) end,
        ids)
      on conflict(contract_root_id,service_month) do nothing;
      get diagnostics n = row_count; added := added+n;
    end loop;
    perform refresh_contract_next_visit(c.root_id);
  end loop;
  update contract_tracking t set next_visit_date=null where next_visit_date is not null and
    (state<>'active' or not requires_periodic_visits or not exists(select 1 from documents d where d.root_id=t.root_id and d.status='confirmed'));
  return added;
end $$;

-- 7) مرة واحدة: إكمال ربط العقود القائمة، ثم تحويل الزيارات والقوالب القديمة إلى معرّفات المصاعد
do $$
declare
  r record; v_ids uuid[]; v_buildings uuid[]; v_name text; v_label text; v_building uuid; v_existing uuid[];
  v_type text; v_floors int; v_total int; v_new uuid; i int;
begin
  if exists (select 1 from data_migrations where name = '059_contract_elevators') then return; end if;

  -- المصاعد المُنشأة تلقائياً سابقاً («مصعد N» بلا لوحة) تحتاج إكمال بياناتها
  update elevators set needs_details = true where name_or_number ~ '^مصعد \d+$' and plate_serial = '';

  for r in
    select c.* from (
      select distinct on (d.root_id) d.root_id, d.client_id, d.serial_number, d.project_location, d.internal_name, d.meta,
             case when coalesce(d.meta->>'elevatorsCount', '') ~ '^\d{1,4}$' then least(1000, (d.meta->>'elevatorsCount')::int) else 0 end as typed
        from documents d where d.doc_type = 'contract' and d.status = 'confirmed'
       order by d.root_id, d.revision desc
    ) c left join contract_tracking t on t.root_id = c.root_id
    where coalesce(t.state, 'active') <> 'cancelled' and c.typed > 0
    order by c.root_id
  loop
    select coalesce(array_agg(e.id order by nullif(regexp_replace(e.serial_number, '\D', '', 'g'), '')::numeric nulls last, e.created_at, e.id), '{}')
      into v_ids from contract_elevators_link l join elevators e on e.id = l.elevator_id where l.contract_root_id = r.root_id;
    continue when cardinality(v_ids) = r.typed;
    if cardinality(v_ids) > r.typed then
      insert into elevator_reconciliation (contract_root_id, kind, typed, linked, detail)
      values (r.root_id, 'more_linked', r.typed, cardinality(v_ids), 'المرتبط أكثر من عدد المصاعد في العقد: اختر المشمولة بالعدد الصحيح')
      on conflict (contract_root_id, kind) where resolved_at is null do nothing;
      continue;
    end if;
    v_type := left(btrim(coalesce(r.meta->>'elevatorType', '')), 100);
    v_floors := nullif(substring(coalesce(r.meta->'attachments'->>'floors', '') from '^\s*(\d{1,3})'), '')::int;
    if v_floors is not null and v_floors not between 1 and 300 then v_floors := null; end if;

    if cardinality(v_ids) > 0 then
      -- أقل من العدد: يُكمَّل في مبنى المصاعد المرتبطة إن كانت في مبنى واحد
      select array_agg(distinct e.building_id) into v_buildings from elevators e where e.id = any(v_ids);
      if cardinality(v_buildings) > 1 then
        insert into elevator_reconciliation (contract_root_id, kind, typed, linked, detail)
        values (r.root_id, 'multi_building', r.typed, cardinality(v_ids), 'المرتبط أقل من العدد وفي أكثر من مبنى: لا يُعرف أين يُضاف الناقص')
        on conflict (contract_root_id, kind) where resolved_at is null do nothing;
        continue;
      end if;
      v_building := v_buildings[1];
      v_existing := v_ids;
      -- في المبنى مصاعد مسجلة غير مرتبطة: لا بديل ولا تخمين
      if exists (select 1 from elevators e where e.building_id = v_building and not (e.id = any(v_ids))) then
        insert into elevator_reconciliation (contract_root_id, kind, typed, linked, detail)
        values (r.root_id, 'building_has_more', r.typed, cardinality(v_ids), 'في مبنى العقد مصاعد مسجلة غير مرتبطة به: اختر المشمولة بالعدد الصحيح')
        on conflict (contract_root_id, kind) where resolved_at is null do nothing;
        continue;
      end if;
    else
      -- بلا ربط: مبنى العقد باسمه وموقعه، وبلا موقع: «موقع العقد <الرقم>»
      v_name := left(btrim(regexp_replace(coalesce(r.project_location, ''), '\s+', ' ', 'g')), 200);
      v_label := left(btrim(regexp_replace(coalesce(r.internal_name, ''), '\s+', ' ', 'g')), 200);
      if v_name = '' then v_name := left('موقع العقد ' || coalesce(r.serial_number, left(r.root_id::text, 8)), 200); v_label := ''; end if;
      v_building := null;
      select b.id into v_building from buildings b
       where b.client_id = r.client_id and lower(regexp_replace(btrim(b.name), '\s+', ' ', 'g')) = lower(v_name)
         and (case when v_label <> '' then lower(regexp_replace(btrim(b.label), '\s+', ' ', 'g')) = lower(v_label) else true end)
       order by (btrim(b.label) = '') desc, b.created_at limit 1;
      if v_building is null then
        insert into buildings (client_id, name, label) values (r.client_id, v_name, v_label) returning id into v_building;
      end if;
      select coalesce(array_agg(e.id order by e.created_at, e.name_or_number), '{}') into v_existing from elevators e where e.building_id = v_building;
      if cardinality(v_existing) > r.typed then
        insert into elevator_reconciliation (contract_root_id, kind, typed, linked, detail)
        values (r.root_id, 'building_has_more', r.typed, 0, 'في مبنى العقد مصاعد أكثر من عدده: اختر المشمولة منها')
        on conflict (contract_root_id, kind) where resolved_at is null do nothing;
        continue;
      end if;
    end if;
    select count(*) into v_total from elevators where building_id = v_building;
    for i in cardinality(v_existing) + 1 .. r.typed loop
      v_total := v_total + 1;
      insert into elevators (building_id, name_or_number, type, floors, needs_details) values (v_building, 'مصعد ' || v_total, v_type, v_floors, true)
        returning id into v_new;
      v_existing := v_existing || v_new;
    end loop;
    insert into contract_elevators_link (contract_root_id, elevator_id) select r.root_id, unnest(v_existing) on conflict do nothing;
  end loop;

  -- الزيارات القديمة: تُحوَّل إلى المعرّفات بالموضع فقط حين يطابق عدد خاناتها المصاعدَ المرتبطة والعقد غير قيد المراجعة
  with l as (
    select l.contract_root_id, array_agg(e.id order by nullif(regexp_replace(e.serial_number, '\D', '', 'g'), '')::numeric nulls last, e.created_at, e.id) as ids
      from contract_elevators_link l join elevators e on e.id = l.elevator_id group by 1
  )
  update monthly_visits v set elevator_ids = l.ids,
         checklist = case when jsonb_array_length(v.checklist) = 0 then v.checklist else
           (select jsonb_agg(x.item || jsonb_build_object('elevatorId', l.ids[(x.item->>'number')::int]) order by x.ord)
              from jsonb_array_elements(v.checklist) with ordinality as x(item, ord)) end
    from l
   where l.contract_root_id = v.contract_root_id and cardinality(v.elevator_ids) = 0 and cardinality(l.ids) = v.elevators_count
     and not exists (select 1 from elevator_reconciliation q where q.contract_root_id = v.contract_root_id and q.resolved_at is null);
  insert into elevator_reconciliation (contract_root_id, kind, typed, linked, detail)
  select v.contract_root_id, 'visit_history_positional', min(v.elevators_count), max(coalesce(s.linked, 0)),
         count(*) || ' زيارة سابقة بعدد خانات يخالف المصاعد المرتبطة: تبقى نتائجها بترتيب المصاعد (لا بمعرّفها)'
    from monthly_visits v left join contract_elevator_status s on s.root_id = v.contract_root_id
   where cardinality(v.elevator_ids) = 0 and jsonb_array_length(v.checklist) > 0
   group by v.contract_root_id
  on conflict (contract_root_id, kind) where resolved_at is null do nothing;

  -- القوالب: إلى المصعد بالموضع للعقود المتطابقة
  update visit_checklist_templates t set elevator_id = s.ids[t.elevator_no]
    from (select l.contract_root_id, array_agg(e.id order by nullif(regexp_replace(e.serial_number, '\D', '', 'g'), '')::numeric nulls last, e.created_at, e.id) as ids
            from contract_elevators_link l join elevators e on e.id = l.elevator_id group by 1) s
    join contract_elevator_status st on st.root_id = s.contract_root_id and st.agreement = 'equal'
   where s.contract_root_id = t.contract_root_id and t.elevator_id is null and t.elevator_no <= cardinality(s.ids);

  insert into data_migrations (name) values ('059_contract_elevators');
end $$;

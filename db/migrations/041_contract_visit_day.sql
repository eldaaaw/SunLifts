-- ترحيل 041: يوم زيارة ثابت لكل عقد (contract_tracking.visit_day، من 1 إلى 28). آمن لو أُعيد تشغيله.
--  - المولّد يستعمله بدل يوم بداية العقد لكل شهر قادم؛ وبلا قيمة يبقى السلوك القديم كما هو (يوم البداية، والجمعة تُؤخَّر للسبت).
--  - للعقد ذي اليوم الثابت: الجمعة تُقدَّم للخميس، إلا اليوم الأول فيُؤخَّر للسبت (لا يخرج من الشهر).
--  - أول استعمال: «إعادة توزيع زيارات الاستيراد» (lib/visit-redistribution.ts) للعقود المستوردة التي تجمّعت زياراتها في يوم واحد.

alter table contract_tracking add column if not exists visit_day smallint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'contract_tracking_visit_day_range') then
    alter table contract_tracking add constraint contract_tracking_visit_day_range check (visit_day is null or visit_day between 1 and 28);
  end if;
end $$;

create or replace function generate_monthly_visits(p_today date default (now() at time zone 'Asia/Riyadh')::date)
returns integer language plpgsql as $$
declare c record; m date; due date; moved date; start_on date; end_on date;
        rollout date; added integer := 0; n integer;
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
      insert into monthly_visits(contract_root_id,service_month,original_date,scheduled_date,site_name,floors,elevators_count)
      values(c.root_id,m,due,moved,regexp_replace(btrim(c.client_name), '^(السيد|السيدة|شركة)\s*(/\s*(الشركة|السيد|السيدة))?\s*', '', 'i'),
        coalesce(nullif(c.meta->'attachments'->>'floors',''),c.meta->>'stops',''),
        greatest(1,least(1000,coalesce((c.meta->>'elevatorsCount')::int,1))))
      on conflict(contract_root_id,service_month) do nothing;
      get diagnostics n = row_count; added := added+n;
    end loop;
    perform refresh_contract_next_visit(c.root_id);
  end loop;
  update contract_tracking t set next_visit_date=null where next_visit_date is not null and
    (state<>'active' or not requires_periodic_visits or not exists(select 1 from documents d where d.root_id=t.root_id and d.status='confirmed'));
  return added;
end $$;

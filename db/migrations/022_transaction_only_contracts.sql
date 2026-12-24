-- ترحيل 022: عقود معاملة فقط (بلا زيارات دورية). آمن لو أُعيد تشغيله.
--  - requires_periodic_visits=false: العقد يقتصر على رفع معاملة الدفاع المدني بلا زيارات صيانة دورية.
--  - إعداد داخلي في contract_tracking (لا يدخل في meta)، فلا يغيّر العقد المطبوع ولا يخضع لقفل الوثائق المعتمدة.
--  - إيقافه لا يحذف الزيارات المولّدة: المجدولة منها تُخفى (كالعقد الملغي) وتعود لو أُعيد التفعيل؛ المنفّذة تبقى في السجل.
alter table contract_tracking add column if not exists requires_periodic_visits boolean not null default true;

create or replace function refresh_contract_next_visit(p_root uuid) returns void language plpgsql as $$
begin
  if not exists(select 1 from documents where id=p_root and doc_type='contract') then return; end if;
  insert into contract_tracking(root_id, next_visit_date)
  values(p_root, (select min(scheduled_date) from monthly_visits
    where contract_root_id=p_root and status='scheduled'
      and scheduled_date >= (now() at time zone 'Asia/Riyadh')::date))
  on conflict(root_id) do update set next_visit_date = case
    when contract_tracking.state='active' and contract_tracking.requires_periodic_visits then excluded.next_visit_date else null end;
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
    select distinct on(d.root_id) d.*, cl.name client_name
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
      due := m + (least(extract(day from start_on)::int,extract(day from (m+interval '1 month - 1 day'))::int)-1);
      if due < start_on or due > end_on then continue; end if;
      moved := due + case when extract(isodow from due)=5 then 1 else 0 end;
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

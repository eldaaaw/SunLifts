-- Preventive visits only. Re-running this migration never resets visit results.
alter table contract_tracking add column if not exists next_visit_date date;
alter table quote_tracking add column if not exists executed_at timestamptz;

create table if not exists monthly_visits (
  id uuid primary key default gen_random_uuid(),
  contract_root_id uuid not null references documents(id) on delete cascade,
  service_month date not null check (extract(day from service_month) = 1),
  original_date date not null,
  scheduled_date date not null check (extract(isodow from scheduled_date) <> 5),
  status text not null default 'scheduled' check (status in ('scheduled','completed_clear','completed_notes','not_completed')),
  site_name text not null,
  floors text not null default '',
  elevators_count integer not null check (elevators_count between 1 and 1000),
  checklist jsonb not null default '[]'::jsonb check (jsonb_typeof(checklist) = 'array'),
  notes text not null default '',
  incomplete_reason text not null default '',
  completed_at timestamptz,
  completed_by uuid references users(id) on delete set null,
  quote_root_id uuid unique references documents(id) on delete set null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (contract_root_id, service_month),
  check (status <> 'not_completed' or length(btrim(incomplete_reason)) > 0),
  check ((status in ('completed_clear','completed_notes')) = (completed_at is not null))
);
create index if not exists monthly_visits_date_idx on monthly_visits(scheduled_date);
create table if not exists visit_checklist_templates (
  contract_root_id uuid not null references documents(id) on delete cascade,
  elevator_no integer not null check (elevator_no between 1 and 1000),
  title text not null,
  checks jsonb not null,
  primary key (contract_root_id, elevator_no)
);
create table if not exists visit_history (
  id bigserial primary key,
  visit_id uuid not null references monthly_visits(id) on delete cascade,
  action text not null,
  actor_id uuid references users(id) on delete set null,
  actor_name text not null default 'النظام',
  before_data jsonb,
  after_data jsonb not null,
  at timestamptz not null default now()
);
create index if not exists visit_history_visit_idx on visit_history(visit_id, id desc);
alter table monthly_visits enable row level security;
alter table visit_checklist_templates enable row level security;
alter table visit_history enable row level security;

create or replace function refresh_contract_next_visit(p_root uuid) returns void language plpgsql as $$
begin
  if not exists(select 1 from documents where id=p_root and doc_type='contract') then return; end if;
  insert into contract_tracking(root_id, next_visit_date)
  values(p_root, (select min(scheduled_date) from monthly_visits
    where contract_root_id=p_root and status='scheduled'
      and scheduled_date >= (now() at time zone 'Asia/Riyadh')::date))
  on conflict(root_id) do update set next_visit_date = case
    when contract_tracking.state='active' then excluded.next_visit_date else null end;
end $$;

create or replace function record_monthly_visit_change() returns trigger language plpgsql as $$
declare actor uuid := nullif(current_setting('app.visit_user',true),'')::uuid;
        kind text;
begin
  if tg_op='INSERT' then kind := 'generated';
  elsif new.status <> old.status then kind := new.status;
  elsif new.scheduled_date <> old.scheduled_date then kind := 'rescheduled';
  elsif new.quote_root_id is distinct from old.quote_root_id then kind := 'quote_linked';
  else kind := 'checklist_saved'; end if;
  insert into visit_history(visit_id, action, actor_id, actor_name, before_data, after_data)
  values(new.id, kind, actor, coalesce((select display_name from users where id=actor),'النظام'),
    case when tg_op='UPDATE' then to_jsonb(old) else null end, to_jsonb(new));
  perform refresh_contract_next_visit(new.contract_root_id);
  return new;
end $$;
drop trigger if exists monthly_visits_history on monthly_visits;
create trigger monthly_visits_history after insert or update on monthly_visits
  for each row execute function record_monthly_visit_change();

-- Start at rollout month, not years of fictitious historical visits. Catch up after downtime.
insert into app_settings(key,value) values('monthly_visits_start',to_jsonb(date_trunc('month',now() at time zone 'Asia/Riyadh')::date::text))
on conflict(key) do nothing;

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
    (state<>'active' or not exists(select 1 from documents d where d.root_id=t.root_id and d.status='confirmed'));
  return added;
end $$;

-- Existing visit snapshots use the contract's second party as the building title too.
update monthly_visits v set site_name = regexp_replace(btrim(cl.name), '^(السيد|السيدة|شركة)\s*(/\s*(الشركة|السيد|السيدة))?\s*', '', 'i')
from documents d join clients cl on cl.id=d.client_id
where d.id=v.contract_root_id and d.doc_type='contract';

update roles set permissions = array(select distinct unnest(permissions || array['visits.view']))
where 'contracts.view'=any(permissions);
update roles set permissions = array(select distinct unnest(permissions || array['visits.manage']))
where 'contracts.edit'=any(permissions);

-- =====================================================================
-- 009: جداول الصيانة الوقائية وتنفيذ الفني (PM). آمن لو أُعيد.
--  - pm_schedules: جدول شهري / ربع سنوي / نصف سنوي / سنوي لهدف واحد: عقد (كل مصاعده) أو مبنى أو مصعد.
--    generate_from: لا تُنشأ مواعيد قبله (إنشاء الجدول أو تعديله أو استئنافه)، فلا يظهر تأخير وهمي عن الماضي.
--  - pm_visits: زيارة لكل موعد. due_date الموعد الأصلي (يمنع التكرار)، وscheduled_date يقبل إعادة الجدولة.
--  - pm_visit_items: تُنسخ عند بدء الزيارة (بنود الجدول × مصاعد الهدف وقتها)، فلا يغيّرها تعديل الجدول لاحقاً.
--  - pm_visit_attachments: صور البنود وتوقيع العميل خلف lib/storage.ts؛ حذف الصف يضيف مفتاحه إلى storage_gc.
--  - مستقلة عن monthly_visits (الزيارات الشهرية التلقائية لكل عقد)، ولا تغيّرها.
-- =====================================================================
create table if not exists pm_schedules (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null default insert_tenant_id(),
  title            text not null check (length(btrim(title)) between 1 and 200),
  contract_root_id uuid,
  building_id      uuid,
  elevator_id      uuid,
  frequency        text not null check (frequency in ('monthly', 'quarterly', 'semi_annual', 'annual')),
  start_date       date not null,
  end_date         date,
  generate_from    date not null default (now() at time zone 'Asia/Riyadh')::date,
  active           boolean not null default true,
  assigned_to      uuid,
  checklist        jsonb not null check (case when jsonb_typeof(checklist) = 'array' then jsonb_array_length(checklist) between 1 and 60 else false end),
  notes            text not null default '' check (length(notes) <= 2000),
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint pm_schedules_one_target check (num_nonnulls(contract_root_id, building_id, elevator_id) = 1),
  constraint pm_schedules_dates check (end_date is null or end_date >= start_date),
  constraint pm_schedules_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint pm_schedules_contract_fk foreign key (tenant_id, contract_root_id) references documents (tenant_id, id) on delete cascade,
  constraint pm_schedules_building_fk foreign key (tenant_id, building_id) references buildings (tenant_id, id) on delete restrict,
  constraint pm_schedules_elevator_fk foreign key (tenant_id, elevator_id) references elevators (tenant_id, id) on delete restrict,
  constraint pm_schedules_assigned_fk foreign key (tenant_id, assigned_to) references users (tenant_id, id) on delete set null (assigned_to),
  constraint pm_schedules_creator_fk foreign key (tenant_id, created_by) references users (tenant_id, id) on delete set null (created_by)
);
create index if not exists pm_schedules_tenant_idx on pm_schedules (tenant_id);
create unique index if not exists pm_schedules_tenant_id_key on pm_schedules (tenant_id, id);
create index if not exists pm_schedules_contract_idx on pm_schedules (contract_root_id);
create index if not exists pm_schedules_building_idx on pm_schedules (building_id);
create index if not exists pm_schedules_elevator_idx on pm_schedules (elevator_id);

create table if not exists pm_visits (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null default insert_tenant_id(),
  schedule_id           uuid not null,
  title                 text not null,
  site_name             text not null default '',
  due_date              date not null,
  scheduled_date        date not null check (extract(isodow from scheduled_date) <> 5),
  status                text not null default 'scheduled' check (status in ('scheduled', 'in_progress', 'completed')),
  assigned_to           uuid,
  started_at            timestamptz,
  completed_at          timestamptz,
  completed_by          uuid,
  technician_name       text not null default '',
  notes                 text not null default '' check (length(notes) <= 5000),
  signoff_name          text not null default '' check (length(signoff_name) <= 120),
  signoff_absent_reason text not null default '' check (length(signoff_absent_reason) <= 500),
  quote_root_id         uuid,
  version               integer not null default 1,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint pm_visits_once unique (schedule_id, due_date),
  constraint pm_visits_quote_once unique (quote_root_id),
  constraint pm_visits_completed check ((status = 'completed') = (completed_at is not null)),
  constraint pm_visits_signoff check (status <> 'completed' or btrim(signoff_name) <> '' or btrim(signoff_absent_reason) <> ''),
  constraint pm_visits_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint pm_visits_schedule_fk foreign key (tenant_id, schedule_id) references pm_schedules (tenant_id, id) on delete cascade,
  constraint pm_visits_assigned_fk foreign key (tenant_id, assigned_to) references users (tenant_id, id) on delete set null (assigned_to),
  constraint pm_visits_completed_by_fk foreign key (tenant_id, completed_by) references users (tenant_id, id) on delete set null (completed_by),
  constraint pm_visits_quote_fk foreign key (tenant_id, quote_root_id) references documents (tenant_id, id) on delete set null (quote_root_id)
);
create index if not exists pm_visits_tenant_idx on pm_visits (tenant_id);
create unique index if not exists pm_visits_tenant_id_key on pm_visits (tenant_id, id);
create index if not exists pm_visits_open_idx on pm_visits (tenant_id, scheduled_date) where status <> 'completed';

create table if not exists pm_visit_items (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null default insert_tenant_id(),
  visit_id       uuid not null,
  elevator_id    uuid,
  elevator_label text not null default '',
  position       integer not null,
  label          text not null check (length(btrim(label)) between 1 and 200),
  result         text not null default 'pending' check (result in ('pending', 'pass', 'fail')),
  note           text not null default '' check (length(note) <= 500),
  constraint pm_visit_items_position unique (visit_id, position),
  constraint pm_visit_items_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint pm_visit_items_visit_fk foreign key (tenant_id, visit_id) references pm_visits (tenant_id, id) on delete cascade,
  constraint pm_visit_items_elevator_fk foreign key (tenant_id, elevator_id) references elevators (tenant_id, id) on delete set null (elevator_id)
);
create index if not exists pm_visit_items_tenant_idx on pm_visit_items (tenant_id);
create unique index if not exists pm_visit_items_tenant_visit_key on pm_visit_items (tenant_id, visit_id, id);
create index if not exists pm_visit_items_elevator_idx on pm_visit_items (elevator_id);

create table if not exists pm_visit_attachments (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null default insert_tenant_id(),
  visit_id    uuid not null,
  item_id     uuid,
  kind        text not null check (kind in ('photo', 'signature')),
  mime        text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  size        integer not null check (size > 0),
  storage_key text not null,
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_by  uuid,
  created_at  timestamptz not null default now(),
  constraint pm_visit_attachments_kind_item check ((kind = 'photo') = (item_id is not null)),
  constraint pm_visit_attachments_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint pm_visit_attachments_visit_fk foreign key (tenant_id, visit_id) references pm_visits (tenant_id, id) on delete cascade,
  constraint pm_visit_attachments_item_fk foreign key (tenant_id, visit_id, item_id) references pm_visit_items (tenant_id, visit_id, id) on delete cascade,
  constraint pm_visit_attachments_creator_fk foreign key (tenant_id, created_by) references users (tenant_id, id) on delete set null (created_by)
);
create index if not exists pm_visit_attachments_tenant_idx on pm_visit_attachments (tenant_id);
create unique index if not exists pm_visit_attachments_storage_key_uq on pm_visit_attachments (storage_key);
create unique index if not exists pm_visit_attachments_signature_uq on pm_visit_attachments (visit_id) where kind = 'signature';
create index if not exists pm_visit_attachments_item_idx on pm_visit_attachments (item_id);

do $$
declare t text;
begin
  foreach t in array array['pm_schedules', 'pm_visits', 'pm_visit_items', 'pm_visit_attachments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('drop policy if exists tenant_isolation on %I', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id())', t);
    execute format('grant select, insert, update, delete on %I to elevator_app', t);
  end loop;
end $$;

drop trigger if exists pm_visit_attachments_storage_gc on pm_visit_attachments;
create trigger pm_visit_attachments_storage_gc after delete or update of storage_key on pm_visit_attachments
  for each row execute function storage_gc_enqueue();

-- مدة العقد إن كان يقبل زيارات الآن (معتمد، فعّال، بزيارات دورية)؛ وإلا لا صف. تاريخ غير صالح في العقد = لا صف
create or replace function pm_contract_window(p_root uuid) returns table (start_on date, end_on date) language plpgsql stable as $$
declare d record;
begin
  select x.meta, x.issue_date into d from documents x left join contract_tracking t on t.root_id = x.root_id
   where x.root_id = p_root and x.doc_type = 'contract' and x.status = 'confirmed'
     and coalesce(t.state, 'active') = 'active' and coalesce(t.requires_periodic_visits, true)
   order by x.revision desc limit 1;
  if not found then return; end if;
  start_on := coalesce(nullif(d.meta->>'startDate', '')::date, d.issue_date);
  end_on := coalesce(nullif(d.meta->>'endDate', '')::date, (start_on + interval '1 year' - interval '1 day')::date);
  return next;
exception when invalid_datetime_format or datetime_field_overflow then return;
end $$;

-- زيارات الجداول الفعّالة للمنشآت النشطة: كل موعد حان ولم يُنشأ (يستدرك انقطاع المهمة) + الموعد القادم مفتوحاً دائماً.
-- الموعد يُحسب من البداية (31 يناير => 28 فبراير => 31 مارس)، والجمعة تُؤخَّر للسبت. إعادة التشغيل لا تكرر ولا تغيّر شيئاً.
create or replace function generate_pm_visits(p_today date default (now() at time zone 'Asia/Riyadh')::date) returns integer language plpgsql as $$
declare s record; w record; k integer; step integer; due date; first_day date; last_day date; site text; n integer; added integer := 0;
begin
  for s in select sc.* from pm_schedules sc join tenants t on t.id = sc.tenant_id
            where sc.active and t.status = 'active' order by sc.id for update of sc
  loop
    first_day := greatest(s.start_date, s.generate_from);
    last_day := coalesce(s.end_date, 'infinity'::date);
    if s.contract_root_id is not null then
      select * into w from pm_contract_window(s.contract_root_id);
      if not found then continue; end if;
      first_day := greatest(first_day, w.start_on);
      last_day := least(last_day, w.end_on);
      select concat_ws(' - ', cl.name, nullif(btrim(d.project_location), '')) into site
        from documents d join clients cl on cl.id = d.client_id
       where d.root_id = s.contract_root_id and d.status = 'confirmed' order by d.revision desc limit 1;
    else
      select concat_ws(' - ', nullif(btrim(b.label), ''), b.name) into site
        from buildings b where b.id = coalesce(s.building_id, (select e.building_id from elevators e where e.id = s.elevator_id));
    end if;
    step := case s.frequency when 'monthly' then 1 when 'quarterly' then 3 when 'semi_annual' then 6 else 12 end;
    k := greatest(0, ((extract(year from first_day) - extract(year from s.start_date)) * 12
                      + extract(month from first_day) - extract(month from s.start_date))::integer / step - 1);
    loop
      due := (s.start_date + make_interval(months => k * step))::date;
      k := k + 1;
      continue when due < first_day;
      exit when due > last_day;
      insert into pm_visits (tenant_id, schedule_id, title, site_name, due_date, scheduled_date, assigned_to)
        values (s.tenant_id, s.id, s.title, coalesce(site, ''), due, due + (case when extract(isodow from due) = 5 then 1 else 0 end), s.assigned_to)
        on conflict (schedule_id, due_date) do nothing;
      get diagnostics n = row_count; added := added + n;
      -- يتوقف عند أول موعد قادم لم يبدأ (ما أُنجز قبل موعده يليه الموعد الذي بعده)
      exit when due > p_today and exists (select 1 from pm_visits v where v.schedule_id = s.id and v.due_date = due and v.status = 'scheduled');
    end loop;
  end loop;
  return added;
end $$;
grant execute on function pm_contract_window(uuid), generate_pm_visits(date) to elevator_app;

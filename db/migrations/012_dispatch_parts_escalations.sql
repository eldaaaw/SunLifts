-- =====================================================================
-- 012: توزيع البلاغات وقطع الغيار والتصعيد. آمن لو أُعيد.
--  - tickets: acknowledged_at (استلام البلاغ)، arrived_at (الوصول للموقع)، resolved_at (= completed_at نفسه، عمود محسوب فلا
--    يختلفان)، sla_started_at (بداية احتساب المهلة: التسجيل أو آخر إعادة فتح بعد الإغلاق).
--  - ticket_dispatch_events: سجل التوزيع الداخلي (استلام، تكليف، وصول، أهمية، ملاحظة). لا يُعرض في بوابة العملاء.
--  - ticket_escalations: تصعيد واحد لكل (بلاغ، دورة فتح، سبب، مستوى) مهما تكررت المهمة أو تزامنت.
--  - spare_parts وpart_stock_movements (سجل يُضاف إليه فقط) وticket_part_usages (محجوز ← مصروف). الرصيد من part_stock_balances.
-- =====================================================================
alter table tickets add column if not exists acknowledged_at timestamptz;
alter table tickets add column if not exists arrived_at      timestamptz;
alter table tickets add column if not exists sla_started_at  timestamptz not null default now();
alter table tickets add column if not exists resolved_at     timestamptz generated always as (completed_at) stored;
create unique index if not exists tickets_tenant_id_key on tickets (tenant_id, id);

-- البلاغات السابقة: أوقاتها من مسارها المحفوظ (history)
do $$
begin
  if not exists (select 1 from data_migrations where name = '012_dispatch_parts_escalations') then
    update tickets t set
      sla_started_at  = case when t.reopen_count > 0 then coalesce((t.history->>'open')::timestamptz, t.created_at) else t.created_at end,
      arrived_at      = (t.history->>'visited')::timestamptz,
      acknowledged_at = (select min(h.value::timestamptz) from jsonb_each_text(t.history) h where h.key <> 'open');
    insert into data_migrations (name) values ('012_dispatch_parts_escalations');
  end if;
end $$;
alter table tickets drop constraint if exists tickets_arrived_acknowledged;
alter table tickets add constraint tickets_arrived_acknowledged check (arrived_at is null or acknowledged_at is not null);

create table if not exists ticket_dispatch_events (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null default insert_tenant_id(),
  ticket_id  uuid not null,
  kind       text not null check (kind in ('acknowledged', 'assigned', 'unassigned', 'arrived', 'priority', 'status', 'note')),
  from_value text not null default '',
  to_value   text not null default '',
  note       text not null default '' check (length(note) <= 1000),
  created_by uuid,
  created_at timestamptz not null default clock_timestamp(),
  constraint ticket_dispatch_events_note check (kind <> 'note' or btrim(note) <> ''),
  constraint ticket_dispatch_events_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint ticket_dispatch_events_ticket_fk foreign key (tenant_id, ticket_id) references tickets (tenant_id, id) on delete cascade,
  constraint ticket_dispatch_events_creator_fk foreign key (tenant_id, created_by) references users (tenant_id, id) on delete set null (created_by)
);
create index if not exists ticket_dispatch_events_tenant_idx on ticket_dispatch_events (tenant_id);
create index if not exists ticket_dispatch_events_ticket_idx on ticket_dispatch_events (ticket_id, created_at);

create table if not exists ticket_escalations (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null default insert_tenant_id(),
  ticket_id    uuid not null,
  cycle        integer not null default 0,
  reason       text not null check (reason in ('acknowledge', 'arrive', 'resolve', 'manual')),
  level        smallint not null check (level between 1 and 3),
  due_at       timestamptz,
  note         text not null default '' check (length(note) <= 1000),
  sms_status   text not null default 'none' check (sms_status in ('none', 'pending', 'sending', 'sent', 'failed')),
  sms_attempts integer not null default 0,
  sms_at       timestamptz,
  created_by   uuid,
  created_at   timestamptz not null default now(),
  constraint ticket_escalations_once unique (tenant_id, ticket_id, cycle, reason, level),
  constraint ticket_escalations_manual check (reason <> 'manual' or btrim(note) <> ''),
  constraint ticket_escalations_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint ticket_escalations_ticket_fk foreign key (tenant_id, ticket_id) references tickets (tenant_id, id) on delete cascade,
  constraint ticket_escalations_creator_fk foreign key (tenant_id, created_by) references users (tenant_id, id) on delete set null (created_by)
);
create index if not exists ticket_escalations_tenant_idx on ticket_escalations (tenant_id);
create index if not exists ticket_escalations_ticket_idx on ticket_escalations (ticket_id);
create index if not exists ticket_escalations_sms_idx on ticket_escalations (tenant_id) where sms_status in ('pending', 'failed');

create table if not exists spare_parts (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null default insert_tenant_id(),
  code       text not null check (length(btrim(code)) between 1 and 40),
  name       text not null check (length(btrim(name)) between 1 and 200),
  unit       text not null default 'قطعة' check (length(btrim(unit)) between 1 and 40),
  unit_price numeric(14,2) not null default 0 check (unit_price >= 0),
  unit_cost  numeric(14,2) check (unit_cost >= 0),
  min_stock  numeric(12,2) not null default 0 check (min_stock >= 0),
  location   text not null default '' check (length(location) <= 100),
  active     boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint spare_parts_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint spare_parts_creator_fk foreign key (tenant_id, created_by) references users (tenant_id, id) on delete set null (created_by)
);
create index if not exists spare_parts_tenant_idx on spare_parts (tenant_id);
create unique index if not exists spare_parts_tenant_id_key on spare_parts (tenant_id, id);
create unique index if not exists spare_parts_code_key on spare_parts (tenant_id, lower(code));

create table if not exists ticket_part_usages (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null default insert_tenant_id(),
  ticket_id      uuid not null,
  part_id        uuid not null,
  quantity       numeric(12,2) not null check (quantity > 0),
  status         text not null default 'reserved' check (status in ('reserved', 'consumed', 'released', 'returned')),
  -- العرض الذي أُضيف إليه بند هذه القطعة: يمنع تكراره عند الضغط مرة أخرى، ويُفرَّغ بحذف العرض
  quoted_root_id uuid,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  settled_by     uuid,
  settled_at     timestamptz,
  constraint ticket_part_usages_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint ticket_part_usages_ticket_fk foreign key (tenant_id, ticket_id) references tickets (tenant_id, id) on delete cascade,
  constraint ticket_part_usages_part_fk foreign key (tenant_id, part_id) references spare_parts (tenant_id, id) on delete restrict,
  constraint ticket_part_usages_quote_fk foreign key (tenant_id, quoted_root_id) references documents (tenant_id, id) on delete set null (quoted_root_id),
  constraint ticket_part_usages_creator_fk foreign key (tenant_id, created_by) references users (tenant_id, id) on delete set null (created_by),
  constraint ticket_part_usages_settler_fk foreign key (tenant_id, settled_by) references users (tenant_id, id) on delete set null (settled_by)
);
create index if not exists ticket_part_usages_tenant_idx on ticket_part_usages (tenant_id);
create unique index if not exists ticket_part_usages_tenant_id_key on ticket_part_usages (tenant_id, id);
create index if not exists ticket_part_usages_ticket_idx on ticket_part_usages (ticket_id);
create index if not exists ticket_part_usages_part_idx on ticket_part_usages (part_id) where status = 'reserved';
create index if not exists ticket_part_usages_quote_idx on ticket_part_usages (quoted_root_id) where quoted_root_id is not null;

create table if not exists part_stock_movements (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null default insert_tenant_id(),
  part_id    uuid not null,
  kind       text not null check (kind in ('receipt', 'adjustment', 'consume', 'return')),
  quantity   numeric(12,2) not null,
  usage_id   uuid,
  note       text not null default '' check (length(note) <= 500),
  created_by uuid,
  created_at timestamptz not null default clock_timestamp(),
  constraint part_stock_movements_sign check (case kind when 'consume' then quantity < 0 when 'adjustment' then quantity <> 0 else quantity > 0 end),
  constraint part_stock_movements_reason check (kind <> 'adjustment' or btrim(note) <> ''),
  constraint part_stock_movements_once unique (tenant_id, usage_id, kind),
  constraint part_stock_movements_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint part_stock_movements_part_fk foreign key (tenant_id, part_id) references spare_parts (tenant_id, id) on delete restrict,
  constraint part_stock_movements_usage_fk foreign key (tenant_id, usage_id) references ticket_part_usages (tenant_id, id) on delete set null (usage_id),
  constraint part_stock_movements_creator_fk foreign key (tenant_id, created_by) references users (tenant_id, id) on delete set null (created_by)
);
create index if not exists part_stock_movements_tenant_idx on part_stock_movements (tenant_id);
create index if not exists part_stock_movements_part_idx on part_stock_movements (part_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['spare_parts', 'part_stock_movements', 'ticket_dispatch_events', 'ticket_part_usages', 'ticket_escalations'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('drop policy if exists tenant_isolation on %I', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id())', t);
    execute format('grant select, insert, update, delete on %I to elevator_app', t);
  end loop;
end $$;
-- سجل الحركات وسجل التوزيع يُضاف إليهما فقط: التصحيح حركة جديدة لا تعديل قديمة
revoke update, delete on part_stock_movements, ticket_dispatch_events from elevator_app;

-- رصيد كل قطعة بصلاحية المستدعي: الموجود من الحركات، والمحجوز من بلاغات لم يُصرف لها بعد، والمتاح = الفرق
create or replace view part_stock_balances with (security_invoker = true) as
select p.tenant_id, p.id as part_id, b.on_hand, b.reserved, b.on_hand - b.reserved as available,
       p.active and b.on_hand - b.reserved < p.min_stock as low
  from spare_parts p cross join lateral (
    select coalesce((select sum(m.quantity) from part_stock_movements m where m.part_id = p.id), 0)::numeric(12,2) as on_hand,
           coalesce((select sum(u.quantity) from ticket_part_usages u where u.part_id = p.id and u.status = 'reserved'), 0)::numeric(12,2) as reserved
  ) b;
grant select on part_stock_balances to elevator_app;

-- الحاجز الأخير ضد الصرف الزائد: يقفل القطعة ثم يرفض ما يجعل المتاح سالباً، أياً كان مسار الكتابة والتزامن
create or replace function check_part_stock() returns trigger language plpgsql as $$
declare a numeric;
begin
  perform 1 from spare_parts where id = new.part_id for update;
  select available into a from part_stock_balances where part_id = new.part_id;
  if a < 0 then raise exception 'insufficient stock for part %', new.part_id using errcode = 'P0012'; end if;
  return null;
end $$;
drop trigger if exists part_stock_movements_check on part_stock_movements;
create constraint trigger part_stock_movements_check after insert on part_stock_movements deferrable initially deferred for each row execute function check_part_stock();
drop trigger if exists ticket_part_usages_check on ticket_part_usages;
create constraint trigger ticket_part_usages_check after insert or update of quantity, status on ticket_part_usages deferrable initially deferred for each row execute function check_part_stock();
grant execute on function check_part_stock() to elevator_app;

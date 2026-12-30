-- =====================================================================
-- 011: بوابة العملاء وملاك المباني. آمن لو أُعيد.
--  - portal_users: مستخدم بوابة لعميل واحد، بجواله، منفصل عن users (لا دور ولا صلاحيات موظف). كلمة المرور يضعها بنفسه من
--    رابط الدعوة (invite_hash: بصمة الرمز لا الرمز). الملغى بلا كلمة مرور ولا دعوة.
--  - portal_building_access: المباني الممنوحة. لا منح = لا بيانات.
--  - portal_sessions: جلسات البوابة، منفصلة عن sessions. تحت RLS: المنشأة داخل الكوكي الموقَّع (lib/portal-auth.ts).
--  - tickets.portal_user_id: البلاغ المسجَّل من البوابة.
-- =====================================================================
create table if not exists portal_users (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null default insert_tenant_id(),
  client_id         uuid not null,
  name              text not null check (length(btrim(name)) between 1 and 100),
  phone             text not null check (phone ~ '^05[0-9]{8}$'),
  password_hash     text,
  can_view_finance  boolean not null default false,
  active            boolean not null default true,
  invite_hash       text,
  invite_expires_at timestamptz,
  invited_at        timestamptz not null default now(),
  accepted_at       timestamptz,
  last_login_at     timestamptz,
  revoked_at        timestamptz,
  created_by        uuid,
  created_at        timestamptz not null default now(),
  constraint portal_users_phone_key unique (tenant_id, phone),
  constraint portal_users_revoked check (active or (password_hash is null and invite_hash is null)),
  constraint portal_users_invite check ((invite_hash is null) = (invite_expires_at is null)),
  constraint portal_users_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint portal_users_client_fk foreign key (tenant_id, client_id) references clients (tenant_id, id) on delete cascade,
  constraint portal_users_creator_fk foreign key (tenant_id, created_by) references users (tenant_id, id) on delete set null (created_by)
);
create index if not exists portal_users_tenant_idx on portal_users (tenant_id);
create unique index if not exists portal_users_tenant_id_key on portal_users (tenant_id, id);
create index if not exists portal_users_client_idx on portal_users (client_id);

create table if not exists portal_building_access (
  tenant_id      uuid not null default insert_tenant_id(),
  portal_user_id uuid not null,
  building_id    uuid not null,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  constraint portal_building_access_pkey primary key (tenant_id, portal_user_id, building_id),
  constraint portal_building_access_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint portal_building_access_user_fk foreign key (tenant_id, portal_user_id) references portal_users (tenant_id, id) on delete cascade,
  constraint portal_building_access_building_fk foreign key (tenant_id, building_id) references buildings (tenant_id, id) on delete cascade,
  constraint portal_building_access_creator_fk foreign key (tenant_id, created_by) references users (tenant_id, id) on delete set null (created_by)
);
create index if not exists portal_building_access_tenant_idx on portal_building_access (tenant_id);
create index if not exists portal_building_access_building_idx on portal_building_access (building_id);

create table if not exists portal_sessions (
  token_hash     text primary key,
  tenant_id      uuid not null default insert_tenant_id(),
  portal_user_id uuid not null,
  created_at     timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  expires_at     timestamptz not null,
  constraint portal_sessions_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint portal_sessions_user_fk foreign key (tenant_id, portal_user_id) references portal_users (tenant_id, id) on delete cascade
);
create index if not exists portal_sessions_tenant_idx on portal_sessions (tenant_id);
create index if not exists portal_sessions_user_idx on portal_sessions (portal_user_id);

alter table tickets add column if not exists portal_user_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'tickets'::regclass and conname = 'tickets_portal_user_fk') then
    alter table tickets add constraint tickets_portal_user_fk foreign key (tenant_id, portal_user_id) references portal_users (tenant_id, id) on delete set null (portal_user_id);
  end if;
end $$;
create index if not exists tickets_portal_user_idx on tickets (portal_user_id) where portal_user_id is not null;

do $$
declare t text;
begin
  foreach t in array array['portal_users', 'portal_building_access', 'portal_sessions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('drop policy if exists tenant_isolation on %I', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id())', t);
    execute format('grant select, insert, update, delete on %I to elevator_app', t);
  end loop;
end $$;

-- مصدر الصلاحية الوحيد في البوابة: مباني المستخدم الفعّال الممنوحة له وما زالت لعميله. لا منح => لا صف => لا يرى شيئاً.
-- مبنى انتقل إلى عميل آخر يخرج من الوصول تلقائياً ولو بقي منحه.
create or replace function portal_building_ids(p_user uuid) returns setof uuid language sql stable as $$
  select b.id from portal_users u
    join portal_building_access a on a.portal_user_id = u.id
    join buildings b on b.id = a.building_id and b.client_id = u.client_id
   where u.id = p_user and u.active
$$;

-- الوثيقة المالية: لعميل المستخدم، ولها مبنى معروف واحد على الأقل، وكل مبانيها ممنوحة. مبنى واحد خارج المنح يخفيها كلها
-- (المبلغ لا يُقسَّم على المباني)، ووثيقة بلا مبنى معروف لا تظهر.
create or replace function portal_document_visible(p_user uuid, p_root uuid) returns boolean language sql stable as $$
  with doc as (
    select d.client_id, nullif(btrim(d.meta->>'buildingId'), '') as building
      from documents d where d.root_id = p_root and d.status = 'confirmed' order by d.revision desc limit 1
  ), sites as (
    select e.building_id::text as id from contract_elevators_link l join elevators e on e.id = l.elevator_id where l.contract_root_id = p_root
    union
    select building from doc where building is not null
  )
  select exists (select 1 from doc join portal_users u on u.client_id = doc.client_id where u.id = p_user and u.active)
     and exists (select 1 from sites)
     and not exists (select 1 from sites where id not in (select g::text from portal_building_ids(p_user) g))
$$;

-- مبنى كل بند في زيارة صيانة وقائية (null = غير معروف: مصعد حُذف أو عقد بلا مصاعد)
create or replace function pm_item_building(p_item uuid) returns uuid language sql stable as $$
  select coalesce(e.building_id, s.building_id, te.building_id)
    from pm_visit_items i join pm_visits v on v.id = i.visit_id join pm_schedules s on s.id = v.schedule_id
    left join elevators e on e.id = i.elevator_id left join elevators te on te.id = s.elevator_id
   where i.id = p_item
$$;

-- وصول المستخدم إلى زيارة: full = كل مبانيها ممنوحة، partial = بعضها (بنود مبانيه وحدها)، null = لا وصول
create or replace function portal_pm_access(p_user uuid, p_visit uuid) returns text language sql stable as $$
  with sites as (
    select pm_item_building(i.id) as id from pm_visit_items i where i.visit_id = p_visit
    union all
    select x.id from pm_visits v join pm_schedules s on s.id = v.schedule_id
      cross join lateral (
        select s.building_id as id where s.building_id is not null
        union all select te.building_id from elevators te where te.id = s.elevator_id
        union all select e.building_id from contract_elevators_link l join elevators e on e.id = l.elevator_id where l.contract_root_id = s.contract_root_id
      ) x
     where v.id = p_visit and not exists (select 1 from pm_visit_items i where i.visit_id = p_visit)
  ), m as (
    select count(*) as n, count(*) filter (where id in (select portal_building_ids(p_user))) as ok from sites
  )
  select case when ok = 0 then null when ok = n then 'full' else 'partial' end from m
$$;
grant execute on function portal_building_ids(uuid), portal_document_visible(uuid, uuid), pm_item_building(uuid), portal_pm_access(uuid, uuid) to elevator_app;

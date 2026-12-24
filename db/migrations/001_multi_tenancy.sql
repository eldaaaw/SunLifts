-- =====================================================================
-- 001: تعدد المستأجرين (Phase 4A، الخطوة 1: البنية). آمن لو أُعيد.
--  - tenants: كل منشأة مستأجر. كل جدول بيانات يحمل tenant_id (افتراضيه insert_tenant_id())، وسياسة RLS
--    tenant_isolation: tenant_id = current_tenant_id() (من app.tenant_id المضبوط لكل معاملة؛ بلا ضبط = لا صفوف).
--  - الجداول العامة: tenants، auth_throttle، data_migrations (بلا tenant_id)، وsessions وverification_codes (تُقرأ قبل معرفة
--    المستأجر فلا RLS عليها، وتحمل tenant_id بمفتاح مركّب إلى المستخدم).
--  - انتقالي (الخطوتان 1 و2): insert_tenant_id() يرجع إلى المستأجر «default» إن لم يُضبط سياق، والتطبيق يتصل بالمالك
--    (RLS غير مُلزِم له). الخطوة 3 تجعله صارماً وتفرض RLS (FORCE) على دور تشغيل بلا تجاوز.
--  - التفرّد لكل مستأجر: أسماء المستخدمين والأدوار وأرقام الوثائق والمصاعد والبلاغات والمطالبات والعهد والخيارات والوحدات
--    والموردين، والمفاتيح الأساسية للإعدادات والعدّادات. التسلسلات العامة صارت عدّادات لكل مستأجر (tenant_counters).
--  - المفاتيح الأجنبية مركّبة (tenant_id, العمود) => (tenant_id, id): لا يمكن أن يشير صف في مستأجر إلى صف في غيره،
--    ولو بمعرّف UUID صحيح (فحص FK يعمل بصلاحية المالك فلا تحميه RLS وحدها). SET NULL يصفّر العمود وحده لا tenant_id.
--  - الواجهات (views) بصلاحية المستدعي (security_invoker) فتسري عليها RLS.
-- =====================================================================

-- 1) المستأجرون وسياق المستأجر
create table if not exists tenants (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  name       text not null check (length(btrim(name)) between 1 and 200),
  status     text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now()
);
alter table tenants enable row level security;
drop policy if exists tenant_self on tenants;
create policy tenant_self on tenants using (id = nullif(current_setting('app.tenant_id', true), '')::uuid);
insert into tenants (slug, name) values ('default', 'المنشأة') on conflict (slug) do nothing;

-- المستأجر المضبوط للمعاملة الحالية (set_config('app.tenant_id', …, true))، أو null
create or replace function current_tenant_id() returns uuid language sql stable as $$
  select nullif(current_setting('app.tenant_id', true), '')::uuid
$$;
-- مستأجر الصفوف الجديدة. انتقالي: بلا سياق = المستأجر «default». يُنشأ مرة واحدة فقط، فلا تعيد إعادةُ تشغيل هذا الترحيل
-- النسخةَ المتسامحة فوق النسخة الصارمة التي يضعها 003
do $$
begin
  if to_regprocedure('insert_tenant_id()') is null then
    create function insert_tenant_id() returns uuid language sql stable as $f$
      select coalesce(current_tenant_id(), (select id from tenants where slug = 'default'))
    $f$;
  end if;
end $$;

-- 2) عدّادات لكل مستأجر (بدل التسلسلات العامة)
create table if not exists tenant_counters (
  tenant_id uuid not null,
  name      text not null,
  value     bigint not null,
  primary key (tenant_id, name)
);
-- الرقم التالي لعدّاد في مستأجر الصف الجديد: أول استدعاء يعيد p_start، ثم يزيد واحداً (قفل الصف حتى نهاية المعاملة)
create or replace function next_tenant_counter(p_name text, p_start bigint) returns bigint language plpgsql volatile as $$
declare v bigint;
begin
  insert into tenant_counters (tenant_id, name, value) values (insert_tenant_id(), p_name, p_start)
  on conflict (tenant_id, name) do update set value = tenant_counters.value + 1
  returning value into v;
  return v;
end $$;

-- 3) tenant_id وسياسة العزل على كل جدول بيانات
do $$
declare t text; d uuid := (select id from tenants where slug = 'default');
begin
  for t in select c.relname from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
              and c.relname not in ('tenants', 'auth_throttle', 'data_migrations', 'sessions', 'verification_codes')
            order by c.relname loop
    execute format('alter table %I add column if not exists tenant_id uuid', t);
    execute format('update %I set tenant_id = $1 where tenant_id is null', t) using d;
    execute format('alter table %I alter column tenant_id set default insert_tenant_id(), alter column tenant_id set not null', t);
    if not exists (select 1 from pg_constraint where conrelid = t::regclass and conname = t || '_tenant_fk') then
      execute format('alter table %I add constraint %I foreign key (tenant_id) references tenants (id)', t, t || '_tenant_fk');
    end if;
    execute format('create index if not exists %I on %I (tenant_id)', t || '_tenant_idx', t);
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on %I', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id())', t);
  end loop;
end $$;

-- 4) التفرّد داخل المستأجر
alter table users     drop constraint if exists users_username_key;      drop index if exists users_username_key;
create unique index if not exists users_tenant_username_key on users (tenant_id, lower(username));
alter table roles     drop constraint if exists roles_name_key;          drop index if exists roles_name_key;
create unique index if not exists roles_tenant_name_key on roles (tenant_id, name);
alter table documents drop constraint if exists documents_serial_number_key; drop index if exists documents_serial_number_key;
create unique index if not exists documents_tenant_serial_key on documents (tenant_id, serial_number);
alter table elevators drop constraint if exists elevators_serial_number_key; drop index if exists elevators_serial_number_key;
create unique index if not exists elevators_tenant_serial_key on elevators (tenant_id, serial_number);
alter table inspections drop constraint if exists inspections_serial_key; drop index if exists inspections_serial_key;
create unique index if not exists inspections_tenant_serial_key on inspections (tenant_id, serial);
alter table invoices  drop constraint if exists invoices_number_key;     drop index if exists invoices_number_key;
create unique index if not exists invoices_tenant_number_key on invoices (tenant_id, number);
alter table tickets   drop constraint if exists tickets_number_key;      drop index if exists tickets_number_key;
create unique index if not exists tickets_tenant_number_key on tickets (tenant_id, number);
alter table custodies drop constraint if exists custodies_number_key;    drop index if exists custodies_number_key;
create unique index if not exists custodies_tenant_number_key on custodies (tenant_id, number);
alter table field_options drop constraint if exists field_options_kind_value_key; drop index if exists field_options_kind_value_key;
create unique index if not exists field_options_tenant_kind_value_key on field_options (tenant_id, kind, value);
alter table units     drop constraint if exists units_name_key;          drop index if exists units_name_key;
create unique index if not exists units_tenant_name_key on units (tenant_id, name);
alter table suppliers drop constraint if exists suppliers_vat_number_key; drop index if exists suppliers_vat_number_key;
create unique index if not exists suppliers_tenant_vat_key on suppliers (tenant_id, vat_number);

-- 5) المفاتيح الأساسية للإعدادات والعدّادات لكل مستأجر (company_settings: يبقى العمود id = 1 لكل صف توافقاً مع where id = 1)
do $$
declare r record;
begin
  for r in select * from (values
      ('app_settings', 'tenant_id, key'), ('brand_assets', 'tenant_id, slot'), ('company_settings', 'tenant_id'),
      ('inspection_counters', 'tenant_id, year'), ('payroll_months', 'tenant_id, period'), ('serial_counters', 'tenant_id, doc_type, year')) v(t, cols)
  loop
    if (select pg_get_constraintdef(oid) from pg_constraint where conrelid = r.t::regclass and contype = 'p') <> format('PRIMARY KEY (%s)', r.cols) then
      execute format('alter table %I drop constraint %I', r.t, r.t || '_pkey');
      execute format('alter table %I add constraint %I primary key (%s)', r.t, r.t || '_pkey', r.cols);
    end if;
  end loop;
end $$;

-- 6) التسلسلات العامة => عدّادات لكل مستأجر (تبدأ بعد أكبر رقم مستعمل في كل مستأجر)
alter table tickets   alter column number drop identity if exists;    -- كانت أعمدة هوية (identity) بتسلسل عام
alter table invoices  alter column number drop identity if exists;
alter table custodies alter column number drop identity if exists;
alter table elevators alter column serial_number set default ('E-' || next_tenant_counter('elevator_serial', 1500));
alter table tickets   alter column number set default next_tenant_counter('ticket_number', 1001);
alter table invoices  alter column number set default next_tenant_counter('invoice_number', 1001);
alter table custodies alter column number set default next_tenant_counter('custody_number', 1);
insert into tenant_counters (tenant_id, name, value)
  select tenant_id, 'elevator_serial', max(nullif(regexp_replace(serial_number, '\D', '', 'g'), '')::bigint) from elevators group by tenant_id
  union all select tenant_id, 'ticket_number', max(number) from tickets group by tenant_id
  union all select tenant_id, 'invoice_number', max(number) from invoices group by tenant_id
  union all select tenant_id, 'custody_number', max(number) from custodies group by tenant_id
on conflict (tenant_id, name) do update set value = greatest(tenant_counters.value, excluded.value);
drop sequence if exists elevator_serial_seq;
drop sequence if exists tickets_number_seq;
drop sequence if exists invoices_number_seq;
drop sequence if exists custodies_number_seq;

-- 7) المفاتيح الأجنبية بين جداول المستأجرين: (tenant_id, العمود) => (tenant_id, المرجع)
do $$
declare r record; act text;
begin
  for r in
    select c.conname, c.conrelid::regclass as child, c.confrelid::regclass as parent, cp.relname as parent_name,
           a.attname as col, af.attname as refcol, c.confdeltype
      from pg_constraint c
      join pg_class cp on cp.oid = c.confrelid
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      join pg_attribute af on af.attrelid = c.confrelid and af.attnum = c.confkey[1]
     where c.contype = 'f' and c.connamespace = 'public'::regnamespace and array_length(c.conkey, 1) = 1
       and c.confrelid <> 'tenants'::regclass
       and exists (select 1 from pg_attribute x where x.attrelid = c.conrelid and x.attname = 'tenant_id' and not x.attisdropped)
       and exists (select 1 from pg_attribute x where x.attrelid = c.confrelid and x.attname = 'tenant_id' and not x.attisdropped)
     order by c.conrelid::regclass::text, c.conname
  loop
    act := case r.confdeltype when 'c' then 'cascade' when 'r' then 'restrict' when 'n' then format('set null (%I)', r.col)
                              when 'd' then format('set default (%I)', r.col) else 'no action' end;
    execute format('create unique index if not exists %I on %s (tenant_id, %I)', left(r.parent_name || '_tenant_' || r.refcol || '_key', 63), r.parent, r.refcol);
    execute format('alter table %s drop constraint %I', r.child, r.conname);
    execute format('alter table %s add constraint %I foreign key (tenant_id, %I) references %s (tenant_id, %I) on delete %s',
                   r.child, r.conname, r.col, r.parent, r.refcol, act);
  end loop;
end $$;

-- 8) الدوال: كل ما يكتب في جدول آخر يأخذ المستأجر من صفه، لا من السياق (الكنّاس والجدولة تعمل بلا سياق)
create or replace function next_serial_value(p_type doc_type, p_year integer) returns integer language sql as $$
  insert into serial_counters (tenant_id, doc_type, year, last_value)
  values (insert_tenant_id(), p_type, p_year, 1)
  on conflict (tenant_id, doc_type, year)
  do update set last_value = serial_counters.last_value + 1
  returning last_value;
$$;

drop function if exists invoice_default_vat_rate(uuid, uuid);
create or replace function invoice_default_vat_rate(p_quote uuid, p_contract uuid, p_tenant uuid) returns numeric language sql stable as $$
  select coalesce(
    (select d.vat_rate from documents d where d.tenant_id = p_tenant and d.root_id = coalesce(p_quote, p_contract)
      order by (d.status = 'confirmed') desc, d.revision desc limit 1),
    (select s.vat_rate from company_settings s where s.tenant_id = p_tenant),
    15)
$$;
create or replace function invoices_vat_split() returns trigger language plpgsql as $$
begin
  if new.vat_rate is null then new.vat_rate := invoice_default_vat_rate(new.quote_root_id, new.contract_root_id, new.tenant_id); end if;
  new.net_amount := round(new.amount * 100 / (100 + new.vat_rate), 2);
  new.vat_amount := new.amount - new.net_amount;
  return new;
end $$;

create or replace function storage_gc_enqueue() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' or new.storage_key is distinct from old.storage_key then
    insert into storage_gc (tenant_id, key, delete_after, reason) values (old.tenant_id, old.storage_key, now(), tg_table_name)
    on conflict (key) do update set delete_after = least(storage_gc.delete_after, excluded.delete_after), reason = excluded.reason;
  end if;
  return null;
end $$;

create or replace function refresh_contract_next_visit(p_root uuid) returns void language plpgsql as $$
declare t uuid;
begin
  select tenant_id into t from documents where id = p_root and doc_type = 'contract';
  if t is null then return; end if;
  insert into contract_tracking(tenant_id, root_id, next_visit_date)
  values(t, p_root, (select min(scheduled_date) from monthly_visits
    where contract_root_id=p_root and status='scheduled'
      and scheduled_date >= (now() at time zone 'Asia/Riyadh')::date))
  on conflict(root_id) do update set next_visit_date = case
    when contract_tracking.state='active' and contract_tracking.requires_periodic_visits then excluded.next_visit_date else null end;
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
  insert into visit_history(tenant_id, visit_id, action, actor_id, actor_name, before_data, after_data)
  values(new.tenant_id, new.id, kind, actor, coalesce((select display_name from users where id=actor and tenant_id=new.tenant_id),'النظام'),
    case when tg_op='UPDATE' then to_jsonb(old) else null end, to_jsonb(new));
  perform refresh_contract_next_visit(new.contract_root_id);
  return new;
end $$;

create or replace function generate_monthly_visits(p_today date default ((now() at time zone 'Asia/Riyadh'))::date) returns integer language plpgsql as $$
declare c record; m date; due date; moved date; start_on date; end_on date;
        rollout date; added integer := 0; n integer; ids uuid[];
begin
  -- Serialize concurrent cron/page requests. The unique constraint is a second safeguard.
  perform pg_advisory_xact_lock(20261013,12);
  for c in
    select distinct on(d.root_id) d.*, cl.name client_name, t.visit_day
      from documents d join clients cl on cl.id=d.client_id
      left join contract_tracking t on t.root_id=d.root_id
      where d.doc_type='contract' and d.status='confirmed' and coalesce(t.state,'active')='active'
        and coalesce(t.requires_periodic_visits,true)
      order by d.root_id,d.revision desc
  loop
    -- بداية الجدولة لمستأجر العقد
    select (value #>> '{}')::date into rollout from app_settings where key='monthly_visits_start' and tenant_id=c.tenant_id;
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
      insert into monthly_visits(tenant_id,contract_root_id,service_month,original_date,scheduled_date,site_name,floors,elevators_count,elevator_ids)
      values(c.tenant_id,c.root_id,m,due,moved,regexp_replace(btrim(c.client_name), '^(السيد|السيدة|شركة)\s*(/\s*(الشركة|السيد|السيدة))?\s*', '', 'i'),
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

-- 9) الواجهات بصلاحية المستدعي: تسري عليها سياسات الجداول
alter view contract_balances        set (security_invoker = true);
alter view quote_balances           set (security_invoker = true);
alter view contract_elevator_status set (security_invoker = true);

-- 10) إنشاء مستأجر جديد ببياناته الأولية (نفس بذور التثبيت الجديد في schema.sql؛ يتحقق منها tests/tenancy.test.ts)
create or replace function create_tenant(p_slug text, p_name text) returns uuid language plpgsql as $$
declare t uuid;
begin
  insert into tenants (slug, name) values (p_slug, p_name) returning id into t;
  insert into company_settings (tenant_id, company_name) values (t, '');
  insert into roles (tenant_id, name, permissions, is_admin) values
    (t, 'مدير', '{payments.opening,team.view}', true),
    (t, 'محاسب', '{agents.manage,agents.view,contracts.export,contracts.view,costs.view,dashboard.view,inspections.export,inspections.view,payments.delete,payments.edit,payments.manage,payroll.approve,payroll.create,payroll.delete,payroll.edit,payroll.export,payroll.self,payroll.view,purchases.create,purchases.delete,purchases.edit,purchases.export,purchases.view,quotes.export,quotes.view,reports.view,team.view,visits.view}', false),
    (t, 'مبيعات', '{catalog.add,catalog.manage,catalog.view,clients.manage,contracts.approve,contracts.create,contracts.edit,contracts.export,contracts.view,dashboard.view,inspections.edit,inspections.export,inspections.view,payroll.self,quotes.approve,quotes.create,quotes.edit,quotes.export,quotes.track,quotes.view,team.view,visits.manage,visits.view}', false),
    (t, 'مشاهد', '{contracts.export,contracts.view,dashboard.view,inspections.export,inspections.view,payroll.self,quotes.export,quotes.view,team.view,visits.view}', false);
  insert into field_options (tenant_id, kind, value) values
    (t, 'door_type', 'أوبن سنتر'), (t, 'door_type', 'تلسكوبيك'), (t, 'door_type', 'بانوراما'), (t, 'door_type', 'طعام'),
    (t, 'door_size', '80 سم'), (t, 'door_size', '100 سم'), (t, 'door_size', '120 سم'), (t, 'door_size', '150 سم'), (t, 'door_size', '200 سم'),
    (t, 'elevator_type', 'ركاب'), (t, 'elevator_type', 'أوتوماتيك'), (t, 'elevator_type', 'نصف أوتوماتيك'), (t, 'elevator_type', 'بانوراما'),
    (t, 'elevator_type', 'مطبخ'), (t, 'elevator_type', 'بضائع');
  insert into units (tenant_id, name)
    select t, u from unnest(array['عدد', 'مقطوعية', 'سنة', 'عام', 'شهر', 'م.ط', 'م²', 'م³', 'كجم', 'طن', 'لتر', 'يوم', 'ساعة', 'زيارة']) with ordinality x(u, o) order by o;
  insert into app_settings (tenant_id, key, value) values
    (t, 'monthly_visits_start', to_jsonb(date_trunc('month', now() at time zone 'Asia/Riyadh')::date::text)),
    (t, 'payroll', '{"cdShiftAllowance": 250, "overtimeRate": 150}'::jsonb);
  -- بند مثال في المكتبة (يعدّله المدير أو يحذفه)
  insert into catalog_items (tenant_id, description, unit, unit_price, category)
    select t, description, unit, unit_price, category from (values (
      'توريد كرت كنترول (Control Board) للمصعد مطابق لمواصفات ونظام تشغيل المصعد، شاملاً التوريد والفحص والاختبار والتأكد من توافقه مع لوحة التحكم والمكونات الكهربائية للمصعد، مع برمجته وتهيئته حسب الحاجة لضمان التشغيل بصورة سليمة وآمنة. ويشمل البند أجور التركيب والتوصيل والاختبار والتشغيل، على أن تكون أي أعمال إضافية أو قطع غيار أخرى غير مشمولة ضمن هذا البند بعرض سعر مستقل.',
      'مقطوعية', 1200::numeric, 'قطع غيار')) v(description, unit, unit_price, category);
  return t;
end $$;

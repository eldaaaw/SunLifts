-- ترحيل 008: المستخدمون والأدوار والجلسات + سجل العمليات + تذكيرات السداد والدفاع المدني + أرشيف المحذوفات.
-- آمن إن أُعيد تشغيله.

create table if not exists roles (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  permissions text[] not null default '{}',
  is_admin    boolean not null default false,      -- دور المدير: كل الصلاحيات دائماً ولا يُعدَّل
  created_at  timestamptz not null default now()
);

create table if not exists users (
  id            uuid primary key default gen_random_uuid(),
  username      text not null,
  display_name  text not null,
  password_hash text not null,
  role_id       uuid not null references roles(id),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  last_login_at timestamptz
);
create unique index if not exists users_username_key on users (lower(username));

create table if not exists sessions (
  token_hash   text primary key,                   -- sha256 لمعرّف الجلسة (المعرّف نفسه لا يُخزَّن)
  user_id      uuid not null references users(id) on delete cascade,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at   timestamptz not null
);
create index if not exists sessions_user_idx on sessions (user_id);

create table if not exists audit_log (
  id       bigserial primary key,
  at       timestamptz not null default now(),
  user_id  uuid,
  username text,
  action   text not null,
  target   text,
  detail   text
);
create index if not exists audit_log_at_idx on audit_log (at desc);

-- تذكير السداد الاختياري + رفع المعاملة في الدفاع المدني (تُعدَّل بعد الاعتماد، فهي خارج قفل الوثائق)
alter table contract_tracking add column if not exists remind_on  date;       -- لا يظهر التنبيه قبل هذا التاريخ
alter table contract_tracking add column if not exists cd_filed_at date;      -- تاريخ رفع المعاملة في الدفاع المدني
alter table contract_tracking add column if not exists cd_ref      text;      -- رقم المعاملة (اختياري)
alter table contract_tracking add column if not exists cd_note     text;
alter table contract_tracking add column if not exists cd_ack_at   date;      -- آخر مرة أُكِّد فيها التذكير (الموعد التالي بعده بـ 5 أيام)

-- لقطة كاملة لكل عقد يُحذف نهائياً (للاسترجاع اليدوي عند الحاجة)
create table if not exists deleted_archive (
  id         bigserial primary key,
  root_id    uuid not null,
  serial     text,
  snapshot   jsonb not null,
  deleted_by text,
  deleted_at timestamptz not null default now()
);

alter table roles enable row level security;
alter table users enable row level security;
alter table sessions enable row level security;
alter table audit_log enable row level security;
alter table deleted_archive enable row level security;

-- أدوار جاهزة (يعدّلها المدير لاحقاً)
insert into roles (name, permissions, is_admin)
select 'مدير', '{}', true where not exists (select 1 from roles where is_admin);
insert into roles (name, permissions)
select 'محاسب', array['dashboard.view','contracts.view','quotes.view','payments.manage','agents.view','agents.manage','reports.view','costs.view']
 where not exists (select 1 from roles where name = 'محاسب');
insert into roles (name, permissions)
select 'مبيعات', array['dashboard.view','contracts.view','contracts.edit','quotes.view','quotes.edit','quotes.track','clients.manage','catalog.manage']
 where not exists (select 1 from roles where name = 'مبيعات');
insert into roles (name, permissions)
select 'مشاهد', array['dashboard.view','contracts.view','quotes.view']
 where not exists (select 1 from roles where name = 'مشاهد');

-- الحذف النهائي لعقد معتمد: يسمح به الـ Trigger فقط داخل معاملة تضبط app.purge = on (انظر lib/contract-admin.ts)
create or replace function guard_documents() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' and coalesce(current_setting('app.purge', true), '') <> 'on' then
      raise exception 'Document % is locked and cannot be deleted', old.serial_number;
    end if;
    return old;
  end if;

  if old.status = 'draft' then
    return new;
  end if;

  if old.status = 'confirmed' and new.status = 'superseded'
     and (to_jsonb(new) - 'status' - 'superseded_at' - 'updated_at')
       = (to_jsonb(old) - 'status' - 'superseded_at' - 'updated_at') then
    return new;
  end if;

  if new.status = old.status
     and (to_jsonb(new) - 'client_id' - 'updated_at') = (to_jsonb(old) - 'client_id' - 'updated_at') then
    return new;
  end if;

  raise exception 'Document % is locked', old.serial_number;
end $$;

create or replace function guard_children() returns trigger language plpgsql as $$
declare v_status doc_status;
begin
  if coalesce(current_setting('app.purge', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  select status into v_status from documents
   where id = coalesce(new.document_id, old.document_id);
  if v_status is not null and v_status <> 'draft' then
    raise exception 'Parent document is locked';
  end if;
  return coalesce(new, old);
end $$;

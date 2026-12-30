-- =====================================================================
-- Elevator Docs — PostgreSQL / Supabase schema
-- المبادئ:
--  1) الرقم التسلسلي يُمنح عند "التأكيد" فقط (لا ثغرات في الترقيم بسبب مسودات ملغاة).
--  2) العدّاد في جدول مستقل + قفل صف ذرّي (atomic) => لا تكرار حتى مع طلبات متزامنة.
--  3) بعد التأكيد: الوثيقة مقفلة على مستوى قاعدة البيانات (Trigger) وليس في الواجهة فقط.
--  4) "التعديل بعد الاعتماد" = إنشاء مراجعة جديدة (Revision) والإبقاء على الأصل في الأرشيف.
-- =====================================================================

create type doc_type   as enum ('contract', 'quote');
create type doc_status as enum ('draft', 'confirmed', 'superseded');

-- ---------- إعدادات المنشأة (صف واحد) ----------
create table company_settings (
  id              smallint primary key default 1 check (id = 1),
  company_name    text not null,
  letterhead_url  text,            -- صورة الورق الرسمي A4 كاملة (PNG/JPG)
  signature_url   text,            -- PNG شفاف
  stamp_url       text,            -- PNG شفاف
  tax_legal_name  text,            -- الاسم النظامي الظاهر في عرض السعر (قد يختلف عن اسم العقد)
  vat_number      text,
  cr_number       text,
  address         text,            -- عنوان البائع في عرض السعر
  postal_code     text,
  hq_text         text,            -- نص "ومقرها ..." في العقد
  phone           text,
  email           text,
  signer_name     text,            -- المهندس / المفوض بالتوقيع
  signer_title    text,
  signer_phone    text,
  vat_rate        numeric(5,2) not null default 15.00,
  serial_prefixes jsonb not null default '{"contract":"ELEV","quote":"QUO"}'
);

-- ---------- العملاء ----------
create table clients (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  vat_number     text,
  address        text,
  contact_person text,
  phone          text,
  email          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index clients_name_idx on clients (name);

-- ---------- عدّاد الترقيم (لكل نوع + سنة) ----------
create table serial_counters (
  doc_type   doc_type not null,
  year       int      not null,
  last_value int      not null default 0,
  primary key (doc_type, year)
);

-- يزيد العدّاد ذرّياً ويعيد القيمة الجديدة. الصف يبقى مقفلاً حتى نهاية المعاملة،
-- لذا إن فشلت المعاملة يعود العدّاد تلقائياً (ترقيم متسلسل بلا فجوات).
create or replace function next_serial_value(p_type doc_type, p_year int)
returns int language sql as $$
  insert into serial_counters (doc_type, year, last_value)
  values (p_type, p_year, 1)
  on conflict (doc_type, year)
  do update set last_value = serial_counters.last_value + 1
  returning last_value;
$$;

-- ---------- الوثائق (عقود + عروض أسعار) ----------
create table documents (
  id               uuid primary key default gen_random_uuid(),
  doc_type         doc_type   not null,
  status           doc_status not null default 'draft',

  -- الترقيم (يُملأ عند التأكيد)
  serial_base      text,                    -- ELEV-2026-0001
  serial_number    text unique,             -- ELEV-2026-0001 أو ELEV-2026-0001-R2
  serial_year      int,
  serial_seq       int,

  -- المراجعات
  revision         int  not null default 1,
  parent_id        uuid references documents(id),
  root_id          uuid not null,           -- أول وثيقة في السلسلة: يجمع كل مراجعاتها (للأرشيف والسجل)
  revision_note    text,                    -- سبب إنشاء المراجعة (اختياري)

  client_id        uuid not null references clients(id),
  title            text not null,
  subject          text,
  project_location text,
  -- حقول خاصة بالنوع (مواصفات المصاعد، مدة العقد، سعر المصعد، الملاحظات ...). تتحقق منها Zod في الخادم.
  meta             jsonb not null default '{}'::jsonb,
  issue_date       date not null default current_date,
  valid_until      date,
  currency         char(3) not null default 'SAR',
  vat_rate         numeric(5,2) not null default 15.00,
  subtotal         numeric(14,2) not null default 0,
  vat_amount       numeric(14,2) not null default 0,
  total            numeric(14,2) not null default 0,

  created_by       uuid,                    -- auth.users.id عند ربط المصادقة
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  confirmed_at     timestamptz,
  superseded_at    timestamptz,

  constraint confirmed_has_serial check (status = 'draft' or serial_number is not null),
  constraint one_revision_number_per_chain unique (root_id, revision)
);
create index documents_client_idx on documents (client_id);
create index documents_status_idx on documents (doc_type, status, created_at desc);

-- ---------- بنود الجدول المالي (الأصناف/الأعمال) ----------
create table document_items (
  id          uuid primary key default gen_random_uuid(),
  document_id uuid not null references documents(id) on delete cascade,
  position    int  not null,
  description text not null,
  unit        text not null default 'عدد',
  quantity    numeric(12,2) not null check (quantity > 0),
  unit_price  numeric(14,2) not null check (unit_price >= 0),
  unique (document_id, position)
);

-- ---------- بنود العقد (Dynamic Clauses) ----------
-- كل بند فقرة مرقّمة. body يدعم متغيرات مثل {{elevatorsCount}} تُعرض بالأحمر.
--   kind='text'      : فقرة عادية
--   kind='specs'     : فقرة + قائمة (الوصف : القيمة)         -> data = {"rows":[{label,value}]}
--   kind='checklist' : فقرة + مجموعات فحص مرقّمة (بند 9)      -> data = {"groups":[{title,items[]}]}
create table document_clauses (
  id          uuid primary key default gen_random_uuid(),
  document_id uuid not null references documents(id) on delete cascade,
  position    int  not null,
  kind        text not null default 'text' check (kind in ('text','specs','checklist')),
  body        text not null default '',
  data        jsonb not null default '{}'::jsonb,
  unique (document_id, position)
);

-- =====================================================================
-- قفل الوثائق المؤكدة (Confirm & Lock) على مستوى قاعدة البيانات
-- =====================================================================
create or replace function guard_documents() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Document % is locked and cannot be deleted', old.serial_number;
    end if;
    return old;
  end if;

  if old.status = 'draft' then
    return new;                              -- المسودة حرة (تشمل الانتقال draft -> confirmed)
  end if;

  -- المؤكدة: يُسمح فقط بتحويلها إلى superseded دون تغيير أي حقل آخر
  if old.status = 'confirmed' and new.status = 'superseded'
     and (to_jsonb(new) - 'status' - 'superseded_at' - 'updated_at')
       = (to_jsonb(old) - 'status' - 'superseded_at' - 'updated_at') then
    return new;
  end if;

  -- دمج عميلين مكررين (إصدار 7): يُسمح بتغيير client_id وحده في الوثيقة المعتمدة أو القديمة، فلا يتغير فيها أي حقل آخر
  if new.status = old.status
     and (to_jsonb(new) - 'client_id' - 'updated_at') = (to_jsonb(old) - 'client_id' - 'updated_at') then
    return new;
  end if;

  raise exception 'Document % is locked', old.serial_number;
end $$;

create trigger trg_guard_documents
  before update or delete on documents
  for each row execute function guard_documents();

create or replace function guard_children() returns trigger language plpgsql as $$
declare v_status doc_status;
begin
  select status into v_status from documents
   where id = coalesce(new.document_id, old.document_id);
  if v_status is not null and v_status <> 'draft' then
    raise exception 'Parent document is locked';
  end if;
  return coalesce(new, old);
end $$;

create trigger trg_guard_items   before insert or update or delete on document_items
  for each row execute function guard_children();
create trigger trg_guard_clauses before insert or update or delete on document_clauses
  for each row execute function guard_children();

-- بيانات المنشأة: صف فارغ في التثبيت الجديد، يكمله المدير من «الإدارة ← بيانات المنشأة» (ترحيل 061).
-- لا تُزرع هوية أي منشأة حقيقية هنا.
insert into company_settings (company_name) values ('');

-- =====================================================================
-- Supabase: منع الوصول عبر واجهة REST العامة
-- Supabase يكشف جداول المخطط public عبر REST بمفتاح anon العام. تفعيل RLS بلا سياسات
-- يغلقها على anon/authenticated، بينما يتصل التطبيق مباشرة بدور المالك (postgres)
-- الذي يتجاوز RLS، فلا يتأثر. وعلى PostgreSQL عادي هذه الأوامر غير ضارة.
-- =====================================================================
alter table company_settings  enable row level security;
alter table clients           enable row level security;
alter table serial_counters   enable row level security;
alter table documents         enable row level security;
alter table document_items    enable row level security;
alter table document_clauses  enable row level security;

-- =====================================================================
-- المناديب والعمولات + توقيع المدير الفني   (الإصدار 2)
--  - العمولة داخلية (لا تُطبع في العقد) فلا تخضع لقفل الوثائق المعتمدة، وتُعدَّل في أي وقت.
--  - مفتاحها root_id (سلسلة العقد بمراجعاتها): تبقى كما هي عند إنشاء مراجعة جديدة،
--    ومبلغها يُحسب دائماً من قيمة النسخة المعتمدة الحالية × النسبة.
--  - التسليم سجل دفعات: يمكن تسليم جزء الآن والباقي لاحقاً، والرصيد = العمولة − المسلَّم.
-- =====================================================================
create table if not exists agents (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  phone           text,
  default_percent numeric(5,2) check (default_percent between 0 and 100),
  notes           text,
  active          boolean not null default true,
  created_at      timestamptz not null default now()
);

create table if not exists commissions (
  root_id    uuid primary key references documents(id) on delete cascade,
  agent_id   uuid not null references agents(id),
  percent    numeric(5,2) not null check (percent between 0 and 100),
  note       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists commissions_agent_idx on commissions (agent_id);
-- عمولة بمبلغ ثابت بدل النسبة (أساس واحد لكل عقد) — انظر 023
alter table commissions add column if not exists fixed_amount numeric(14,2) check (fixed_amount >= 0);
alter table commissions alter column percent drop not null;
alter table commissions drop constraint if exists commissions_one_basis;
alter table commissions add constraint commissions_one_basis check ((percent is null) <> (fixed_amount is null));

create table if not exists commission_payments (
  id         uuid primary key default gen_random_uuid(),
  root_id    uuid not null references commissions(root_id) on delete cascade,
  amount     numeric(14,2) not null check (amount > 0),
  paid_on    date not null default ((now() at time zone 'Asia/Riyadh')::date),
  note       text,
  created_at timestamptz not null default now()
);
create index if not exists commission_payments_root_idx on commission_payments (root_id);

-- توقيع المدير الفني: من إعدادات المنشأة (لا قيمة افتراضية: التثبيت الجديد بلا توقيع حتى يُرفع)
alter table company_settings add column if not exists tech_manager_name   text;
alter table company_settings add column if not exists tech_signature_url  text;

alter table agents              enable row level security;
alter table commissions         enable row level security;
alter table commission_payments enable row level security;

-- =====================================================================
-- حالة العقد وحالة السداد   (الإصدار 3)
--  - داخلية وتتغير بعد الاعتماد (يُسدَّد العقد لاحقاً، أو يُلغى)، فلا تخضع لقفل الوثائق المعتمدة.
--  - مفتاحها root_id (سلسلة العقد بمراجعاتها). غياب الصف = القيم الافتراضية (فعّال / لم يتم السداد).
-- =====================================================================
create table if not exists contract_tracking (
  root_id        uuid primary key references documents(id) on delete cascade,
  payment_note   text,                                                             -- ملاحظة الدفع (حالة السداد نفسها محسوبة من السجل المالي، ترحيل 058)
  state          text not null default 'active'
                 check (state in ('active', 'pending', 'cancelled')),            -- فعّال | انتظار | ملغي
  updated_at     timestamptz not null default now()
);
alter table contract_tracking enable row level security;

-- =====================================================================
-- عروض الأسعار: حالة العرض + ربطه بعقد + مكتبة البنود   (الإصدار 4)
--  - حالة العرض وربطه بعقد داخليان ويتغيران بعد الاعتماد (يُرسَل العرض ثم يُعمَّد)، فلا يخضعان لقفل الوثائق.
--  - المكتبة مجرد قوالب: البند يُنسخ إلى العرض ويبقى قابلاً للتعديل فيه، ولا يرتبط بعد ذلك بالمكتبة.
-- =====================================================================
create table if not exists quote_tracking (
  root_id           uuid primary key references documents(id) on delete cascade,
  status            text not null default 'prepared'
                    check (status in ('prepared', 'sent', 'approved', 'executed', 'rejected')),   -- معدّ | تم إرساله للعميل | تم التعميد | تم التنفيذ | مرفوض
  note              text,
  contract_root_id  uuid references documents(id) on delete set null,                 -- العقد المرتبط بهذا العرض
  status_changed_at timestamptz not null default now(),                               -- تاريخ آخر تغيير للحالة (إرسال/تعميد)
  updated_at        timestamptz not null default now()
);
create index if not exists quote_tracking_contract_idx on quote_tracking (contract_root_id);

create table if not exists catalog_items (
  id          uuid primary key default gen_random_uuid(),
  description text not null,
  unit        text not null default 'مقطوعية',
  unit_price  numeric(14,2) not null check (unit_price >= 0),
  category    text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists catalog_items_category_idx on catalog_items (category, description);

alter table quote_tracking enable row level security;
alter table catalog_items  enable row level security;

-- بند مثال في المكتبة (يعدّله المدير أو يحذفه من صفحة المكتبة)
insert into catalog_items (description, unit, unit_price, category)
select 'توريد كرت كنترول (Control Board) للمصعد مطابق لمواصفات ونظام تشغيل المصعد، شاملاً التوريد والفحص والاختبار والتأكد من توافقه مع لوحة التحكم والمكونات الكهربائية للمصعد، مع برمجته وتهيئته حسب الحاجة لضمان التشغيل بصورة سليمة وآمنة. ويشمل البند أجور التركيب والتوصيل والاختبار والتشغيل، على أن تكون أي أعمال إضافية أو قطع غيار أخرى غير مشمولة ضمن هذا البند بعرض سعر مستقل.',
       'مقطوعية', 1200, 'قطع غيار'
where not exists (select 1 from catalog_items);

-- =====================================================================
-- سعر الشراء (التكلفة) لبنود عروض الأسعار والمكتبة   (الإصدار 5)
--  - unit_price = سعر البيع للعميل (كما كان). unit_cost = سعر الشراء/التكلفة للوحدة (اختياري).
--  - الفراغ (null) = تكلفة غير مُدخلة: لا تُحتسب في الربح بدل أن تُعدّ صفراً فيتضخم الربح خطأً.
--  - تخضع تكلفة بنود العرض لقفل الوثيقة بعد الاعتماد (تغييرها بمراجعة)، وتكلفة المكتبة قابلة للتعديل دائماً.
--  - التكلفة داخلية: لا تظهر في أي ملف يُرسل للعميل، وتظهر فقط في «النسخة الداخلية».
-- =====================================================================
alter table document_items add column if not exists unit_cost numeric(14,2);
alter table catalog_items  add column if not exists unit_cost numeric(14,2);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'document_items_unit_cost_check') then
    alter table document_items add constraint document_items_unit_cost_check check (unit_cost is null or unit_cost >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'catalog_items_unit_cost_check') then
    alter table catalog_items add constraint catalog_items_unit_cost_check check (unit_cost is null or unit_cost >= 0);
  end if;
end $$;

-- =====================================================================
-- خيارات الحقول المشتركة   (الإصدار 6) — نوع الباب وحجمه، تُضاف من نموذج العقد
-- =====================================================================
create table if not exists field_options (
  id         uuid primary key default gen_random_uuid(),
  seq        bigserial,
  kind       text not null check (kind in ('door_type', 'door_size', 'location', 'elevator_type')),
  value      text not null check (length(btrim(value)) > 0),
  created_at timestamptz not null default now(),
  unique (kind, value)
);
alter table field_options enable row level security;

insert into field_options (kind, value) values
  ('door_type', 'أوبن سنتر'), ('door_type', 'تلسكوبيك'), ('door_type', 'بانوراما'), ('door_type', 'طعام'),
  ('door_size', '80 سم'), ('door_size', '100 سم'), ('door_size', '120 سم'), ('door_size', '150 سم'), ('door_size', '200 سم'),
  ('elevator_type', 'ركاب'), ('elevator_type', 'أوتوماتيك'), ('elevator_type', 'نصف أوتوماتيك'), ('elevator_type', 'بانوراما'),
  ('elevator_type', 'مطبخ'), ('elevator_type', 'بضائع')
on conflict (kind, value) do nothing;

-- =====================================================================
-- الإصدار 8: المستخدمون والأدوار والإشعارات (نفس ترحيل 008؛ الدالتان أدناه تحلّان محل تعريفهما أعلاه)
-- =====================================================================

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

-- أدوار جاهزة بصلاحياتها النهائية (يعدّلها المدير لاحقاً)
insert into roles (name, permissions, is_admin)
select 'مدير', '{}', true where not exists (select 1 from roles where is_admin);
insert into roles (name, permissions)
select 'محاسب', '{agents.manage,agents.view,contracts.export,contracts.view,costs.view,dashboard.view,inspections.export,inspections.view,payments.delete,payments.edit,payments.manage,payroll.approve,payroll.create,payroll.delete,payroll.edit,payroll.export,payroll.self,payroll.view,purchases.create,purchases.delete,purchases.edit,purchases.export,purchases.view,quotes.export,quotes.view,reports.view,team.view,visits.view}'::text[]
 where not exists (select 1 from roles where name = 'محاسب');
insert into roles (name, permissions)
select 'مبيعات', '{catalog.add,catalog.manage,catalog.view,clients.manage,contracts.approve,contracts.create,contracts.edit,contracts.export,contracts.view,dashboard.view,inspections.edit,inspections.export,inspections.view,payroll.self,quotes.approve,quotes.create,quotes.edit,quotes.export,quotes.track,quotes.view,team.view,visits.manage,visits.view}'::text[]
 where not exists (select 1 from roles where name = 'مبيعات');
insert into roles (name, permissions)
select 'مشاهد', '{contracts.export,contracts.view,dashboard.view,inspections.export,inspections.view,payroll.self,quotes.export,quotes.view,team.view,visits.view}'::text[]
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
-- ترحيل 009: معاينات المواقع (قبل العقد) + صورها + صلاحياتها. آمن إن أُعيد تشغيله.

create table if not exists inspection_counters (
  year int primary key,
  last int not null default 0
);

create table if not exists inspections (
  id                 uuid primary key default gen_random_uuid(),
  serial             text not null unique,                       -- INS-2026-0001
  status             text not null default 'scheduled' check (status in ('scheduled','done','accepted','rejected')),
  client_id          uuid references clients(id) on delete set null,
  client             jsonb not null default '{}',                -- لقطة بيانات العميل (قد يكون عميلاً محتملاً لم يُحفظ في العملاء)
  project_location   text,
  map_url            text,
  scheduled_at       timestamptz,
  inspector          text,
  agent_id           uuid references agents(id) on delete set null,
  commission_percent numeric(5,2) check (commission_percent between 0 and 100),
  data               jsonb not null default '{}',                -- حقول العقد + قائمة الفحص + الملاحظات
  contract_root_id   uuid references documents(id) on delete set null,
  quote_root_id      uuid references documents(id) on delete set null,
  created_by         uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists inspections_status_idx on inspections (status, scheduled_at);
create index if not exists inspections_client_idx on inspections (client_id);

-- الصور داخل قاعدة البيانات نفسها: تدخل تلقائياً في النسخ الاحتياطي ولا تحتاج مجلداً إضافياً
create table if not exists inspection_photos (
  id            uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references inspections(id) on delete cascade,
  mime          text not null,
  size          int  not null,
  data          bytea not null,
  created_at    timestamptz not null default now()
);
create index if not exists inspection_photos_ins_idx on inspection_photos (inspection_id, created_at);

alter table inspection_counters enable row level security;
alter table inspections enable row level security;
alter table inspection_photos enable row level security;

-- صلاحيات الأدوار الجاهزة (المدير يملك كل شيء دائماً)
update roles set permissions = (select array(select distinct unnest(permissions || array['inspections.view','inspections.edit'])))
 where name = 'مبيعات' and not is_admin;
update roles set permissions = (select array(select distinct unnest(permissions || array['inspections.view'])))
 where name in ('محاسب','مشاهد') and not is_admin;
-- ترحيل 010: تعليق لكل صورة معاينة + إعدادات عامة (قالب قائمة الفحص). آمن إن أُعيد تشغيله.
alter table inspection_photos add column if not exists caption text;

create table if not exists app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
alter table app_settings enable row level security;

-- =====================================================================
-- وحدات القياس   (الإصدار 11) — انظر db/migrations/011_units.sql
-- =====================================================================
do $$
declare fresh boolean := to_regclass('public.units') is null;
begin
  if fresh then
    create table units (
      id uuid primary key default gen_random_uuid(), seq bigserial,
      name text not null check (length(btrim(name)) > 0), created_at timestamptz not null default now(), unique (name)
    );
    alter table units enable row level security;
    insert into units (name) values ('عدد'), ('مقطوعية'), ('سنة'), ('عام'), ('شهر'), ('م.ط'), ('م²'), ('م³'), ('كجم'), ('طن'), ('لتر'), ('يوم'), ('ساعة'), ('زيارة')
    on conflict (name) do nothing;
    insert into units (name)
      select distinct btrim(u) from (select unit as u from catalog_items union select unit from document_items) s
      where btrim(coalesce(u, '')) <> '' and length(btrim(u)) <= 40
    on conflict (name) do nothing;
  end if;
end $$;

-- Preventive visits only. Re-running this migration never resets visit results.
alter table contract_tracking add column if not exists next_visit_date date;
-- عقد معاملة فقط (false): معاملة الدفاع المدني بلا زيارات دورية. داخلي لا يُطبع — انظر 022
alter table contract_tracking add column if not exists requires_periodic_visits boolean not null default true;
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

update monthly_visits v set site_name = regexp_replace(btrim(cl.name), '^(السيد|السيدة|شركة)\s*(/\s*(الشركة|السيد|السيدة))?\s*', '', 'i')
from documents d join clients cl on cl.id=d.client_id
where d.id=v.contract_root_id and d.doc_type='contract';

update roles set permissions = array(select distinct unnest(permissions || array['visits.view']))
where 'contracts.view'=any(permissions);
update roles set permissions = array(select distinct unnest(permissions || array['visits.manage']))
where 'contracts.edit'=any(permissions);

-- =====================================================================
-- ملاحظات العميل وحظره   (الإصدار 15) — انظر db/migrations/015_client_notes_blacklist.sql
-- =====================================================================
-- ملاحظات داخلية على العميل، وحظره (القائمة السوداء): متى ومن حظره ولماذا، ومستندات إثبات اختيارية. آمن لو أُعيد تشغيله.
alter table clients add column if not exists notes text;
alter table clients add column if not exists blacklisted_at timestamptz;
alter table clients add column if not exists blacklisted_by uuid references users(id) on delete set null;
alter table clients add column if not exists blacklist_reason text;

-- مستندات الإثبات داخل قاعدة البيانات نفسها (مثل صور المعاينات): تدخل في النسخ الاحتياطي، وتُحذف برفع الحظر
create table if not exists client_blacklist_files (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references clients(id) on delete cascade,
  name        text not null,
  mime        text not null,
  size        int  not null,
  data        bytea not null,
  created_at  timestamptz not null default now()
);
create index if not exists client_blacklist_files_client_idx on client_blacklist_files (client_id, created_at);
alter table client_blacklist_files enable row level security;

-- مساندة الدفاع المدني: مناوبة 24 ساعة يُرسل لها مندوب إلى مقر الدفاع المدني، ببدل ومستند إثبات اختياري. آمن لو أُعيد تشغيله.
-- يُنشأ الجدول فارغاً (لا تُزرع مواعيد أو أسماء؛ update.sh يعيد تشغيل كل الترحيلات بأمان)
do $$
begin
  if to_regclass('public.civil_defense_supports') is null then
    create table civil_defense_supports (
      id          uuid primary key default gen_random_uuid(),
      shift_date  date not null,
      agent       text not null,
      amount      numeric(12,2) not null default 0,
      paid        boolean not null default false,
      status      text not null default 'scheduled' check (status in ('scheduled', 'done', 'missed')),
      center      text not null default '',
      created_by  uuid references users(id) on delete set null,
      created_at  timestamptz not null default now(),
      updated_at  timestamptz not null default now()
    );
  end if;
end $$;
create index if not exists civil_defense_supports_date_idx on civil_defense_supports (shift_date);
alter table civil_defense_supports enable row level security;

-- مستند الإثبات (واحد لكل مساندة) داخل القاعدة نفسها: يدخل في النسخ الاحتياطي، ويُحذف مع المساندة
create table if not exists civil_defense_proofs (
  support_id  uuid primary key references civil_defense_supports(id) on delete cascade,
  name        text not null,
  mime        text not null,
  size        int  not null,
  data        bytea not null,
  created_at  timestamptz not null default now()
);
alter table civil_defense_proofs enable row level security;

-- المهام (بأسلوب تذكيرات Apple): موعد استحقاق، ومسؤول واحد أو أكثر، ومهام فرعية لكل منها مسؤول اختياري،
-- وربط اختياري بعميل أو بعقد. آمن لو أُعيد تشغيله.
create table if not exists tasks (
  id             uuid primary key default gen_random_uuid(),
  title          text not null,
  notes          text not null default '',
  due_date       date not null,
  due_time       time,                                    -- اختياري: بلا وقت = طوال اليوم
  high_priority  boolean not null default false,
  client_id      uuid references clients(id) on delete set null,
  -- العقد بكل مراجعاته (root_id)؛ بلا مفتاح خارجي لأن root_id يتكرر بين المراجعات، ويُفرَّغ عند حذف العقد نهائياً
  contract_root  uuid,
  done_at        timestamptz,
  done_by        uuid references users(id) on delete set null,
  created_by     uuid references users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists tasks_open_idx on tasks (due_date, due_time) where done_at is null;
create index if not exists tasks_done_idx on tasks (done_at desc) where done_at is not null;
alter table tasks enable row level security;

create table if not exists task_assignees (
  task_id  uuid not null references tasks(id) on delete cascade,
  user_id  uuid not null references users(id) on delete cascade,
  primary key (task_id, user_id)
);
create index if not exists task_assignees_user_idx on task_assignees (user_id);
alter table task_assignees enable row level security;

create table if not exists task_subtasks (
  id           uuid primary key default gen_random_uuid(),
  task_id      uuid not null references tasks(id) on delete cascade,
  title        text not null,
  position     int  not null default 0,
  assignee_id  uuid references users(id) on delete set null,
  done_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists task_subtasks_task_idx on task_subtasks (task_id, position);
create index if not exists task_subtasks_assignee_idx on task_subtasks (assignee_id) where assignee_id is not null;
alter table task_subtasks enable row level security;

-- إشعارات شخصية مخزّنة لحدث وقع (مثل «أُنجزت مهمة أسندتَها»)، بخلاف تنبيهات العقود والعروض المحسوبة لحظياً.
-- تُعرض في صفحة الإشعارات وتُحسب في عدّاد الجرس حتى تُقرأ. آمن لو أُعيد تشغيله.
create table if not exists user_notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  kind        text not null,                -- مثل task.done
  ref_id      uuid,                         -- الكيان المعني (المهمة)، لسحب الإشعار إن تراجع الفاعل
  actor_id    uuid references users(id) on delete set null,
  title       text not null,
  href        text not null default '',
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists user_notifications_user_idx on user_notifications (user_id, created_at desc);
create index if not exists user_notifications_unread_idx on user_notifications (user_id) where read_at is null;
create index if not exists user_notifications_ref_idx on user_notifications (kind, ref_id) where ref_id is not null;
alter table user_notifications enable row level security;

-- =====================================================================
-- بلاغات الأعطال   (الإصدار 19) — انظر db/migrations/019_tickets.sql
-- =====================================================================
-- بلاغات الأعطال: كانت قائمة تجريبية في المتصفح (تضيع بإعادة التحميل)، وصارت محفوظة هنا. آمن لو أُعيد تشغيله.
-- history: وقت الوصول لكل مرحلة {"open": "...", "visited": "..."}؛ غياب مرحلة سابقة للحالية = تم تخطيها
create table if not exists tickets (
  id              uuid primary key default gen_random_uuid(),
  number          integer generated by default as identity (start with 1001) unique,
  client_id       uuid references clients(id) on delete set null,
  client          text not null,                 -- اسم العميل وقت البلاغ (قد لا يكون مسجلاً في العملاء)
  location        text not null default '',
  description     text not null,
  priority        text not null default 'normal' check (priority in ('normal', 'high', 'critical')),
  receiver        text not null default '',
  reporter_phone  text not null default '',
  status          text not null default 'open' check (status in ('open', 'visited', 'processed', 'awaiting_quote', 'resolved')),
  history         jsonb not null default '{}'::jsonb check (jsonb_typeof(history) = 'object'),
  completed_at    timestamptz,
  reopen_count    integer not null default 0 check (reopen_count >= 0),
  created_by      uuid references users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists tickets_status_idx on tickets (status, created_at desc);
create index if not exists tickets_client_idx on tickets (client_id);
alter table tickets enable row level security;

-- =====================================================================
-- فريق العمل   (الإصدار 20) — انظر db/migrations/020_team.sql
-- =====================================================================
-- فريق العمل. آمن لو أُعيد تشغيله.
-- 1) جوال الموظف وتخصصه (مهندس / فني / إدارة) على حسابه، لدليل «فريق العمل».
--    صلاحية team.view تُمنح لكل الأدوار مرة واحدة عند إضافة العمودين (update.sh يعيد تشغيل الترحيلات، فلا يعود ما أزاله المدير)
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'users' and column_name = 'phone') then
    alter table users add column phone text not null default '';
    alter table users add column specialty text check (specialty is null or specialty in ('engineer', 'technician', 'admin'));
    update roles set permissions = array(select distinct unnest(permissions || array['team.view']));
  end if;
end $$;

-- المهنة (المسمى الوظيفي)؛ التخصص يُشتق منها عند الحفظ — انظر 024
alter table users add column if not exists job_title text not null default '' check (length(job_title) <= 60);

-- 2) فرق العمل: لكل فريق اسم ومشرف (اختياري) وأعضاء، ولكل عضو دوره داخل الفريق («فني ميكانيكا»…)
create table if not exists work_teams (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(btrim(name)) between 1 and 80),
  supervisor_id  uuid references users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
alter table work_teams enable row level security;

create table if not exists work_team_members (
  team_id    uuid not null references work_teams(id) on delete cascade,
  user_id    uuid not null references users(id) on delete cascade,
  team_role  text not null default '' check (length(team_role) <= 60),
  position   integer not null default 0,
  primary key (team_id, user_id)
);
create index if not exists work_team_members_user_idx on work_team_members (user_id);
alter table work_team_members enable row level security;

-- =====================================================================
-- جهات العمل الخارجية   (الإصدار 21) — انظر db/migrations/021_external_contacts.sql
-- =====================================================================
-- جهات العمل الخارجية: فنيون متعاونون (يُستدعون عند الحاجة) وموردون. ليسوا مستخدمين للتطبيق، بل جهات اتصال
-- يديرها من يدير المستخدمين. كل القيم يُدخلها المدير (التقييم والمستحقات وتكلفة الزيارة والتعاملات السابقة). آمن لو أُعيد تشغيله.
create table if not exists external_contacts (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null default 'freelancer' check (kind in ('freelancer', 'supplier')),
  name          text not null check (length(btrim(name)) between 1 and 100),
  trade         text not null default '' check (length(trade) <= 80),       -- المهنة (المتعاون) أو مجال التوريد (المورد)
  company       text not null default '' check (length(company) <= 100),    -- اسم الشركة (للمورد)
  phone         text not null default '' check (length(phone) <= 30),
  location      text not null default '' check (length(location) <= 100),   -- موقع المورد
  visit_cost    numeric(10, 2) check (visit_cost is null or visit_cost >= 0),  -- تكلفة الزيارة (للمتعاون)
  dues          numeric(12, 2) not null default 0 check (dues >= 0),        -- مستحقات معلّقة له
  availability  text not null default 'available' check (availability in ('available', 'busy', 'unavailable')),
  rating        numeric(2, 1) check (rating is null or rating between 1 and 5),
  history       text[] not null default '{}',                               -- مواقع / تعاملات سابقة (يسجلها المدير)
  note          text not null default '' check (length(note) <= 500),
  created_by    uuid references users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists external_contacts_kind_idx on external_contacts (kind, name);
alter table external_contacts enable row level security;

-- =====================================================================
-- ربط الموردين ببنود المكتبة   (الإصدار 25) — انظر db/migrations/025_supplier_catalog_items.sql
-- =====================================================================
create table if not exists supplier_catalog_items (
  contact_id      uuid not null references external_contacts(id) on delete cascade,
  catalog_item_id uuid not null references catalog_items(id) on delete cascade,
  primary key (contact_id, catalog_item_id)
);
create index if not exists supplier_catalog_items_item_idx on supplier_catalog_items (catalog_item_id);
alter table supplier_catalog_items enable row level security;

-- سعر المورد وملاحظته لكل بند (الإصدار 26) — انظر db/migrations/026_supplier_item_prices.sql
alter table supplier_catalog_items add column if not exists price numeric(14,2) check (price >= 0);
alter table supplier_catalog_items add column if not exists notes text not null default '' check (length(notes) <= 300);
alter table supplier_catalog_items add column if not exists updated_at timestamptz not null default now();

-- =====================================================================
-- التعاملات الخارجية على العقود   (الإصدار 27) — انظر db/migrations/027_external_transactions.sql
-- =====================================================================
create table if not exists external_transactions (
  id               uuid primary key default gen_random_uuid(),
  contract_root_id uuid not null references documents(id) on delete cascade,
  contact_id       uuid not null references external_contacts(id) on delete restrict,
  description      text not null check (length(btrim(description)) between 1 and 200),
  amount           numeric(14,2) not null check (amount >= 0),
  occurred_on      date not null default ((now() at time zone 'Asia/Riyadh')::date),
  created_by       uuid references users(id) on delete set null,
  created_at       timestamptz not null default now()
);
create index if not exists external_transactions_contract_idx on external_transactions (contract_root_id, occurred_on desc);
create index if not exists external_transactions_contact_idx on external_transactions (contact_id, occurred_on desc);
alter table external_transactions enable row level security;

-- تكليف البلاغ بفريق و/أو متعاون، وسبب الاستعانة بالمتعاون (الإصدار 28) — انظر db/migrations/028_ticket_assignment.sql
alter table tickets add column if not exists assigned_team_id uuid references work_teams(id) on delete set null;
alter table tickets add column if not exists assigned_contact_id uuid references external_contacts(id) on delete set null;
alter table tickets add column if not exists freelancer_reason text not null default '' check (length(freelancer_reason) <= 500);
alter table tickets add column if not exists assigned_at timestamptz;
alter table tickets add column if not exists assigned_by uuid references users(id) on delete set null;
alter table tickets drop constraint if exists tickets_freelancer_reason;
alter table tickets add constraint tickets_freelancer_reason check (assigned_contact_id is null or length(btrim(freelancer_reason)) > 0);

-- =====================================================================
-- الحسابات المالية: تسويات العمولة والفواتير والمقبوضات   (الإصدار 29) — انظر db/migrations/029_financial_fixes.sql
-- =====================================================================

-- تسويات العمولة: زيادة (موجب) أو خصم (سالب) بسبب مكتوب، فوق العمولة المحسوبة
create table if not exists commission_adjustments (
  id                 uuid primary key default gen_random_uuid(),
  commission_root_id uuid not null references commissions(root_id) on delete restrict,
  amount             numeric(14,2) not null check (amount <> 0),
  reason             text not null check (length(btrim(reason)) between 1 and 500),
  created_by         uuid references users(id) on delete set null,
  created_at         timestamptz not null default now()
);
create index if not exists commission_adjustments_root_idx on commission_adjustments (commission_root_id);

-- فواتير العملاء: لعقد (اختياري) أو بلا عقد، برقم متسلسل
create table if not exists invoices (
  id               uuid primary key default gen_random_uuid(),
  number           integer generated by default as identity (start with 1001) unique,
  client_id        uuid not null references clients(id) on delete restrict,
  contract_root_id uuid references documents(id) on delete restrict,
  amount           numeric(14,2) not null check (amount >= 0),
  description      text not null default '' check (length(description) <= 1000),
  issued_at        timestamptz not null default now(),
  due_date         date,
  created_by       uuid references users(id) on delete set null
);
create index if not exists invoices_client_idx on invoices (client_id, issued_at desc);
create index if not exists invoices_contract_idx on invoices (contract_root_id);

-- مقبوضات العملاء: مرتبطة بفاتورة أو دفعة مقدمة على العميل
create table if not exists payments (
  id               uuid primary key default gen_random_uuid(),
  invoice_id       uuid references invoices(id) on delete restrict,
  client_id        uuid not null references clients(id) on delete restrict,
  amount           numeric(14,2) not null check (amount > 0),
  payment_method   text not null default '' check (length(payment_method) <= 50),
  reference_number text not null default '' check (length(reference_number) <= 100),
  paid_at          timestamptz not null default now(),
  received_by      uuid references users(id) on delete set null
);
create index if not exists payments_client_idx on payments (client_id, paid_at desc);
create index if not exists payments_invoice_idx on payments (invoice_id);

alter table commission_adjustments enable row level security;
alter table invoices enable row level security;
alter table payments enable row level security;

-- =====================================================================
-- هرمية الأصول: المباني والمصاعد وربطها بالعقود والبلاغات والتكاليف   (الإصدار 30) — انظر db/migrations/030_asset_hierarchy.sql
-- =====================================================================

create table if not exists buildings (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references clients(id) on delete restrict,
  name       text not null check (length(btrim(name)) between 1 and 200),
  address    text not null default '' check (length(address) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists buildings_client_idx on buildings (client_id, name);

create table if not exists elevators (
  id             uuid primary key default gen_random_uuid(),
  building_id    uuid not null references buildings(id) on delete restrict,
  name_or_number text not null check (length(btrim(name_or_number)) between 1 and 100),
  type           text not null default '' check (length(type) <= 100),
  floors         integer check (floors is null or floors between 1 and 300),
  created_at     timestamptz not null default now()
);
create index if not exists elevators_building_idx on elevators (building_id, name_or_number);

-- المصاعد المشمولة بكل عقد (سلسلة العقد بمراجعاتها)
create table if not exists contract_elevators_link (
  contract_root_id uuid not null references documents(id) on delete cascade,
  elevator_id      uuid not null references elevators(id) on delete restrict,
  primary key (contract_root_id, elevator_id)
);
create index if not exists contract_elevators_link_elevator_idx on contract_elevators_link (elevator_id);

-- البلاغ: مصعده، وعقده (يُشتق من المصعد عند التسجيل)، وعرض السعر الصادر منه
alter table tickets add column if not exists elevator_id uuid references elevators(id) on delete restrict;
alter table tickets add column if not exists contract_root_id uuid references documents(id) on delete set null;
alter table tickets add column if not exists quote_root_id uuid references documents(id) on delete set null;
create index if not exists tickets_elevator_idx on tickets (elevator_id);
create index if not exists tickets_contract_idx on tickets (contract_root_id);

-- التكلفة الخارجية: البلاغ الذي صُرفت عليه (اختياري)
alter table external_transactions add column if not exists ticket_id uuid references tickets(id) on delete set null;

alter table buildings enable row level security;
alter table elevators enable row level security;
alter table contract_elevators_link enable row level security;

-- =====================================================================
-- حوكمة الوثائق: تجديد العقود وربط بنود العروض بالمكتبة   (الإصدار 31) — انظر db/migrations/031_document_governance.sql
-- =====================================================================

alter table documents add column if not exists renewal_of_contract_id uuid references documents(id);
create index if not exists documents_renewal_idx on documents (renewal_of_contract_id) where renewal_of_contract_id is not null;

alter table document_items add column if not exists catalog_item_id uuid references catalog_items(id) on delete set null;
create index if not exists document_items_catalog_idx on document_items (catalog_item_id) where catalog_item_id is not null;

create or replace function guard_children() returns trigger language plpgsql as $$
declare v_status doc_status;
begin
  if coalesce(current_setting('app.purge', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  select status into v_status from documents
   where id = coalesce(new.document_id, old.document_id);
  if v_status is not null and v_status <> 'draft' then
    -- الاستثناء الوحيد: تفريغ ربط بند المكتبة عند حذف البند من المكتبة (لا يغيّر محتوى الوثيقة)
    if tg_op = 'UPDATE' and tg_table_name = 'document_items' and new.catalog_item_id is null and old.catalog_item_id is not null
       and (to_jsonb(new) - 'catalog_item_id') = (to_jsonb(old) - 'catalog_item_id') then
      return new;
    end if;
    raise exception 'Parent document is locked';
  end if;
  return coalesce(new, old);
end $$;

-- 032: رقم العقد القديم (اختياري)
alter table documents add column if not exists legacy_contract_number varchar(40);

-- 033: الاسم الداخلي للعقد (اختياري، لا يُطبع)
alter table documents add column if not exists internal_name varchar(255);

-- 034: الاسم الداخلي قابل للتعديل بعد الاعتماد (لا يُطبع)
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
     and (to_jsonb(new) - 'client_id' - 'internal_name' - 'updated_at') = (to_jsonb(old) - 'client_id' - 'internal_name' - 'updated_at') then
    return new;
  end if;

  raise exception 'Document % is locked', old.serial_number;
end $$;

-- سجل خطوات البيانات لمرة واحدة (العلامة باسم الترحيل): للترحيلات القادمة التي تحتاج تعديل بيانات مرة واحدة
create table if not exists data_migrations (name text primary key, applied_at timestamptz not null default now());

-- 037: ملاحظات المصعد
alter table elevators add column if not exists notes text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'elevators_notes_len') then
    alter table elevators add constraint elevators_notes_len check (length(notes) <= 4000);
  end if;
end $$;

-- 038: الرقم التسلسلي للمصعد (E-1500…)
create sequence if not exists elevator_serial_seq start 1500;
alter table elevators add column if not exists serial_number varchar(20);

do $$
declare r record;
begin
  -- ترتيب الإنشاء، ثم المبنى، ثم رقم المصعد في اسمه («مصعد 2» قبل «مصعد 10»): مصاعد المعاملة الواحدة تتشارك وقت الإنشاء
  for r in select id from elevators where serial_number is null
            order by created_at, building_id, length(name_or_number), name_or_number, id loop
    update elevators set serial_number = 'E-' || nextval('elevator_serial_seq') where id = r.id;
  end loop;
end $$;

alter table elevators alter column serial_number set default ('E-' || nextval('elevator_serial_seq'));
alter table elevators alter column serial_number set not null;
alter sequence elevator_serial_seq owned by elevators.serial_number;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'elevators_serial_number_key') then
    alter table elevators add constraint elevators_serial_number_key unique (serial_number);
  end if;
end $$;

-- 039: أرشيف خطابات إخلاء المسؤولية
create table if not exists contract_disclaimers (
  id               uuid primary key default gen_random_uuid(),
  contract_root_id uuid not null references documents(id) on delete cascade,
  elevator_ids     uuid[] not null,
  elevator_serials text[] not null check (cardinality(elevator_serials) between 1 and 100),
  building_names   text[] not null default '{}',
  client_name      text not null,
  contract_number  text not null default '',
  defects          text not null check (length(btrim(defects)) between 3 and 2000),
  issue_date       date not null default ((now() at time zone 'Asia/Riyadh')::date),
  created_by       uuid references users(id) on delete set null,
  created_at       timestamptz not null default now()
);
create index if not exists contract_disclaimers_contract_idx on contract_disclaimers (contract_root_id, created_at desc);
alter table contract_disclaimers enable row level security;

-- 040: المطالبة المالية على عرض سعر
alter table invoices add column if not exists quote_root_id uuid references documents(id) on delete restrict;
create index if not exists invoices_quote_idx on invoices (quote_root_id) where quote_root_id is not null;

-- 041: يوم زيارة ثابت لكل عقد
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

-- ترحيل 042: مكتبة التركيبات (تكلفة تركيب مصعد كامل). آمن لو أُعيد تشغيله.
--  - التركيبة (مصعد 7 وقفات اتوماتيك) ← مراحلها بترتيبها (التأسيس والسكك…) ← بنود كل مرحلة كما في فواتير الموردين.
--  - إجمالي البند عمود محسوب (الكمية × سعر الوحدة) فلا يختلف عن مكوّناته أبداً؛ إجماليات المرحلة والتركيبة تُجمع منه.
--  - المبالغ numeric لا float: الكميات حتى 3 منازل (كيلو، متر) والأسعار منزلتان.
--  - حذف التركيبة يحذف مراحلها وبنودها.

create table if not exists installations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 120),
  type        text not null check (length(btrim(type)) between 1 and 40),
  stops       integer not null check (stops between 2 and 100),
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists installation_stages (
  id              uuid primary key default gen_random_uuid(),
  installation_id uuid not null references installations(id) on delete cascade,
  name            text not null check (length(btrim(name)) between 1 and 120),
  sort_order      integer not null,
  unique (installation_id, sort_order)
);

create table if not exists installation_items (
  id          uuid primary key default gen_random_uuid(),
  stage_id    uuid not null references installation_stages(id) on delete cascade,
  sort_order  integer not null,
  item_code   text check (item_code is null or length(btrim(item_code)) between 1 and 40),
  name        text not null check (length(btrim(name)) between 1 and 300),
  unit        text not null check (length(btrim(unit)) between 1 and 40),
  quantity    numeric(14,3) not null check (quantity > 0),
  unit_cost   numeric(14,2) not null check (unit_cost >= 0),
  total_cost  numeric(16,2) generated always as (round(quantity * unit_cost, 2)) stored,
  unique (stage_id, sort_order)
);
create index if not exists installation_items_code_idx on installation_items (item_code) where item_code is not null;

alter table installations       enable row level security;
alter table installation_stages enable row level security;
alter table installation_items  enable row level security;

-- ترحيل 043: سعر البيع لبنود التركيبات (لحساب الربح = إجمالي البيع − إجمالي التكلفة). آمن لو أُعيد تشغيله.
--  - unit_price بالدقة نفسها لـ unit_cost (numeric(14,2))، والبنود الموجودة تبدأ بصفر حتى يُدخل سعرها.
--  - total_price عمود محسوب كـ total_cost تماماً (الكمية × سعر البيع مقرّباً لمنزلتين)، فالمجاميع والربح تُجمع منه بلا كسور عشرية عائمة.

alter table installation_items add column if not exists unit_price numeric(14,2) not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'installation_items_unit_price_check') then
    alter table installation_items add constraint installation_items_unit_price_check check (unit_price >= 0);
  end if;
end $$;
alter table installation_items add column if not exists total_price numeric(16,2) generated always as (round(quantity * unit_price, 2)) stored;

-- ترحيل 044: مراحل أصناف عرض السعر (من «إدراج تركيبة جاهزة»). آمن لو أُعيد تشغيله.
--  - المرحلة اسمٌ على الصنف نفسه (لا صف مستقل): الأصناف المتتالية بالاسم نفسه تُرسم تحت عنوان واحد في المحرر والـ PDF.
--    فالإجماليات والضريبة والمطالبات والمراجعات تبقى على الأصناف المسعّرة وحدها، ولا يبقى عنوان بلا أصناف.
--  - null = صنف بلا مرحلة (كل العروض القائمة كما هي). عمود بلا قيمة افتراضية فلا تُعاد كتابة الصفوف ولا تُمس الوثائق المعتمدة.

alter table document_items add column if not exists section text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'document_items_section_len') then
    alter table document_items add constraint document_items_section_len check (section is null or length(btrim(section)) between 1 and 120);
  end if;
end $$;

-- ترحيل 045: مورد التركيبة (فاتورة التركيبة من مورد واحد). آمن لو أُعيد تشغيله.
--  - installations.supplier_name، وnull = غير محدد. المورد بيانات شراء: يظهر لمن يرى التكلفة فقط كأسعار الموردين في مكتبة البنود.
--  - قاعدة طُبّقت عليها نسخة سابقة من هذا الترحيل (المورد على كل بند): يُرفع المورد إلى التركيبة إن اتفقت عليه بنودها، ثم يُحذف عمود البند.

alter table installations add column if not exists supplier_name varchar(255);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'installations_supplier_len') then
    alter table installations add constraint installations_supplier_len check (supplier_name is null or length(btrim(supplier_name)) > 0);
  end if;
  if exists (select 1 from information_schema.columns where table_name = 'installation_items' and column_name = 'supplier_name') then
    update installations i set supplier_name = x.s
      from (select s.installation_id, min(it.supplier_name) s
              from installation_stages s join installation_items it on it.stage_id = s.id
             group by s.installation_id
            having count(distinct it.supplier_name) = 1 and count(*) = count(it.supplier_name)) x
     where x.installation_id = i.id and i.supplier_name is null;
    alter table installation_items drop column supplier_name;
  end if;
end $$;

-- ترحيل 046: متابعة تنفيذ العروض المعمَّدة (التنفيذ). آمن لو أُعيد تشغيله.
--  - executions: سجل التنفيذ لكل عرض معمَّد (صف أصله)، ومعه المراجعة المعتمدة التي أُخذت منها البنود (source_doc_id).
--  - execution_tasks: بند تنفيذ لكل صنف في العرض (بمرحلته من «إدراج تركيبة جاهزة»): الحالة والنسبة والملاحظات.
--    أصناف العرض المعتمد مقفلة (trg_guard_items)، فالتنفيذ جدول مستقل. إن عُدِّل العرض بمراجعة جديدة تُطابَق البنود
--    بالمرحلة والاسم والوحدة فتبقى حالتها، وما لم يعد في العرض يُعلَّم orphaned ولا يُحذف (لا تضيع ملاحظاته).
--  - execution_visits: زيارات التركيب (تظهر في تقويم الزيارات بلون مميز). مستقلة عن monthly_visits التي يولّدها
--    المولّد شهرياً لكل عقد (زيارة واحدة في الشهر وقيود الجمعة)، فزيارة التركيب نوع آخر لا يُخلط بها.

create table if not exists executions (
  quote_root_id uuid primary key references documents(id) on delete cascade,
  source_doc_id uuid references documents(id) on delete set null,
  started_by    uuid references users(id) on delete set null,
  started_at    timestamptz not null default now()
);

create table if not exists execution_tasks (
  id            uuid primary key default gen_random_uuid(),
  quote_root_id uuid not null references executions(quote_root_id) on delete cascade,
  position      integer not null,
  section       text,
  description   text not null,
  unit          text not null,
  quantity      numeric(12,2) not null,
  status        text not null default 'pending'
                check (status in ('pending','ordered','supplied','installed','tested','operational','failed')),
  completion    smallint not null default 0 check (completion between 0 and 100),
  notes         text not null default '' check (length(notes) <= 2000),
  orphaned      boolean not null default false,
  updated_by    uuid references users(id) on delete set null,
  updated_at    timestamptz not null default now(),
  created_at    timestamptz not null default now()
);
create index if not exists execution_tasks_quote_idx on execution_tasks (quote_root_id, orphaned, position);

create table if not exists execution_visits (
  id            uuid primary key default gen_random_uuid(),
  quote_root_id uuid not null references executions(quote_root_id) on delete cascade,
  visit_date    date not null,
  note          text not null default '' check (length(note) <= 500),
  status        text not null default 'scheduled' check (status in ('scheduled','done')),
  created_by    uuid references users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists execution_visits_date_idx on execution_visits (visit_date);

alter table executions       enable row level security;
alter table execution_tasks  enable row level security;
alter table execution_visits enable row level security;

-- ترحيل 047: رابط موقع العقد (خرائط جوجل). آمن لو أُعيد تشغيله.
--  - صف واحد لكل عقد (صف أصله)، فيبقى الموقع لكل زيارات العقد الشهرية. يُحدَّث من نافذة الزيارة بموقع الجهاز.
--  - العقد بلا صف هنا يعرض رابط المعاينة التي تحوّلت إليه إن وُجد.
create table if not exists contract_locations (
  contract_root_id uuid primary key references documents(id) on delete cascade,
  map_url          text not null check (map_url ~* '^https?://' and length(map_url) <= 1000),
  updated_by       uuid references users(id) on delete set null,
  updated_at       timestamptz not null default now()
);
alter table contract_locations enable row level security;

-- ترحيل 049: الفواتير الضريبية (المشتريات والمصروفات) والموردون. انظر db/migrations/049_purchase_invoices.sql
create table if not exists suppliers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 200),
  vat_number  text not null unique check (vat_number ~ '^3[0-9]{13}3$'),
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists purchase_invoices (
  id             uuid primary key default gen_random_uuid(),
  supplier_id    uuid not null references suppliers(id) on delete restrict,
  invoice_number text not null check (length(btrim(invoice_number)) between 1 and 60),
  invoice_date   date not null,
  subtotal       numeric(14,2) not null check (subtotal >= 0),
  vat_rate       numeric(5,2)  not null default 15 check (vat_rate >= 0 and vat_rate <= 100),
  vat_amount     numeric(14,2) not null check (vat_amount >= 0),
  total          numeric(14,2) not null check (total = subtotal + vat_amount),
  notes          text not null default '' check (length(notes) <= 500),
  created_by     uuid references users(id) on delete set null,
  updated_by     uuid references users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (supplier_id, invoice_number)
);
create index if not exists purchase_invoices_date_idx on purchase_invoices (invoice_date desc, created_at desc);
create index if not exists suppliers_name_idx on suppliers (name);

alter table suppliers         enable row level security;
alter table purchase_invoices enable row level security;

-- ترحيل 050: الرواتب. انظر db/migrations/050_payroll.sql
create table if not exists payroll_employees (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid unique references users(id) on delete set null,
  name                text not null check (length(btrim(name)) between 1 and 120),
  job_title           text not null default '' check (length(job_title) <= 80),
  phone               text not null default '' check (length(phone) <= 30),
  base_salary         numeric(12,2) not null default 0 check (base_salary >= 0),
  housing_allowance   numeric(12,2) not null default 0 check (housing_allowance >= 0),
  transport_allowance numeric(12,2) not null default 0 check (transport_allowance >= 0),
  other_allowance     numeric(12,2) not null default 0 check (other_allowance >= 0),
  start_date          date,
  active              boolean not null default true,
  notes               text not null default '' check (length(notes) <= 500),
  created_by          uuid references users(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table if not exists payroll_entries (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references payroll_employees(id) on delete cascade,
  kind          text not null check (kind in ('salary', 'overtime', 'cd_shift', 'bonus', 'deduction', 'payment')),
  entry_date    date not null,
  period        date check (period is null or extract(day from period) = 1),     -- شهر الراتب (للراتب الشهري)
  amount        numeric(12,2) not null check (amount > 0),
  hours         numeric(8,4) check (hours is null or hours > 0),                 -- الإضافي
  rate_percent  numeric(6,2) check (rate_percent is null or rate_percent > 0),    -- نسبة الإضافي (150)
  hourly_rate   numeric(12,4),                                                   -- أجر الساعة وقت الحساب
  manual        boolean not null default false,                                  -- مبلغ يدوي بدل الحساب
  support_id    uuid unique references civil_defense_supports(id) on delete set null,
  method        text not null default '' check (length(method) <= 40),           -- طريقة الصرف
  note          text not null default '' check (length(note) <= 300),
  created_by    uuid references users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists payroll_entries_emp_idx on payroll_entries (employee_id, entry_date, created_at);
-- راتب واحد لكل موظف في الشهر
create unique index if not exists payroll_entries_salary_once on payroll_entries (employee_id, period) where kind = 'salary';

insert into app_settings (key, value) values ('payroll', '{"cdShiftAllowance": 250, "overtimeRate": 150}'::jsonb)
on conflict (key) do nothing;

alter table payroll_employees enable row level security;
alter table payroll_entries   enable row level security;

-- ترحيل 052: اسم المبنى مستقلاً عن موقعه. انظر db/migrations/052_building_label.sql
alter table buildings add column if not exists label text not null default '' check (length(label) <= 200);

-- عدد دفعات العقد والمسدَّد منها (الترحيل 053)
alter table contract_tracking add column if not exists installments_total int;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'contract_tracking_installments_chk') then
    alter table contract_tracking add constraint contract_tracking_installments_chk
      check (installments_total is null or installments_total between 2 and 120);
  end if;
end $$;

-- راتبي وإضافي المشرف وإقفال الشهر (الترحيل 055)
alter table payroll_entries add column if not exists status text not null default 'approved';
alter table payroll_entries add column if not exists approved_by uuid references users(id) on delete set null;
alter table payroll_entries add column if not exists approved_at timestamptz;
alter table payroll_entries add column if not exists updated_by uuid references users(id) on delete set null;
alter table payroll_entries add column if not exists updated_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'payroll_entries_status_chk') then
    alter table payroll_entries add constraint payroll_entries_status_chk check (status in ('approved', 'pending'));
  end if;
end $$;
create index if not exists payroll_entries_pending_idx on payroll_entries (created_at) where status = 'pending';
create table if not exists payroll_months (
  period     date primary key check (extract(day from period) = 1),
  locked_at  timestamptz not null default now(),
  locked_by  uuid references users(id) on delete set null
);
alter table payroll_months enable row level security;

-- الحسابات الجارية والعهد (الترحيل 056)
create table if not exists parties (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 200),
  phone       text not null default '' check (length(phone) <= 30),
  role        text not null default 'other' check (role in ('owner', 'broker', 'employee', 'partner', 'other')),
  note        text not null default '' check (length(note) <= 500),
  employee_id uuid unique references payroll_employees(id) on delete set null,
  active      boolean not null default true,
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
alter table parties enable row level security;
alter table clients add column if not exists party_id uuid references parties(id) on delete set null;

create table if not exists custodies (
  id          uuid primary key default gen_random_uuid(),
  number      integer generated by default as identity (start with 1) unique,
  party_id    uuid not null references parties(id) on delete restrict,
  purpose     text not null default '' check (length(purpose) <= 300),
  issued_on   date not null,
  due_on      date,
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists custodies_party_idx on custodies (party_id, issued_on desc);
alter table custodies enable row level security;

create table if not exists party_entries (
  id                  uuid primary key default gen_random_uuid(),
  party_id            uuid not null references parties(id) on delete restrict,
  custody_id          uuid references custodies(id) on delete cascade,
  kind                text not null check (kind in ('claim_transfer', 'collected', 'received', 'loan', 'paid_for_us', 'repayment',
                        'custody_out', 'custody_invoice', 'custody_return', 'salary_deduction', 'custody_offset')),
  amount              numeric(14,2) not null check (amount > 0),
  entry_date          date not null,
  category            text not null default '' check (length(category) <= 100),
  note                text not null default '' check (length(note) <= 500),
  payment_id          uuid references payments(id) on delete cascade,          -- تحويل مطالبة / تحصيل نقدي من عميل
  payroll_entry_id    uuid references payroll_entries(id) on delete cascade,   -- خصم العهدة من الراتب
  purchase_invoice_id uuid references purchase_invoices(id) on delete set null,
  for_employee_id     uuid references payroll_employees(id) on delete set null, -- «دفع عنّا» عن موظف (مثل رسوم إقامته)
  supplier            text not null default '' check (length(supplier) <= 200),
  invoice_number      text not null default '' check (length(invoice_number) <= 60),
  created_by          uuid references users(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_by          uuid references users(id) on delete set null,
  updated_at          timestamptz
);
create index if not exists party_entries_party_idx on party_entries (party_id, entry_date, created_at);
create index if not exists party_entries_custody_idx on party_entries (custody_id) where custody_id is not null;
create index if not exists party_entries_payment_idx on party_entries (payment_id) where payment_id is not null;
alter table party_entries enable row level security;
create unique index if not exists user_notifications_custody_uq on user_notifications (user_id, ref_id) where kind = 'custody.overdue';

-- حماية الدخول من التخمين (الترحيل 057)
create table if not exists auth_throttle (
  key               text primary key check (length(key) between 1 and 300),
  failures          int not null default 0 check (failures >= 0),
  window_started_at timestamptz not null default now(),
  last_failure_at   timestamptz not null default now(),
  blocked_until     timestamptz
);
create index if not exists auth_throttle_last_failure_idx on auth_throttle (last_failure_at);
alter table auth_throttle enable row level security;

-- السجل المالي مصدراً وحيداً لحالة السداد (الترحيل 058)
alter table invoices add column if not exists net_amount numeric(14,2);
alter table invoices add column if not exists vat_rate   numeric(5,2);
alter table invoices add column if not exists vat_amount numeric(14,2);

create or replace function invoice_default_vat_rate(p_quote uuid, p_contract uuid) returns numeric language sql stable as $$
  select coalesce(
    (select d.vat_rate from documents d where d.root_id = coalesce(p_quote, p_contract)
      order by (d.status = 'confirmed') desc, d.revision desc limit 1),
    (select s.vat_rate from company_settings s where s.id = 1),
    15)
$$;
create or replace function invoices_vat_split() returns trigger language plpgsql as $$
begin
  if new.vat_rate is null then new.vat_rate := invoice_default_vat_rate(new.quote_root_id, new.contract_root_id); end if;
  new.net_amount := round(new.amount * 100 / (100 + new.vat_rate), 2);
  new.vat_amount := new.amount - new.net_amount;
  return new;
end $$;
drop trigger if exists trg_invoices_vat_split on invoices;
create trigger trg_invoices_vat_split before insert or update of amount, vat_rate on invoices
  for each row execute function invoices_vat_split();

alter table contract_tracking add column if not exists opening_paid   numeric(14,2) not null default 0;
alter table contract_tracking add column if not exists opening_note   text not null default '';
alter table contract_tracking add column if not exists opening_set_by uuid references users(id) on delete set null;
alter table contract_tracking add column if not exists opening_set_at timestamptz;
alter table quote_tracking    add column if not exists opening_paid   numeric(14,2) not null default 0;
alter table quote_tracking    add column if not exists opening_note   text not null default '';
alter table quote_tracking    add column if not exists opening_set_by uuid references users(id) on delete set null;
alter table quote_tracking    add column if not exists opening_set_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'contract_tracking_opening_chk') then
    alter table contract_tracking add constraint contract_tracking_opening_chk check (opening_paid >= 0 and length(opening_note) <= 500);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'quote_tracking_opening_chk') then
    alter table quote_tracking add constraint quote_tracking_opening_chk check (opening_paid >= 0 and length(opening_note) <= 500);
  end if;
end $$;

create or replace view contract_balances as
with cur as (
  select distinct on (d.root_id) d.root_id, d.id as doc_id, d.client_id, d.serial_number, d.subtotal, d.vat_rate
    from documents d where d.doc_type = 'contract' and d.status = 'confirmed'
   order by d.root_id, d.revision desc
), claims as (
  select i.contract_root_id as root_id, sum(i.amount) as claimed
    from invoices i where i.contract_root_id is not null and i.quote_root_id is null group by 1
), receipts as (
  select i.contract_root_id as root_id, sum(p.amount) as received
    from payments p join invoices i on i.id = p.invoice_id
   where i.contract_root_id is not null and i.quote_root_id is null group by 1
), x as (
  select c.root_id, c.doc_id, c.client_id, c.serial_number, coalesce(t.state, 'active') as state,
         c.subtotal as value_net, c.vat_rate, round(c.subtotal * (1 + c.vat_rate / 100), 2) as billable,
         coalesce(cl.claimed, 0) as claimed, coalesce(r.received, 0) as received, coalesce(t.opening_paid, 0) as opening_paid,
         coalesce(t.opening_note, '') as opening_note, t.installments_total
    from cur c left join contract_tracking t on t.root_id = c.root_id
    left join claims cl on cl.root_id = c.root_id left join receipts r on r.root_id = c.root_id
)
select root_id, doc_id, client_id, serial_number, state, value_net, vat_rate, billable, claimed, received, opening_paid, opening_note,
       received + opening_paid as settled,
       greatest(billable - received - opening_paid, 0) as outstanding,
       greatest(received + opening_paid - billable, 0) as credit,
       case when received + opening_paid >= billable then 'paid' when received + opening_paid > 0 then 'partial' else 'unpaid' end as payment,
       installments_total,
       case when installments_total >= 2 then
         case when billable <= 0 then installments_total
              else least(installments_total, floor((received + opening_paid) * installments_total / billable + 0.000001))::int end
       end as installments_covered
  from x;

create or replace view quote_balances as
with cur as (
  select distinct on (d.root_id) d.root_id, d.id as doc_id, d.client_id, d.serial_number, d.subtotal, d.vat_rate, d.total
    from documents d where d.doc_type = 'quote' and d.status = 'confirmed'
   order by d.root_id, d.revision desc
), claims as (
  select i.quote_root_id as root_id, sum(i.amount) as claimed from invoices i where i.quote_root_id is not null group by 1
), receipts as (
  select i.quote_root_id as root_id, sum(p.amount) as received
    from payments p join invoices i on i.id = p.invoice_id where i.quote_root_id is not null group by 1
), x as (
  select c.root_id, c.doc_id, c.client_id, c.serial_number, coalesce(q.status, 'prepared') as quote_status,
         c.subtotal as value_net, c.vat_rate, c.total as billable,
         coalesce(cl.claimed, 0) as claimed, coalesce(r.received, 0) as received, coalesce(q.opening_paid, 0) as opening_paid,
         coalesce(q.opening_note, '') as opening_note
    from cur c left join quote_tracking q on q.root_id = c.root_id
    left join claims cl on cl.root_id = c.root_id left join receipts r on r.root_id = c.root_id
)
select root_id, doc_id, client_id, serial_number, quote_status, value_net, vat_rate, billable, claimed, received, opening_paid, opening_note,
       received + opening_paid as settled,
       greatest(billable - received - opening_paid, 0) as outstanding,
       greatest(received + opening_paid - billable, 0) as credit,
       case when received + opening_paid >= billable then 'paid' when received + opening_paid > 0 then 'partial' else 'unpaid' end as payment
  from x;

update invoices set vat_rate = null where net_amount is null;
alter table invoices alter column net_amount set not null;
alter table invoices alter column vat_rate   set not null;
alter table invoices alter column vat_amount set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'invoices_vat_split_chk') then
    alter table invoices add constraint invoices_vat_split_chk
      check (vat_rate >= 0 and vat_rate <= 100 and net_amount >= 0 and vat_amount >= 0 and net_amount + vat_amount = amount);
  end if;
end $$;

update roles set permissions = array(select distinct p from unnest(permissions || array['payments.opening']) p order by p)
 where is_admin and not ('payments.opening' = any(permissions));

-- مصاعد العقد المرتبطة مصدراً تشغيلياً واحداً (الترحيل 059)
alter table elevators add column if not exists needs_details boolean not null default false;
alter table elevators add column if not exists plate_serial  text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'elevators_plate_serial_len') then
    alter table elevators add constraint elevators_plate_serial_len check (length(plate_serial) <= 100);
  end if;
end $$;

alter table monthly_visits add column if not exists elevator_ids uuid[] not null default '{}';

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

-- الإصدار 60: مستلم البلاغ من المستخدمين (نفس ترحيل 060)
alter table tickets add column if not exists receiver_user_id uuid references users(id) on delete set null;
create index if not exists tickets_receiver_user_idx on tickets (receiver_user_id) where receiver_user_id is not null;

-- الإصدار 61: هوية المنشأة من الإعدادات (نفس ترحيل 061)
alter table company_settings add column if not exists configured_at    timestamptz;
alter table company_settings add column if not exists bank_beneficiary text;
alter table company_settings add column if not exists bank_name        text;
alter table company_settings add column if not exists bank_iban        text;
alter table company_settings add column if not exists logo_url         text;
alter table company_settings add column if not exists logo_header_url  text;

-- الإصدار 62: تخزين الملفات (نفس ترحيل 062)
create table if not exists stored_files (
  key        text primary key
             check (length(key) between 1 and 255 and key ~ '^[a-z0-9][a-z0-9._-]*(/[a-z0-9][a-z0-9._-]*)*$' and position('..' in key) = 0),
  mime       text not null check (mime ~ '^[a-z]+/[a-z0-9.+-]+$'),
  size       int  not null check (size >= 0),
  sha256     text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  data       bytea not null,
  created_at timestamptz not null default now(),
  constraint stored_files_size_matches check (size = octet_length(data))
);
alter table stored_files enable row level security;

alter table company_settings add column if not exists icon_url text;

-- الإصدار 63: روابط ملفات الهوية مرفوعة فقط (نفس ترحيل 063)
update company_settings set
  logo_url           = case when logo_url           like '/api/brand/logo?v=%'           then logo_url           end,
  logo_header_url    = case when logo_header_url    like '/api/brand/logo\_header?v=%'   then logo_header_url    end,
  letterhead_url     = case when letterhead_url     like '/api/brand/letterhead?v=%'     then letterhead_url     end,
  signature_url      = case when signature_url      like '/api/brand/signature?v=%'      then signature_url      end,
  stamp_url          = case when stamp_url          like '/api/brand/stamp?v=%'          then stamp_url          end,
  tech_signature_url = case when tech_signature_url like '/api/brand/tech\_signature?v=%' then tech_signature_url end,
  icon_url           = case when icon_url           like '/api/brand/icon?v=%'           then icon_url           end
where id = 1;

-- الإصدار 64: كل الملفات خلف lib/storage.ts (نفس ترحيل 064)
create table if not exists storage_gc (
  key          text primary key check (length(key) between 1 and 255),
  delete_after timestamptz not null,
  reason       text not null default '',
  attempts     int  not null default 0,
  last_error   text,
  created_at   timestamptz not null default now()
);
create index if not exists storage_gc_due_idx on storage_gc (delete_after);
alter table storage_gc enable row level security;

create table if not exists brand_assets (
  slot        text primary key check (slot in ('logo', 'logo_header', 'letterhead', 'signature', 'stamp', 'tech_signature', 'icon')),
  storage_key text not null unique,
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  mime        text not null,
  size        int  not null check (size >= 0),
  created_at  timestamptz not null default now()
);
alter table brand_assets enable row level security;

alter table inspection_photos      add column if not exists storage_key text;
alter table inspection_photos      add column if not exists sha256      text;
alter table client_blacklist_files add column if not exists storage_key text;
alter table client_blacklist_files add column if not exists sha256      text;
alter table civil_defense_proofs   add column if not exists storage_key text;
alter table civil_defense_proofs   add column if not exists sha256      text;

do $$
declare r record;
begin
  -- نقل المحتوى مرة واحدة: ما دام العمود data موجوداً
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'inspection_photos' and column_name = 'data') then
    update inspection_photos set storage_key = 'inspection-photos/' || id, sha256 = encode(sha256(data), 'hex'), size = octet_length(data) where storage_key is null;
    insert into stored_files (key, mime, size, sha256, data)
      select storage_key, mime, octet_length(data), sha256, data from inspection_photos on conflict (key) do nothing;
    alter table inspection_photos drop column data;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'client_blacklist_files' and column_name = 'data') then
    update client_blacklist_files set storage_key = 'blacklist/' || id, sha256 = encode(sha256(data), 'hex'), size = octet_length(data) where storage_key is null;
    insert into stored_files (key, mime, size, sha256, data)
      select storage_key, mime, octet_length(data), sha256, data from client_blacklist_files on conflict (key) do nothing;
    alter table client_blacklist_files drop column data;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'civil_defense_proofs' and column_name = 'data') then
    update civil_defense_proofs set storage_key = 'civil-defense/' || gen_random_uuid(), sha256 = encode(sha256(data), 'hex'), size = octet_length(data) where storage_key is null;
    insert into stored_files (key, mime, size, sha256, data)
      select storage_key, mime, octet_length(data), sha256, data from civil_defense_proofs on conflict (key) do nothing;
    alter table civil_defense_proofs drop column data;
  end if;
  -- مفاتيح الهوية القديمة brand/<الخانة> (تُستبدل في مكانها) => brand/<الخانة>/<uuid> في brand_assets
  for r in select key, mime, size, sha256 from stored_files
            where key ~ '^brand/(logo|logo_header|letterhead|signature|stamp|tech_signature|icon)$' loop
    declare nk text := r.key || '/' || gen_random_uuid();
    begin
      update stored_files set key = nk where key = r.key;
      insert into brand_assets (slot, storage_key, sha256, mime, size) values (substr(r.key, 7), nk, r.sha256, r.mime, r.size)
      on conflict (slot) do nothing;
    end;
  end loop;
end $$;

alter table inspection_photos      alter column storage_key set not null;
alter table inspection_photos      alter column sha256      set not null;
alter table client_blacklist_files alter column storage_key set not null;
alter table client_blacklist_files alter column sha256      set not null;
alter table civil_defense_proofs   alter column storage_key set not null;
alter table civil_defense_proofs   alter column sha256      set not null;
create unique index if not exists inspection_photos_storage_key_uq      on inspection_photos (storage_key);
create unique index if not exists client_blacklist_files_storage_key_uq on client_blacklist_files (storage_key);
create unique index if not exists civil_defense_proofs_storage_key_uq   on civil_defense_proofs (storage_key);

create or replace function storage_gc_enqueue() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' or new.storage_key is distinct from old.storage_key then
    insert into storage_gc (key, delete_after, reason) values (old.storage_key, now(), tg_table_name)
    on conflict (key) do update set delete_after = least(storage_gc.delete_after, excluded.delete_after), reason = excluded.reason;
  end if;
  return null;
end $$;
drop trigger if exists inspection_photos_storage_gc on inspection_photos;
create trigger inspection_photos_storage_gc after delete or update of storage_key on inspection_photos
  for each row execute function storage_gc_enqueue();
drop trigger if exists client_blacklist_files_storage_gc on client_blacklist_files;
create trigger client_blacklist_files_storage_gc after delete or update of storage_key on client_blacklist_files
  for each row execute function storage_gc_enqueue();
drop trigger if exists civil_defense_proofs_storage_gc on civil_defense_proofs;
create trigger civil_defense_proofs_storage_gc after delete or update of storage_key on civil_defense_proofs
  for each row execute function storage_gc_enqueue();
drop trigger if exists brand_assets_storage_gc on brand_assets;
create trigger brand_assets_storage_gc after delete or update of storage_key on brand_assets
  for each row execute function storage_gc_enqueue();

-- الإصدار 65: حذف بقايا الانتقال إلى السجل المالي (نفس ترحيل 065)
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'contract_tracking_installments_chk'
              and pg_get_constraintdef(oid) like '%installments_paid%') then
    alter table contract_tracking drop constraint contract_tracking_installments_chk;
  end if;
end $$;
alter table contract_tracking drop column if exists installments_paid;
alter table contract_tracking drop column if exists payment_status;
alter table quote_tracking    drop column if exists payment_status;
drop table if exists payment_reconciliation;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'contract_tracking_installments_chk') then
    alter table contract_tracking add constraint contract_tracking_installments_chk
      check (installments_total is null or installments_total between 2 and 120);
  end if;
end $$;

-- =====================================================================
-- تعدد المستأجرين (نفس ترحيل 001_multi_tenancy)
-- =====================================================================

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

create or replace function current_tenant_id() returns uuid language sql stable as $$
  select nullif(current_setting('app.tenant_id', true), '')::uuid
$$;
do $$
begin
  if to_regprocedure('insert_tenant_id()') is null then
    create function insert_tenant_id() returns uuid language sql stable as $f$
      select coalesce(current_tenant_id(), (select id from tenants where slug = 'default'))
    $f$;
  end if;
end $$;

create table if not exists tenant_counters (
  tenant_id uuid not null,
  name      text not null,
  value     bigint not null,
  primary key (tenant_id, name)
);
create or replace function next_tenant_counter(p_name text, p_start bigint) returns bigint language plpgsql volatile as $$
declare v bigint;
begin
  insert into tenant_counters (tenant_id, name, value) values (insert_tenant_id(), p_name, p_start)
  on conflict (tenant_id, name) do update set value = tenant_counters.value + 1
  returning value into v;
  return v;
end $$;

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

alter view contract_balances        set (security_invoker = true);
alter view quote_balances           set (security_invoker = true);
alter view contract_elevator_status set (security_invoker = true);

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

-- مداخل ما قبل معرفة المستأجر (نفس ترحيل 002_tenant_entry_points)
alter table sessions add column if not exists tenant_id uuid;
update sessions s set tenant_id = u.tenant_id from users u where u.id = s.user_id and s.tenant_id is null;
delete from sessions where tenant_id is null;
alter table sessions alter column tenant_id set not null;
do $$
begin
  if exists (select 1 from pg_constraint where conrelid = 'sessions'::regclass and conname = 'sessions_user_id_fkey' and array_length(conkey, 1) = 1) then
    alter table sessions drop constraint sessions_user_id_fkey;
    alter table sessions add constraint sessions_user_id_fkey foreign key (tenant_id, user_id) references users (tenant_id, id) on delete cascade;
  end if;
end $$;
create index if not exists sessions_tenant_idx on sessions (tenant_id);

create table if not exists tv_links (
  tenant_id  uuid primary key default insert_tenant_id(),
  code       text not null unique,
  updated_at timestamptz not null default now(),
  constraint tv_links_tenant_fk foreign key (tenant_id) references tenants (id)   -- الاسم نفسه الذي يضعه 001 لكل جدول مستأجر
);
create index if not exists tv_links_tenant_idx on tv_links (tenant_id);
alter table tv_links enable row level security;
drop policy if exists tenant_isolation on tv_links;
create policy tenant_isolation on tv_links using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
insert into tv_links (tenant_id, code)
  select tenant_id, value #>> '{}' from app_settings where key = 'tv_board_token' and coalesce(value #>> '{}', '') <> ''
on conflict (tenant_id) do nothing;
delete from app_settings where key = 'tv_board_token';

create or replace function tenant_by_slug(p_slug text) returns table (id uuid, name text, status text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.name, t.status from tenants t where t.slug = lower(btrim(p_slug))
$$;
create or replace function active_tenant_ids() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select t.id from tenants t where t.status = 'active' order by t.created_at, t.id
$$;
create or replace function sole_tenant_id() returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when count(*) = 1 then (array_agg(t.id))[1] end from tenants t where t.status = 'active'
$$;
create or replace function tenant_by_tv_code(p_code text) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select l.tenant_id from tv_links l join tenants t on t.id = l.tenant_id where l.code = p_code and t.status = 'active'
$$;
revoke all on function tenant_by_slug(text), active_tenant_ids(), sole_tenant_id(), tenant_by_tv_code(text) from public;

-- فرض العزل (نفس ترحيل 003_enforce_rls)
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'elevator_app') then
    create role elevator_app nologin nosuperuser nobypassrls nocreatedb nocreaterole noinherit;
  end if;
end $$;
alter role elevator_app nosuperuser nobypassrls nocreatedb nocreaterole;

grant usage on schema public to elevator_app;
grant select, insert, update, delete on all tables in schema public to elevator_app;
grant usage, select on all sequences in schema public to elevator_app;
grant execute on all functions in schema public to elevator_app;
alter default privileges in schema public grant select, insert, update, delete on tables to elevator_app;
alter default privileges in schema public grant usage, select on sequences to elevator_app;
alter default privileges in schema public grant execute on functions to elevator_app;
revoke insert, update, delete on tenants from elevator_app;
revoke execute on function create_tenant(text, text) from elevator_app;
revoke all on data_migrations from elevator_app;

alter table sessions      disable row level security;
alter table auth_throttle disable row level security;

create or replace function insert_tenant_id() returns uuid language plpgsql stable as $$
declare t uuid := current_tenant_id();
begin
  if t is null then
    raise exception 'no tenant is bound for this insert (app.tenant_id)' using errcode = '42501';
  end if;
  return t;
end $$;

do $$
declare t text;
begin
  for t in select c.relname from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
              and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped)
              and c.relname not in ('sessions', 'tv_links', 'verification_codes')
            order by c.relname loop
    execute format('alter table %I force row level security', t);
  end loop;
end $$;

-- الدخول برقم الجوال (نفس ترحيل 004_user_phone_login)
create or replace function normalize_sa_mobile(p text) returns text
  language sql immutable set search_path = pg_catalog as $$
  select case when d ~ '^5[0-9]{8}$' then '0' || d end
    from (select regexp_replace(regexp_replace(regexp_replace(regexp_replace(s, '[^0-9]', '', 'g'), '^00', ''), '^966', ''), '^0', '') as d
            from (select translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789') as s) a
           where s ~ '^\s*\+?[0-9\s()-]+$') b
$$;

update users set phone = coalesce(normalize_sa_mobile(phone), '')
 where phone is distinct from coalesce(normalize_sa_mobile(phone), '');
update users u set phone = ''
  from (select id, row_number() over (partition by tenant_id, phone order by created_at, id) as n from users where phone <> '') d
 where d.id = u.id and d.n > 1;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'users'::regclass and conname = 'users_phone_format') then
    alter table users add constraint users_phone_format check (phone = '' or phone ~ '^05[0-9]{8}$');
  end if;
end $$;
create unique index if not exists users_tenant_phone_key on users (tenant_id, phone) where phone <> '';

-- إيقاف المنشأة يسري فوراً (نفس ترحيل 005_tenant_suspension)
alter table tenants add column if not exists status_changed_at timestamptz;
alter table tenants add column if not exists created_via text not null default 'operator';
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'tenants'::regclass and conname = 'tenants_created_via_check') then
    alter table tenants add constraint tenants_created_via_check check (created_via in ('operator', 'signup'));
  end if;
end $$;

create or replace function session_tenant(p_token_hash text) returns table (tenant_id uuid, status text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.tenant_id, t.status from sessions s join tenants t on t.id = s.tenant_id
   where s.token_hash = p_token_hash and s.expires_at > now()
$$;
create or replace function tenant_status(p_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select t.status from tenants t where t.id = p_id
$$;
revoke all on function session_tenant(text), tenant_status(uuid) from public;
grant execute on function session_tenant(text), tenant_status(uuid) to elevator_app;

-- كلمة مرور مؤقتة (نفس ترحيل 006_must_change_password)
alter table users add column if not exists must_change_password boolean not null default false;

-- التسجيل الذاتي للمنشآت (نفس ترحيل 007_signup)
alter table tenants add column if not exists terms_accepted_at timestamptz;

create or replace function reserved_slugs() returns text[] language sql immutable as $$
  select array['admin', 'api', 'app', 'www', 'support', 'help', 'login', 'signup', 'default', 'demo', 'test', 'status',
               'billing', 'docs', 'mail', 'static', 'tv', 's', 'print', 'root', 'system']
$$;

create or replace function signup_tenant(p_slug text, p_name text, p_username text, p_display text, p_password_hash text, p_phone text, p_terms boolean)
  returns table (tenant_id uuid, user_id uuid)
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s text := lower(btrim(coalesce(p_slug, '')));
  t uuid; r uuid; u uuid;
begin
  if s !~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$' then raise exception 'slug_invalid' using errcode = '22023'; end if;
  if s = any(reserved_slugs()) then raise exception 'slug_reserved' using errcode = '22023'; end if;
  if not coalesce(p_terms, false) then raise exception 'terms_required' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_name, ''))) not between 2 and 200 then raise exception 'name_invalid' using errcode = '22023'; end if;
  if coalesce(p_username, '') !~ '^[A-Za-z0-9._@-]{3,50}$' then raise exception 'username_invalid' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_display, ''))) not between 1 and 100 then raise exception 'display_invalid' using errcode = '22023'; end if;
  if coalesce(p_phone, '') !~ '^05[0-9]{8}$' then raise exception 'phone_invalid' using errcode = '22023'; end if;
  if coalesce(p_password_hash, '') !~ '^scrypt\$[0-9a-f]+\$[0-9a-f]+$' then raise exception 'password_invalid' using errcode = '22023'; end if;
  if exists (select 1 from tenants x where x.slug = s) then raise exception 'slug_taken' using errcode = '23505'; end if;

  t := create_tenant(s, btrim(p_name));             -- تسابق على الرمز نفسه: القيد الفريد يرفض الثاني (23505)
  update tenants set created_via = 'signup', terms_accepted_at = now() where id = t;
  perform set_config('app.tenant_id', t::text, true);
  select ro.id into r from roles ro where ro.tenant_id = t and ro.is_admin order by ro.created_at, ro.id limit 1;
  insert into users (tenant_id, username, display_name, password_hash, role_id, phone)
    values (t, p_username, btrim(p_display), p_password_hash, r, p_phone) returning id into u;
  return query select t, u;
end $$;
revoke all on function signup_tenant(text, text, text, text, text, text, boolean) from public;
grant execute on function signup_tenant(text, text, text, text, text, text, boolean) to elevator_app;

-- استعادة كلمة المرور وتوثيق الجوال (نفس ترحيل 008_recovery)
alter table tenants add column if not exists verified_at timestamptz;

create table if not exists verification_codes (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null,
  user_id    uuid not null,
  purpose    text not null check (purpose in ('password_reset', 'phone_verify')),
  code_hash  text not null,
  attempts   integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz,
  constraint verification_codes_tenant_fk foreign key (tenant_id) references tenants (id) on delete cascade,
  constraint verification_codes_user_fk foreign key (tenant_id, user_id) references users (tenant_id, id) on delete cascade
);
create index if not exists verification_codes_user_idx on verification_codes (tenant_id, user_id, purpose, created_at desc);
alter table verification_codes disable row level security;
grant select, insert, update, delete on verification_codes to elevator_app;

create or replace function mark_tenant_verified() returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update tenants set verified_at = coalesce(verified_at, now()) where id = current_tenant_id()
$$;
revoke all on function mark_tenant_verified() from public;
grant execute on function mark_tenant_verified() to elevator_app;

-- جداول الصيانة الوقائية وتنفيذ الفني (نفس ترحيل 009_pm)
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

-- تجديد العقود وأعمار الذمم (نفس ترحيل 010_contract_renewals_aging)
-- نهاية العقد من بياناته: endDate، وإلا سنة من بدايته (أو من تاريخ إصداره). تاريخ غير صالح لا يُفشل الاستعلام كله
create or replace function contract_end_on(p_meta jsonb, p_issue date) returns date language plpgsql stable as $$
declare s date := p_issue;
begin
  begin
    if nullif(p_meta->>'endDate', '') is not null then return (p_meta->>'endDate')::date; end if;
  exception when invalid_datetime_format or datetime_field_overflow then null;
  end;
  begin
    s := coalesce(nullif(p_meta->>'startDate', '')::date, p_issue);
  exception when invalid_datetime_format or datetime_field_overflow then null;
  end;
  return (s + interval '1 year' - interval '1 day')::date;
end $$;

create table if not exists contract_renewal_events (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null default insert_tenant_id(),
  contract_root_id uuid not null,
  end_date         date not null,
  kind             text not null check (kind in ('draft_created', 'pm_rebound', 'note', 'declined', 'reopened')),
  renewal_root_id  uuid,
  note             text not null default '' check (length(note) <= 1000),
  created_by       uuid,
  created_at       timestamptz not null default now(),
  constraint contract_renewal_events_note check (kind not in ('note', 'declined') or btrim(note) <> ''),
  constraint contract_renewal_events_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint contract_renewal_events_contract_fk foreign key (tenant_id, contract_root_id) references documents (tenant_id, id) on delete cascade,
  constraint contract_renewal_events_renewal_fk foreign key (tenant_id, renewal_root_id) references documents (tenant_id, id) on delete set null (renewal_root_id),
  constraint contract_renewal_events_creator_fk foreign key (tenant_id, created_by) references users (tenant_id, id) on delete set null (created_by)
);
create index if not exists contract_renewal_events_tenant_idx on contract_renewal_events (tenant_id);
create index if not exists contract_renewal_events_contract_idx on contract_renewal_events (contract_root_id, created_at desc);
create index if not exists contract_renewal_events_renewal_idx on contract_renewal_events (renewal_root_id) where renewal_root_id is not null;

create table if not exists contract_reminder_logs (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null default insert_tenant_id(),
  contract_root_id uuid not null,
  end_date         date not null,
  stage            text not null check (stage in ('90', '60', '30', 'overdue')),
  notified_at      timestamptz not null default now(),
  sms_status       text not null default 'none' check (sms_status in ('none', 'pending', 'sending', 'sent', 'failed')),
  sms_attempts     integer not null default 0,
  sms_at           timestamptz,
  constraint contract_reminder_logs_once unique (tenant_id, contract_root_id, end_date, stage),
  constraint contract_reminder_logs_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint contract_reminder_logs_contract_fk foreign key (tenant_id, contract_root_id) references documents (tenant_id, id) on delete cascade
);
create index if not exists contract_reminder_logs_tenant_idx on contract_reminder_logs (tenant_id);
create index if not exists contract_reminder_logs_contract_idx on contract_reminder_logs (contract_root_id);
create index if not exists contract_reminder_logs_sms_idx on contract_reminder_logs (tenant_id) where sms_status in ('pending', 'failed');

create table if not exists receivable_followups (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null default insert_tenant_id(),
  root_id    uuid not null,
  note       text not null check (length(btrim(note)) between 1 and 1000),
  next_on    date,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint receivable_followups_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint receivable_followups_document_fk foreign key (tenant_id, root_id) references documents (tenant_id, id) on delete cascade,
  constraint receivable_followups_creator_fk foreign key (tenant_id, created_by) references users (tenant_id, id) on delete set null (created_by)
);
create index if not exists receivable_followups_tenant_idx on receivable_followups (tenant_id);
create index if not exists receivable_followups_root_idx on receivable_followups (root_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['contract_renewal_events', 'contract_reminder_logs', 'receivable_followups'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('drop policy if exists tenant_isolation on %I', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id())', t);
    execute format('grant select, insert, update, delete on %I to elevator_app', t);
  end loop;
end $$;

-- أعمار الذمم: سطر لكل مطالبة مفتوحة وسطر لما لم يُطالَب به بعد، فوق contract_balances وquote_balances نفسيهما.
-- مجموع أسطر كل وثيقة = المتبقي عليها بالضبط: ما سُدِّد خارج المطالبات (الرصيد الافتتاحي) يُخصم من أقدمها أولاً.
-- العمر من تاريخ استحقاق المطالبة (أو إصدارها إن لم يُحدد). غير المطالَب به لم يستحق بعد: ضمن «الحالي» وبلا تاريخ.
create or replace view receivable_aging with (security_invoker = true) as
with bal as (
  select 'contract'::text as kind, root_id, doc_id, client_id, serial_number, vat_rate, outstanding
    from contract_balances where state <> 'cancelled' and outstanding > 0
  union all
  select 'quote', root_id, doc_id, client_id, serial_number, vat_rate, outstanding
    from quote_balances where quote_status in ('approved', 'executed') and outstanding > 0
), claims as (
  select coalesce(i.quote_root_id, i.contract_root_id) as root_id, i.id as invoice_id, i.number as invoice_number,
         (i.issued_at at time zone 'Asia/Riyadh')::date as issued_on,
         coalesce(i.due_date, (i.issued_at at time zone 'Asia/Riyadh')::date) as due_on,
         i.amount - coalesce((select sum(p.amount) from payments p where p.invoice_id = i.id), 0) as remaining
    from invoices i
), run as (
  select b.*, c.invoice_id, c.invoice_number, c.issued_on, c.due_on, c.remaining,
         sum(c.remaining) over (partition by b.root_id order by c.due_on, c.invoice_number, c.invoice_id) as cum,
         greatest(sum(c.remaining) over (partition by b.root_id) - b.outstanding, 0) as excess
    from bal b join claims c on c.root_id = b.root_id and c.remaining > 0
), lines as (
  select kind, root_id, doc_id, client_id, serial_number, vat_rate, invoice_id, invoice_number, issued_on, due_on,
         greatest(cum - excess, 0) - greatest(cum - remaining - excess, 0) as amount
    from run
  union all
  select b.kind, b.root_id, b.doc_id, b.client_id, b.serial_number, b.vat_rate, null, null, null, null,
         greatest(b.outstanding - coalesce((select sum(c.remaining) from claims c where c.root_id = b.root_id and c.remaining > 0), 0), 0)
    from bal b
)
select l.kind, l.root_id, l.doc_id, l.client_id, l.serial_number, l.vat_rate, l.invoice_id, l.invoice_number, l.issued_on, l.due_on, l.amount,
       coalesce(greatest(t.today - l.due_on, 0), 0) as days_overdue,
       case when l.due_on is null or l.due_on >= t.today then 'current'
            when t.today - l.due_on <= 30 then '1-30'
            when t.today - l.due_on <= 60 then '31-60'
            when t.today - l.due_on <= 90 then '61-90'
            else '90+' end as bucket
  from lines l cross join (select (now() at time zone 'Asia/Riyadh')::date as today) t
 where l.amount > 0;
grant select on receivable_aging to elevator_app;
grant execute on function contract_end_on(jsonb, date) to elevator_app;

-- بوابة العملاء وملاك المباني (نفس ترحيل 011_customer_portal)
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

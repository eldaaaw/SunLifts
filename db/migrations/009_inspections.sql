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

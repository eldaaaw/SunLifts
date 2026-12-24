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

-- ترحيل 030: هرمية الأصول والتتبع — العميل ← المباني ← المصاعد، وربط العقود والبلاغات والتكاليف بها. آمن لو أُعيد تشغيله.
--  - المعرّفات uuid كبقية الجداول. العقد/العرض يُشار إليه بصف أصله documents(id) (= root_id)؛ root_id نفسه يتكرر في المراجعات.
--  - المبنى والمصعد لا يُحذفان ما دام عليهما ما يشير إليهما (restrict): يُرفض الحذف برسالة واضحة (lib/assets.ts).
--  - مصعد البلاغ اختياري في القاعدة (البلاغات السابقة بلا مصعد، والعميل غير المسجل)، والنموذج يطلبه حين توجد مصاعد مسجلة.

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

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

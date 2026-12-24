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

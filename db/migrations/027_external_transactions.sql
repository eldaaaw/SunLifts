-- ترحيل 027: التعاملات الخارجية على العقود (تكلفة ما يورّده مورد أو ينجزه متعاون لعقد). آمن لو أُعيد تشغيله.
--  - مفتاح العقد root_id (سلسلة العقد بمراجعاتها)؛ حذف العقد نهائياً يحذف تعاملاته (وتُحفظ في لقطة الأرشيف).
--  - لا تُحذف جهة خارجية لها تعاملات (restrict) كي لا يضيع سجل التكاليف.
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

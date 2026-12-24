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

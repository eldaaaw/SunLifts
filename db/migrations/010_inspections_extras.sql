-- ترحيل 010: تعليق لكل صورة معاينة + إعدادات عامة (قالب قائمة الفحص). آمن إن أُعيد تشغيله.
alter table inspection_photos add column if not exists caption text;

create table if not exists app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
alter table app_settings enable row level security;

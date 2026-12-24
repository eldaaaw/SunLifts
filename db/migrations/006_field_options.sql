-- ترحيل 006: خيارات القوائم المنسدلة في نموذج العقد (نوع الباب وحجمه). شغّله مرة واحدة على قاعدة موجودة (آمن إن أُعيد تشغيله).

-- =====================================================================
-- خيارات الحقول المشتركة   (الإصدار 6)
--  - kind: door_type = نوع الباب | door_size = حجم الباب.
--  - تُحفظ على السيرفر فيراها كل الموظفين، وتُضاف من النموذج بزر «إضافة جديد».
--  - لا تخضع لقفل الوثائق: العقد يحتفظ بالنص المختار داخل meta، فحذف خيار لا يغيّر عقداً قديماً.
-- =====================================================================
create table if not exists field_options (
  id         uuid primary key default gen_random_uuid(),
  seq        bigserial,
  kind       text not null check (kind in ('door_type', 'door_size')),
  value      text not null check (length(btrim(value)) > 0),
  created_at timestamptz not null default now(),
  unique (kind, value)
);
alter table field_options enable row level security;

insert into field_options (kind, value) values
  ('door_type', 'أوبن سنتر'), ('door_type', 'تلسكوبيك'), ('door_type', 'بانوراما'), ('door_type', 'طعام'),
  ('door_size', '80 سم'), ('door_size', '100 سم'), ('door_size', '120 سم'), ('door_size', '150 سم'), ('door_size', '200 سم')
on conflict (kind, value) do nothing;

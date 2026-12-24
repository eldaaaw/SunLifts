-- =====================================================================
-- 062: تخزين الملفات خلف lib/storage.ts (أول مشغّل: هذا الجدول داخل Postgres فيدخل في pg_dump كما هو).
--  - المفتاح مسار هرمي بأحرف صغيرة (brand/logo، ولاحقاً t/<المستأجر>/...)، بلا «..» ولا شرطة مائلة في أوله، حتى 255 حرفاً.
--  - أول مستخدم: ملفات هوية المنشأة السبعة (lib/brand-assets.ts). نقل الجداول الثلاثة القديمة ومشغّلات الملفات/S3 لاحقاً.
--  - icon_url: أيقونة التبويب (تُرفع من «ملفات المنشأة»)؛ بدونها يُعرض الرمز المحايد public/app-icon.png.
-- =====================================================================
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

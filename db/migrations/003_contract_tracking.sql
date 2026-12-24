-- ترحيل 003: حالة العقد وحالة السداد. شغّله مرة واحدة على قاعدة موجودة (آمن إن أُعيد تشغيله).

-- =====================================================================
-- حالة العقد وحالة السداد   (الإصدار 3)
--  - داخلية وتتغير بعد الاعتماد (يُسدَّد العقد لاحقاً، أو يُلغى)، فلا تخضع لقفل الوثائق المعتمدة.
--  - مفتاحها root_id (سلسلة العقد بمراجعاتها). غياب الصف = القيم الافتراضية (فعّال / لم يتم السداد).
-- =====================================================================
create table if not exists contract_tracking (
  root_id        uuid primary key references documents(id) on delete cascade,
  payment_note   text,                                                             -- ملاحظة الدفع (حالة السداد نفسها محسوبة من السجل المالي، ترحيل 058)
  state          text not null default 'active'
                 check (state in ('active', 'pending', 'cancelled')),            -- فعّال | انتظار | ملغي
  updated_at     timestamptz not null default now()
);
alter table contract_tracking enable row level security;

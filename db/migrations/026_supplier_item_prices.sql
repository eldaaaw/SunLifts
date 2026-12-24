-- ترحيل 026: سعر المورد وملاحظته لكل بند في المكتبة. آمن لو أُعيد تشغيله.
--  - يُسعَّر من نافذة البند في المكتبة («عروض أسعار الموردين»)، فيظهر في المكتبة نطاق السعر (الأقل - الأعلى).
--  - السعر اختياري: ربط المورد بالبند من ملف المورد يبقى بلا سعر حتى يُسعَّر، ولا يدخل في النطاق.
alter table supplier_catalog_items add column if not exists price numeric(14,2) check (price >= 0);
alter table supplier_catalog_items add column if not exists notes text not null default '' check (length(notes) <= 300);
alter table supplier_catalog_items add column if not exists updated_at timestamptz not null default now();

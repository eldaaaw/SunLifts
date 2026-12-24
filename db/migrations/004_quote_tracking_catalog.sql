-- ترحيل 004: حالة عرض السعر وربطه بعقد ومكتبة البنود. شغّله مرة واحدة على قاعدة موجودة (آمن إن أُعيد تشغيله).

-- =====================================================================
-- عروض الأسعار: حالة العرض + ربطه بعقد + مكتبة البنود   (الإصدار 4)
--  - حالة العرض وربطه بعقد داخليان ويتغيران بعد الاعتماد (يُرسَل العرض ثم يُعمَّد)، فلا يخضعان لقفل الوثائق.
--  - المكتبة مجرد قوالب: البند يُنسخ إلى العرض ويبقى قابلاً للتعديل فيه، ولا يرتبط بعد ذلك بالمكتبة.
-- =====================================================================
create table if not exists quote_tracking (
  root_id           uuid primary key references documents(id) on delete cascade,
  status            text not null default 'prepared'
                    check (status in ('prepared', 'sent', 'approved', 'rejected')),   -- معدّ | تم إرساله للعميل | تم التعميد | مرفوض
  note              text,
  contract_root_id  uuid references documents(id) on delete set null,                 -- العقد المرتبط بهذا العرض
  status_changed_at timestamptz not null default now(),                               -- تاريخ آخر تغيير للحالة (إرسال/تعميد)
  updated_at        timestamptz not null default now()
);
create index if not exists quote_tracking_contract_idx on quote_tracking (contract_root_id);

create table if not exists catalog_items (
  id          uuid primary key default gen_random_uuid(),
  description text not null,
  unit        text not null default 'مقطوعية',
  unit_price  numeric(14,2) not null check (unit_price >= 0),
  category    text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists catalog_items_category_idx on catalog_items (category, description);

alter table quote_tracking enable row level security;
alter table catalog_items  enable row level security;

-- مثال واحد من عرض السعر الذي أرفقتموه (عدّلوه أو احذفوه من صفحة المكتبة)
insert into catalog_items (description, unit, unit_price, category)
select 'توريد كرت كنترول (Control Board) للمصعد مطابق لمواصفات ونظام تشغيل المصعد، شاملاً التوريد والفحص والاختبار والتأكد من توافقه مع لوحة التحكم والمكونات الكهربائية للمصعد، مع برمجته وتهيئته حسب الحاجة لضمان التشغيل بصورة سليمة وآمنة. ويشمل البند أجور التركيب والتوصيل والاختبار والتشغيل، على أن تكون أي أعمال إضافية أو قطع غيار أخرى غير مشمولة ضمن هذا البند بعرض سعر مستقل.',
       'مقطوعية', 1200, 'قطع غيار'
where not exists (select 1 from catalog_items);

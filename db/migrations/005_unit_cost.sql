-- ترحيل 005: سعر الشراء (التكلفة) لبنود العروض والمكتبة. شغّله مرة واحدة على قاعدة موجودة (آمن إن أُعيد تشغيله).

-- =====================================================================
-- سعر الشراء (التكلفة) لبنود عروض الأسعار والمكتبة   (الإصدار 5)
--  - unit_price = سعر البيع للعميل (كما كان). unit_cost = سعر الشراء/التكلفة للوحدة (اختياري).
--  - الفراغ (null) = تكلفة غير مُدخلة: لا تُحتسب في الربح بدل أن تُعدّ صفراً فيتضخم الربح خطأً.
--  - تخضع تكلفة بنود العرض لقفل الوثيقة بعد الاعتماد (تغييرها بمراجعة)، وتكلفة المكتبة قابلة للتعديل دائماً.
--  - التكلفة داخلية: لا تظهر في أي ملف يُرسل للعميل، وتظهر فقط في «النسخة الداخلية».
-- =====================================================================
alter table document_items add column if not exists unit_cost numeric(14,2);
alter table catalog_items  add column if not exists unit_cost numeric(14,2);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'document_items_unit_cost_check') then
    alter table document_items add constraint document_items_unit_cost_check check (unit_cost is null or unit_cost >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'catalog_items_unit_cost_check') then
    alter table catalog_items add constraint catalog_items_unit_cost_check check (unit_cost is null or unit_cost >= 0);
  end if;
end $$;

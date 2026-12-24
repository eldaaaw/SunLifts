-- ترحيل 051: مصفوفة الصلاحيات (الأقسام × عرض/إنشاء/تعديل/حذف/تصدير/اعتماد). يُنفَّذ مرة واحدة فقط.
-- يحوّل الأدوار القائمة بحيث يحتفظ كل دور بما كان يستطيعه تماماً:
--   contracts.edit (كان: إنشاء وتعديل واعتماد ونسخ)  => + contracts.create + contracts.approve
--   quotes.edit    (كان: إنشاء وتعديل واعتماد ونسخ)  => + quotes.create + quotes.approve
--   contracts.view / quotes.view (كان التحميل PDF مع العرض) => + contracts.export / quotes.export
--   inspections.view (كان تحميل تقرير المعاينة مع العرض)    => + inspections.export
--   purchases.manage => purchases.view/create/edit/delete/export (ويُزال المفتاح القديم)
--   payroll.manage   => payroll.view/create/edit/delete/export/approve (ويُزال المفتاح القديم)
-- العلامة في app_settings (rbac_matrix_v1) تمنع إعادة التحويل في كل تحديث، فلا تعود صلاحية سحبها المدير لاحقاً.
do $$
begin
  if exists (select 1 from app_settings where key = 'rbac_matrix_v1') then return; end if;

  update roles r set permissions = array(
    select distinct p from unnest(
      r.permissions
      || case when 'contracts.edit'   = any(r.permissions) then array['contracts.create','contracts.approve'] else '{}'::text[] end
      || case when 'quotes.edit'      = any(r.permissions) then array['quotes.create','quotes.approve'] else '{}'::text[] end
      || case when 'contracts.view'   = any(r.permissions) then array['contracts.export'] else '{}'::text[] end
      || case when 'quotes.view'      = any(r.permissions) then array['quotes.export'] else '{}'::text[] end
      || case when 'inspections.view' = any(r.permissions) then array['inspections.export'] else '{}'::text[] end
      || case when 'purchases.manage' = any(r.permissions) then array['purchases.view','purchases.create','purchases.edit','purchases.delete','purchases.export'] else '{}'::text[] end
      || case when 'payroll.manage'   = any(r.permissions) then array['payroll.view','payroll.create','payroll.edit','payroll.delete','payroll.export','payroll.approve'] else '{}'::text[] end
    ) as p
    where p not in ('purchases.manage', 'payroll.manage')
    order by p);

  insert into app_settings (key, value) values ('rbac_matrix_v1', to_jsonb(now()::text));
end $$;

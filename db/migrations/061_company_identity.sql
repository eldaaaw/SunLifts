-- =====================================================================
-- 061: هوية المنشأة من الإعدادات فقط (لا هوية منشأة حقيقية مزروعة في الكود أو القاعدة الجديدة)
--  - configured_at: وقت اكتمال بيانات المنشأة. التثبيت الجديد يبدأ بصف فارغ (schema.sql) فيظهر للمدير طلب إكمالها،
--    ويُرفض اعتماد العقود والعروض وإصدار الخطابات الرسمية حتى تكتمل (lib/company.ts).
--  - بيانات البنك لخطاب المطالبة (كانت مكتوبة في الكود): تبدأ فارغة في كل القواعد، يدخلها المدير مرة واحدة من «بيانات المنشأة».
--  - logo_url / logo_header_url: شعار الواجهة وشعار صفحة الدخول (يُرفعان من «ملفات المنشأة»). بلا قيمة يُعرض اسم المنشأة نصاً.
--  - لمرة واحدة: القاعدة القائمة ببيانات مكتملة (الاسم والرقم الضريبي) تُعلَّم مكتملة وتبقى قيمها كما هي.
-- =====================================================================
alter table company_settings add column if not exists configured_at    timestamptz;
alter table company_settings add column if not exists bank_beneficiary text;
alter table company_settings add column if not exists bank_name        text;
alter table company_settings add column if not exists bank_iban        text;
alter table company_settings add column if not exists logo_url         text;
alter table company_settings add column if not exists logo_header_url  text;

do $$
begin
  if exists (select 1 from data_migrations where name = '061_company_identity') then return; end if;
  update company_settings
     set configured_at = now()
   where id = 1 and btrim(coalesce(company_name, '')) <> '' and btrim(coalesce(vat_number, '')) <> '';
  insert into data_migrations (name) values ('061_company_identity');
end $$;

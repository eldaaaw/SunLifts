-- ترحيل 044: مراحل أصناف عرض السعر (من «إدراج تركيبة جاهزة»). آمن لو أُعيد تشغيله.
--  - المرحلة اسمٌ على الصنف نفسه (لا صف مستقل): الأصناف المتتالية بالاسم نفسه تُرسم تحت عنوان واحد في المحرر والـ PDF.
--    فالإجماليات والضريبة والمطالبات والمراجعات تبقى على الأصناف المسعّرة وحدها، ولا يبقى عنوان بلا أصناف.
--  - null = صنف بلا مرحلة (كل العروض القائمة كما هي). عمود بلا قيمة افتراضية فلا تُعاد كتابة الصفوف ولا تُمس الوثائق المعتمدة.

alter table document_items add column if not exists section text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'document_items_section_len') then
    alter table document_items add constraint document_items_section_len check (section is null or length(btrim(section)) between 1 and 120);
  end if;
end $$;

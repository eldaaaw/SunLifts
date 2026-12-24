-- =====================================================================
-- 063: روابط ملفات الهوية في company_settings تكون ملفات مرفوعة فقط (/api/brand/<الخانة>?v=...، lib/brand-assets.ts).
-- لا ملفات هوية في المستودع، فأي رابط آخر (ملف ثابت قديم أو عنوان خارجي) يُمحى وتعود خانته غير مضبوطة:
-- الواجهة تعرض اسم المنشأة والرمز المحايد، والمدير يرفع الملف من «ملفات المنشأة». آمن لو أُعيد (لا يمس الروابط المرفوعة).
-- =====================================================================
update company_settings set
  logo_url           = case when logo_url           like '/api/brand/logo?v=%'           then logo_url           end,
  logo_header_url    = case when logo_header_url    like '/api/brand/logo\_header?v=%'   then logo_header_url    end,
  letterhead_url     = case when letterhead_url     like '/api/brand/letterhead?v=%'     then letterhead_url     end,
  signature_url      = case when signature_url      like '/api/brand/signature?v=%'      then signature_url      end,
  stamp_url          = case when stamp_url          like '/api/brand/stamp?v=%'          then stamp_url          end,
  tech_signature_url = case when tech_signature_url like '/api/brand/tech\_signature?v=%' then tech_signature_url end,
  icon_url           = case when icon_url           like '/api/brand/icon?v=%'           then icon_url           end
where id = 1;

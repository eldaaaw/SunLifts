-- ترحيل 040: المطالبة المالية على عرض سعر (لا على عقد فقط). آمن لو أُعيد تشغيله.
--  - quote_root_id: عرض السعر المُطالَب به (صف أصله). مطالبة العقد تبقى quote_root_id = null.
--  - مطالبة عرض سعر مرتبط بعقد تُسجَّل على العقد أيضاً (contract_root_id) فتظهر في سجله المالي؛
--    وعرض بلا عقد تبقى مطالبته على العرض وحده (contract_root_id = null، وهو اختياري أصلاً).
alter table invoices add column if not exists quote_root_id uuid references documents(id) on delete restrict;
create index if not exists invoices_quote_idx on invoices (quote_root_id) where quote_root_id is not null;

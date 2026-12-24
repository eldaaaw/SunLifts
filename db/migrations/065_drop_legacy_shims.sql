-- =====================================================================
-- 065: حذف بقايا الانتقال إلى السجل المالي (058). آمن لو أُعيد، ولا يفعل شيئاً على تثبيت جديد.
--  - contract_tracking.payment_status وinstallments_paid وquote_tracking.payment_status: كانت يدوية، ثم للقراءة فقط
--    منذ 058 (الحالة والدفعات المغطّاة محسوبة من contract_balances / quote_balances). تبقى installments_total وremind_on
--    وopening_paid / opening_note، وpayment_note (ملاحظة الدفع الحية في نموذج العقد ومتابعته).
--  - payment_reconciliation: قائمة مراجعة الترحيل لمرة واحدة؛ لا يكتب فيها شيء في الاستعمال العادي ولا الاستيراد.
--  - قيد الدفعات القديم كان يشمل installments_paid: يُستبدل بقيد على installments_total وحده (الاسم نفسه).
-- =====================================================================
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'contract_tracking_installments_chk'
              and pg_get_constraintdef(oid) like '%installments_paid%') then
    alter table contract_tracking drop constraint contract_tracking_installments_chk;
  end if;
end $$;
alter table contract_tracking drop column if exists installments_paid;
alter table contract_tracking drop column if exists payment_status;
alter table quote_tracking    drop column if exists payment_status;
drop table if exists payment_reconciliation;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'contract_tracking_installments_chk') then
    alter table contract_tracking add constraint contract_tracking_installments_chk
      check (installments_total is null or installments_total between 2 and 120);
  end if;
end $$;

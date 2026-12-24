-- ترحيل 053: عدد دفعات العقد (خطة السداد). آمن لو أُعيد تشغيله.
-- الدفعات المغطّاة تُحسب من السجل المالي (contract_balances، ترحيل 058)؛ العمود اليدوي installments_paid حُذف في 065.
alter table contract_tracking add column if not exists installments_total int;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'contract_tracking_installments_chk') then
    alter table contract_tracking add constraint contract_tracking_installments_chk
      check (installments_total is null or installments_total between 2 and 120);
  end if;
end $$;

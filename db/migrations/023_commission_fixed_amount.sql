-- ترحيل 023: عمولة بمبلغ ثابت بدل النسبة. آمن لو أُعيد تشغيله.
--  - لكل عقد أساس واحد للعمولة: نسبة من قيمة العقد قبل الضريبة (percent) أو مبلغ ثابت (fixed_amount).
--  - العمولات الحالية كلها نسب، فلا تتغير قيمها.
alter table commissions add column if not exists fixed_amount numeric(14,2) check (fixed_amount >= 0);
alter table commissions alter column percent drop not null;
alter table commissions drop constraint if exists commissions_one_basis;
alter table commissions add constraint commissions_one_basis check ((percent is null) <> (fixed_amount is null));

-- ترحيل 028: تكليف البلاغ بفريق داخلي أو متعاون خارجي أو كليهما. آمن لو أُعيد تشغيله.
--  - تكليف المتعاون يتطلب سبب الاستعانة به (يفرضه القيد أيضاً، لا الواجهة وحدها).
--  - حذف الفريق أو المتعاون يُبقي البلاغ بلا ذلك التكليف (set null).
alter table tickets add column if not exists assigned_team_id uuid references work_teams(id) on delete set null;
alter table tickets add column if not exists assigned_contact_id uuid references external_contacts(id) on delete set null;
alter table tickets add column if not exists freelancer_reason text not null default '' check (length(freelancer_reason) <= 500);
alter table tickets add column if not exists assigned_at timestamptz;
alter table tickets add column if not exists assigned_by uuid references users(id) on delete set null;
alter table tickets drop constraint if exists tickets_freelancer_reason;
alter table tickets add constraint tickets_freelancer_reason check (assigned_contact_id is null or length(btrim(freelancer_reason)) > 0);

-- ترحيل 039: أرشيف خطابات إخلاء المسؤولية عن رفض الصيانة. آمن لو أُعيد تشغيله.
--  - لقطة ثابتة لما صدر (العميل ورقم العقد والمباني والأرقام التسلسلية والأعطال وتاريخ الإصدار):
--    إعادة فتح الخطاب لاحقاً تعطي نصه كما صدر ولو تغيّر اسم العميل أو أُعيد ترقيم شيء.
--  - الـ PDF يُولَّد عند الطلب من هذه اللقطة بمحرك الوثائق نفسه (كالعقد ومرفقاته)، فلا تُخزَّن ملفات.
--  - يتبع سلسلة العقد (صف أصله)، ويُحذف معه عند حذف العقد نهائياً.

create table if not exists contract_disclaimers (
  id               uuid primary key default gen_random_uuid(),
  contract_root_id uuid not null references documents(id) on delete cascade,
  elevator_ids     uuid[] not null,
  elevator_serials text[] not null check (cardinality(elevator_serials) between 1 and 100),
  building_names   text[] not null default '{}',
  client_name      text not null,
  contract_number  text not null default '',
  defects          text not null check (length(btrim(defects)) between 3 and 2000),
  issue_date       date not null default ((now() at time zone 'Asia/Riyadh')::date),
  created_by       uuid references users(id) on delete set null,
  created_at       timestamptz not null default now()
);
create index if not exists contract_disclaimers_contract_idx on contract_disclaimers (contract_root_id, created_at desc);
alter table contract_disclaimers enable row level security;

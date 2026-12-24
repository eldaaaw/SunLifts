-- =====================================================================
-- 064: كل الملفات خلف lib/storage.ts (Issue 8). آمن لو أُعيد.
--  - inspection_photos وclient_blacklist_files وcivil_defense_proofs: تُنقل محتوياتها (data bytea) إلى stored_files بمفتاح فريد
--    (inspection-photos/<id>، blacklist/<id>، civil-defense/<uuid>)، ويُحفظ storage_key وsha256، ثم يُحذف العمود data. خطوة واحدة
--    (لا تثبيتات منشورة). المشغّل s3 يبدأ فارغاً؛ النسخ بين المشغّلين: scripts/storage-copy.ts.
--  - brand_assets: ملف كل خانة هوية بمفتاح brand/<الخانة>/<uuid> لا يُستبدل (رفع الصورة نفسها في خانتين لا يجعل حذف إحداهما
--    يحذف ملف الأخرى). مفاتيح brand/<الخانة> القديمة تُنقل إليه.
--  - storage_gc: طابور التنظيف. حجز «pending» قبل كل رفع (يُحذف في معاملة الصف)، وإضافة فورية بمشغّل عند حذف صف أو تغيير
--    storage_key (ومنه الحذف المتسلسل). الكنّاس lib/storage-gc.ts لا يحذف مفتاحاً يشير إليه صف.
-- =====================================================================
create table if not exists storage_gc (
  key          text primary key check (length(key) between 1 and 255),
  delete_after timestamptz not null,
  reason       text not null default '',
  attempts     int  not null default 0,
  last_error   text,
  created_at   timestamptz not null default now()
);
create index if not exists storage_gc_due_idx on storage_gc (delete_after);
alter table storage_gc enable row level security;

create table if not exists brand_assets (
  slot        text primary key check (slot in ('logo', 'logo_header', 'letterhead', 'signature', 'stamp', 'tech_signature', 'icon')),
  storage_key text not null unique,
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  mime        text not null,
  size        int  not null check (size >= 0),
  created_at  timestamptz not null default now()
);
alter table brand_assets enable row level security;

alter table inspection_photos      add column if not exists storage_key text;
alter table inspection_photos      add column if not exists sha256      text;
alter table client_blacklist_files add column if not exists storage_key text;
alter table client_blacklist_files add column if not exists sha256      text;
alter table civil_defense_proofs   add column if not exists storage_key text;
alter table civil_defense_proofs   add column if not exists sha256      text;

do $$
declare r record;
begin
  -- نقل المحتوى مرة واحدة: ما دام العمود data موجوداً
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'inspection_photos' and column_name = 'data') then
    update inspection_photos set storage_key = 'inspection-photos/' || id, sha256 = encode(sha256(data), 'hex'), size = octet_length(data) where storage_key is null;
    insert into stored_files (key, mime, size, sha256, data)
      select storage_key, mime, octet_length(data), sha256, data from inspection_photos on conflict (key) do nothing;
    alter table inspection_photos drop column data;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'client_blacklist_files' and column_name = 'data') then
    update client_blacklist_files set storage_key = 'blacklist/' || id, sha256 = encode(sha256(data), 'hex'), size = octet_length(data) where storage_key is null;
    insert into stored_files (key, mime, size, sha256, data)
      select storage_key, mime, octet_length(data), sha256, data from client_blacklist_files on conflict (key) do nothing;
    alter table client_blacklist_files drop column data;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'civil_defense_proofs' and column_name = 'data') then
    update civil_defense_proofs set storage_key = 'civil-defense/' || gen_random_uuid(), sha256 = encode(sha256(data), 'hex'), size = octet_length(data) where storage_key is null;
    insert into stored_files (key, mime, size, sha256, data)
      select storage_key, mime, octet_length(data), sha256, data from civil_defense_proofs on conflict (key) do nothing;
    alter table civil_defense_proofs drop column data;
  end if;
  -- مفاتيح الهوية القديمة brand/<الخانة> (تُستبدل في مكانها) => brand/<الخانة>/<uuid> في brand_assets
  for r in select key, mime, size, sha256 from stored_files
            where key ~ '^brand/(logo|logo_header|letterhead|signature|stamp|tech_signature|icon)$' loop
    declare nk text := r.key || '/' || gen_random_uuid();
    begin
      update stored_files set key = nk where key = r.key;
      insert into brand_assets (slot, storage_key, sha256, mime, size) values (substr(r.key, 7), nk, r.sha256, r.mime, r.size)
      on conflict (slot) do nothing;
    end;
  end loop;
end $$;

alter table inspection_photos      alter column storage_key set not null;
alter table inspection_photos      alter column sha256      set not null;
alter table client_blacklist_files alter column storage_key set not null;
alter table client_blacklist_files alter column sha256      set not null;
alter table civil_defense_proofs   alter column storage_key set not null;
alter table civil_defense_proofs   alter column sha256      set not null;
create unique index if not exists inspection_photos_storage_key_uq      on inspection_photos (storage_key);
create unique index if not exists client_blacklist_files_storage_key_uq on client_blacklist_files (storage_key);
create unique index if not exists civil_defense_proofs_storage_key_uq   on civil_defense_proofs (storage_key);

-- حذف صف أو تغيير مفتاحه => المفتاح القديم إلى طابور التنظيف فوراً (يعمل مع الحذف المتسلسل أيضاً)
create or replace function storage_gc_enqueue() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' or new.storage_key is distinct from old.storage_key then
    insert into storage_gc (key, delete_after, reason) values (old.storage_key, now(), tg_table_name)
    on conflict (key) do update set delete_after = least(storage_gc.delete_after, excluded.delete_after), reason = excluded.reason;
  end if;
  return null;
end $$;
drop trigger if exists inspection_photos_storage_gc on inspection_photos;
create trigger inspection_photos_storage_gc after delete or update of storage_key on inspection_photos
  for each row execute function storage_gc_enqueue();
drop trigger if exists client_blacklist_files_storage_gc on client_blacklist_files;
create trigger client_blacklist_files_storage_gc after delete or update of storage_key on client_blacklist_files
  for each row execute function storage_gc_enqueue();
drop trigger if exists civil_defense_proofs_storage_gc on civil_defense_proofs;
create trigger civil_defense_proofs_storage_gc after delete or update of storage_key on civil_defense_proofs
  for each row execute function storage_gc_enqueue();
drop trigger if exists brand_assets_storage_gc on brand_assets;
create trigger brand_assets_storage_gc after delete or update of storage_key on brand_assets
  for each row execute function storage_gc_enqueue();

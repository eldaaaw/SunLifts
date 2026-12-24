# Migrations

`db/schema.sql` is the complete baseline: a fresh install runs it once (Docker init or `install.sh`), and it
holds every table, view, function, trigger and seed row the app needs. The pre-SaaS migrations (001–065)
were folded into it; numbering starts again at `001_multi_tenancy.sql`.

Rules for every new migration `NNN_name.sql`:

- **Safe to re-run.** `deploy/local/update.sh` and `install.sh` apply every file here on every run
  (`apply_migrations` in `deploy/local/lib.sh`). Use `if not exists`, `create or replace`, guarded `do $$` blocks.
- **Mirror it in `db/schema.sql`** in the same commit (append the same statements). `tests/schema-drift.test.ts`
  fails if a fresh `schema.sql` and `schema.sql` + all migrations end up with different structures, or if a second
  run of the migrations changes anything.
- **One-time data changes** go in a `do $$` block guarded by a row in `data_migrations` (name = the file name).

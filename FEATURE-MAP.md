# FEATURE-MAP — Elevator maintenance management system

Read-only audit of the codebase as of 2026-12-22 (before the fresh single-tenant baseline).
Scope: 58 pages, 128 API route files, 2 non-API routes, 100 `lib/` modules, 118 components, `db/schema.sql` + 55 migrations, 62 tables.

Sections 1–7 describe the codebase as audited; rows changed since then are marked **done**. Section 0 summarises the work completed after the audit (Issues 1–9). The dev-only auto-login mentioned in the original audit was never committed and is not part of this baseline.

Conventions used below:
- **Status**: *complete* = UI + API + data all present and wired; *partial* = works but has a known gap; *one-off* = a migration/admin tool meant to run once; *dead* = nothing calls it.
- **"Unclear"** marks anything the code alone does not answer.
- Permission keys are from `lib/permissions.ts`. Admin role (`roles.is_admin`) passes every check (`can()` in `lib/permissions.ts`).

---

## 0. Status after Issues 1–9 (2026-12-24)

| Issue | What changed | Migration |
|---|---|---|
| 1 | `db/schema.sql` brought in line with migrations (parties); `install.sh` applies every migration after the schema | — |
| 2 | One signing secret split into `SESSION_SECRET`, `RENDER_SECRET`, `LINK_SECRET`; `update.sh` generates missing ones | — |
| 3 | Login brute-force protection in Postgres (`auth_throttle`), trusted client IP via `server.mjs`, per-device cookies | 057 |
| 4 | Payment status derived only from the ledger (`contract_balances`, `quote_balances`), VAT split on claims, opening balances with password + reason + audit | 058 |
| 5 | Linked registry elevators are the operational source of truth; confirm/import reconcile counts; visits snapshot elevator ids | 059 |
| 6 | Ticket receivers are users (`receiver_user_id`); dead `logout-button`, `/api/suppliers`, `/api/auth/confirm` removed | 060 |
| 7a | Company identity only from `company_settings` (blank on fresh install), «بيانات المنشأة» in /admin, 409 guards for official documents, repo identity scan | 061 |
| 7b / 7b-2 | Brand images uploaded per install (`/api/brand/<slot>`), neutral favicon, Puppeteer origin guard; static brand files removed | 062, 063 |
| 8 | Every uploaded file behind `lib/storage.ts` (Postgres default, S3/R2 driver with in-house SigV4), `storage_gc` cleanup without bucket listing | 064 |
| 9 | `PRINT_SECRET` fallback removed; legacy payment columns and the one-time review table dropped | 065 |
| — | Pre-SaaS migrations 001–065 collapsed into `db/schema.sql` (full baseline incl. final role permissions and list seeds); `db/migrations/` restarts at `001_multi_tenancy.sql` | all |
| 4A.1 | Multi-tenancy schema: `tenants`, `tenant_id` + `tenant_isolation` RLS policy on every tenant table, per-tenant unique keys and counters, composite FKs `(tenant_id, …)`, `create_tenant()` | 001 |
| 4A.2 | Tenant context in `lib/db.ts` (`withTenant`, request tenant from the session, throws when unbound); sessions carry `tenant_id`; `tv_links`; SECURITY DEFINER lookups for pre-tenant entry points; share links and PDF bound to a tenant | 002 |
| 4A.3 | Runtime role `elevator_app` (no superuser/BYPASSRLS, owns nothing), FORCE RLS, strict `insert_tenant_id()`; `lib/db.ts` refuses a privileged role (also `/api/health`) | 003 |
| 4A.4 | Login = company code + username or Saudi mobile + password; per-company account buckets; `users.phone` normalized + unique per company; `scripts/create-tenant.ts` replaces the `BASIC_AUTH_*` bootstrap | 004 |
| 4B.1 | Suspension takes effect on the next request: `session_tenant`/`tenant_status` (SECURITY DEFINER), `TenantSuspendedError` → 403 in APIs and `/suspended` in pages, share links 404, TV code refused + live stream closed on heartbeat, public logos active-only; `scripts/tenant-status.ts` / `deploy/local/tenant-status.sh` | 005 |
| 4B.2 | Staff hardening: only admins manage roles and admin accounts (a `users.manage` holder can no longer grant the admin role, reset/suspend/delete an admin, or raise their own role's permissions); `users.must_change_password` after an admin sets a password, pages redirect to `/change-password`; unlock-login action; phone and temporary-password badge in the user list | 006 |
| 4B.3 | Self-serve signup behind `SIGNUP_ENABLED=true` (off by default, never on the local install): `/signup`, `GET /api/signup/slug`, `POST /api/signup`; `reserved_slugs()` (TS twin + parity test); atomic `signup_tenant` (the runtime role's only way to create a company); IP 3/day, phone 3/30 days, global 30/hour, slug check 60/15 min per IP; honeypot; `tenants.terms_accepted_at`; owner signed in on success | 007 |
| 4B.4 | First-run onboarding for company admins: `/onboarding` checklist (company details, bank, logo, staff, share the `/login?c=<code>` link) computed from existing data (`identityGaps`, `bankGaps`, `brandStatus`, active users); dismissible progress card on the dashboard; signup lands on `/onboarding` | — |
| 4B.5 | Recovery: `lib/notify.ts` (`NOTIFY_DRIVER`; dev-only `log` driver, refused in production; no driver = no recovery), `verification_codes` (HMAC'd 6-digit codes, 10 min, 5 attempts, single use, global like `sessions`), `/forgot` with a uniform reply, reset ends every session and clears the login lock and temporary flag; owner phone verification (`tenants.verified_at` via `mark_tenant_verified()`) with a banner for self-signed-up companies | 008 |
| PM | Preventive maintenance schedules (monthly / quarterly / semi-annual / annual) for a contract, building or elevator, and technician execution: checklist, notes + photos on failures, customer sign-off, draft quote, PDF report and share link. `lib/pm.ts`, `lib/pm-quote.ts`, `/pm`, `/pm/visits/[id]`, `docs/preventive-maintenance.md` | 009 |
| RN | Contract renewals and receivables aging: renewals queue on `/contracts` (90/60/30 days, ended), one reminder per stage, one-click renewal draft with optional copy of PM schedules; aging buckets, follow-up notes, CSV and customer statement PDF. `lib/renewals.ts`, `lib/pm-renewal.ts`, `lib/aging.ts`, `/finance/aging`, `docs/renewals-and-aging.md` | 010 |
| CP | Customer / building-owner portal: staff invites and revocation from the client profile (`portal.manage`), separate `/portal` session, buildings, PM results and reports, balances and statement PDF (per-user flag), breakdown requests into `/tickets`. `lib/portal-auth.ts`, `lib/portal-admin.ts`, `lib/portal-data.ts`, `docs/customer-portal.md` | 011 |
| DP | Ticket dispatch, spare parts and escalations: triage board with acknowledge / arrive / resolve times and per-priority SLA targets, hourly L1 / L2 / management escalations, internal dispatch log, stock ledger with reservations, draft quote lines from ticket parts. `lib/dispatch.ts`, `lib/parts.ts`, `lib/parts-quote.ts`, `/tickets/dispatch`, `/inventory`, `docs/dispatch-and-parts.md` | 012 |

Test suites (20): schema-drift, balances, secrets, client-ip, login-throttle, visits, executions, contract-elevators, tickets, company, brand, storage, tenancy, lifecycle, staff, recovery, pm, renewals-aging, customer-portal, dispatch-parts.

---

## 1. Stack summary

| Layer | What | Evidence |
|---|---|---|
| Language | TypeScript (strict), some SQL/PLpgSQL, bash | `tsconfig.json`, `db/schema.sql`, `deploy/local/*.sh` |
| Framework | Next.js **16.3.8** App Router, React **19.2.8**, Turbopack dev | `package.json`, `AGENTS.md` |
| Database | PostgreSQL 17, raw SQL through `pg` Pool — **no ORM** | `lib/db.ts`, `deploy/local/docker-compose.yml` |
| Schema mgmt | `db/schema.sql` for fresh installs + idempotent `db/migrations/0xx_*.sql`, applied by `apply_migrations` | `deploy/local/lib.sh:66-69`, `deploy/local/update.sh:22` |
| Business rules in DB | Serial counter (`next_serial_value`), document lock triggers (`guard_documents`, `guard_children`), visit generator (`generate_monthly_visits`), visit history trigger | `db/schema.sql:59,142-188,610-644,1234` |
| Auth | Custom: scrypt password hashes, DB `sessions` table, HMAC-signed cookie `elev_session`, role + permission-key matrix | `lib/auth.ts`, `lib/session-cookie.ts`, `lib/permissions.ts`, `middleware.ts` |
| Validation | zod 3 schemas, server-side | `lib/schemas.ts`, every route |
| Styling/UI | Tailwind 4, shadcn-style components on `radix-ui`, `lucide-react` icons, `cn` (shadcn's class merger), `sonner` toasts, `framer-motion` (1 file), FullCalendar (1 file), `react-hook-form` (contract builder) | `components/ui/*`, `components/page-transition.tsx`, `components/visits-calendar.tsx`, `components/contract-builder.tsx` |
| PDF | Puppeteer renders internal `/print/*` pages (same React component as on-screen preview) | `lib/pdf.ts`, `app/print/*` |
| Excel | Hand-written XLSX reader/writer on `node:zlib` (no dependency) | `lib/xlsx.ts` |
| Background jobs | No queue. Monthly-visit generation runs (a) hourly cron, (b) optional `npm run visits:worker`, (c) on page load throttled to 1/min, (d) after saving a document | `deploy/local/setup-cron.sh:11`, `scripts/generate-visits.mjs`, `lib/visits.ts:359`, `lib/documents.ts:273` |
| Deploy | Docker Compose on an office Ubuntu server (app + PG17), optional Cloudflare Tunnel, daily `pg_dump` backups + weekly restore test, optional rclone off-site copy | `Dockerfile`, `deploy/local/docker-compose.yml`, `deploy/local/backup.sh`, `deploy/local/restore-test.sh`, `DEPLOY-LOCAL.md` |
| Previous hosting | Supabase (one-time migration script) | `deploy/local/migrate-from-supabase.sh` |
| Tests | 2 files using `node --test` (monthly visits, executions). No UI/e2e tests, no CI config in repo | `tests/monthly-visits.test.ts`, `tests/executions.test.ts`, `package.json` scripts |
| i18n | Arabic-only, RTL, hard-coded strings (no i18n layer) | throughout `app/`, `components/` |

---

## 2. Feature tree

```
Elevator system
├─ A. Platform
│  ├─ A1 Login, sessions, password change, identity re-confirm
│  ├─ A2 Users, roles, permission matrix (admin)
│  ├─ A3 Audit log
│  ├─ A4 Notifications (computed alerts + stored personal notices)
│  ├─ A5 Dropdown options & units of measure
│  └─ A6 [local only, uncommitted] Dev auto-login
├─ B. Sales
│  ├─ B1 Clients (list, profile, notes, merge, blacklist evidence)
│  ├─ B2 Asset hierarchy: client → buildings → elevators
│  ├─ B3 Contracts (document engine: draft → confirm/lock → revise/renew/duplicate, PDF, share link, CSV import, cancel, delete)
│  ├─ B4 Contract tracking (state, payment status, installments, reminder date, civil-defense filing, visit day)
│  ├─ B5 Quotes (same engine + sections, internal cost/profit copy, status pipeline, link to contract, delete)
│  ├─ B6 Item library (catalog) + supplier prices
│  ├─ B7 Installation library (+ one-off seed)
│  ├─ B8 Sales agents & commissions
│  ├─ B9 Site inspections (schedule → field checklist + photos → convert to quote/contract)
│  └─ B10 Maintenance-refusal disclaimers
├─ C. Operations
│  ├─ C1 Monthly preventive visits (auto-generated, calendar, checklist, GPS location, search, one-off redistribution)
│  ├─ C2 Execution tracking for approved quotes (tasks + installation visits)
│  ├─ C3 Tickets / breakdown reports board
│  ├─ C4 Tasks (+ archive)
│  ├─ C5 Civil-defense support shifts
│  ├─ C6 Team directory & work teams
│  ├─ C7 External contacts (suppliers/subcontractors) + external costs per contract
│  ├─ C8 Elevator stickers (PDF + direct CUPS print) and QR redirect /e/[id]
│  └─ C9 Office TV board
├─ D. Finance
│  ├─ D1 Claims ledger (invoices + receipts) & finance overview, claim letter PDF
│  ├─ D2 Tax invoices (purchases) & suppliers, Excel import/export
│  ├─ D3 Payroll (employees, entries, month lock, accrual, approvals, export)
│  ├─ D4 Self-service: My salary, team overtime
│  └─ D5 Current accounts (parties), custodies, claim transfers, collections
├─ E. Reporting
│  ├─ E1 Business dashboard (ملخص الأعمال)
│  └─ E2 PDF reports (contracts, quotes, agents, overview)
└─ F. Infrastructure features
   ├─ F1 PDF rendering via internal print pages
   ├─ F2 Health check
   └─ F3 Backups / restore / update scripts
```

---

## 3. Feature details

### A. Platform

| # | What it does | Entry points | Reads / writes | Who | Status |
|---|---|---|---|---|---|
| A1 | Login with company code (`tenants.slug`, remembered on the device; not asked when the install has one active company) + username or Saudi mobile (`users.phone`, normalized `05XXXXXXXX`, unique per company) + password; per-company account lockout + per-IP lockout; 7-day sliding DB session; change own password; re-enter password before dangerous actions; companies and their first admin are created by `scripts/create-tenant.ts` (`deploy/local/create-tenant.sh`) | `app/login/page.tsx`, `components/login-form.tsx`, `lib/login-attempt.ts`, `app/api/auth/{login,logout,password,verify-password,confirm}/route.ts`, `middleware.ts`, `app/account/page.tsx` | `users`, `sessions`, `roles`, `audit_log` (`lib/auth.ts`) | Public (login); any user (password) | complete. `/api/auth/confirm` is **dead** (see §6) |
| A2 | Create/edit/deactivate users, roles as permission sets edited through a sections × actions matrix with auto-dependencies | `app/admin/page.tsx`, `components/admin-ui.tsx`, `app/api/admin/users*`, `app/api/admin/roles*` | `users`, `roles` (`lib/admin.ts`); matrix in `lib/permissions.ts` (`MATRIX`, `PERM_REQUIRES`) | `users.manage`; deleting a user needs own password (`app/api/admin/users/[id]/route.ts`) | complete |
| A3 | Who-did-what log (logins, deletes, approvals…) | `app/admin/logs/page.tsx` | `audit_log` (written only by `audit()` in `lib/auth.ts`) | `users.manage` | complete |
| A4 | (a) **Computed** alerts from live state (unpaid contracts, reminders, expiring contracts, quote follow-ups) — no table; (b) **stored** personal notices (task assigned, custody overdue) kept 30 days | `app/notifications/page.tsx`, `components/notifications-popover.tsx`, `app/api/notifications/{summary,read}/route.ts` | (a) `contract_tracking`, `quote_tracking`, `documents` (`lib/notifications.ts`); (b) `user_notifications` (`lib/user-notifications.ts`, written by `lib/tasks.ts`, `lib/accounts.ts`) | Any logged-in user; content filtered by permission | complete |
| A5 | Editable dropdown lists (building district, elevator type, etc.) and units of measure | `app/api/options/route.ts`, `app/api/units*`, `components/creatable-field.tsx`, units UI in `app/catalog/page.tsx` | `field_options` (`lib/options.ts`), `units` (`lib/units.ts`) | Options: `contracts.view`/`quotes.view` to read, `*.edit` to add. Units: `quotes.*` / `catalog.manage` | complete |
| A6 | Local dev only: `DEV_AUTO_LOGIN=<user>` skips login when `NODE_ENV !== "production"` | `lib/dev-login.ts`, `lib/auth.ts` (`devUser`), `middleware.ts` | `users`, `roles` | dev machine | uncommitted |

### B. Sales

| # | What it does | Entry points | Reads / writes | Who | Status |
|---|---|---|---|---|---|
| B1 | Client list & profile (contracts, quotes, inspections, buildings, ledger, linked party), notes, merge duplicates, blacklist with evidence files | `app/clients/page.tsx`, `app/clients/[id]/page.tsx`, `components/clients-list.tsx`, `components/client-profile-view.tsx`, `app/api/clients/**` | `clients`, `client_blacklist_files` (→ `lib/storage.ts`); merge rewrites `documents`, `inspections`, `invoices`, `payments` (`lib/clients.ts`) | `clients.manage` (one key for view+edit+merge+delete); blacklist needs admin password (`app/api/clients/[id]/blacklist/route.ts`) | complete |
| B2 | Buildings and elevators under a client; contract ↔ elevator links; elevator notes/details modal | `components/client-assets.tsx`, `components/contract-buildings.tsx`, `app/api/buildings/**`, `app/api/elevators/**`, `app/api/contracts/[rootId]/elevators/route.ts`, `app/api/clients/[id]/buildings/**` | `buildings`, `elevators`, `contract_elevators_link` (`lib/assets.ts`, `lib/elevator-details.ts`) | `clients.manage`; linking to contract `contracts.edit`; details `contracts.view` | **partial** — coexists with the older "location + elevatorsCount on the document" model; see §6 L2 |
| B3 | Contract documents: template of 23 clauses with `{{variables}}`, draft → confirm (serial `YY-NNNN`, DB-locked) → revise (new revision, old kept) / renew / duplicate; revision history with diff; PDF (official letterhead or content-only); 7-day WhatsApp share link; CSV import of legacy contracts; cancel; hard delete | `app/contracts/page.tsx`, `app/documents/new/page.tsx`, `app/documents/[id]/{page,edit/page,history/page}.tsx`, `components/contract-builder.tsx`, `components/document-sheet.tsx`, `components/import-contracts-modal.tsx`, `app/api/documents/**`, `app/api/contracts/[rootId]/route.ts`, `app/api/contracts/import/route.ts`, `app/s/[token]/route.ts` | `documents`, `document_clauses`, `document_items`, `company_settings` (read only), `serial_counters`, `deleted_archive` (`lib/documents.ts`, `lib/serial.ts`, `lib/templates.ts`, `lib/contract-vars.ts`, `lib/diff.ts`, `lib/archive.ts`, `lib/contract-admin.ts`, `lib/contract-import.ts`) | `contracts.view/create/edit/approve/export/cancel/delete`; delete needs admin password; cancel/internal-name need own password | complete |
| B4 | Per-contract operational state: active/cancelled, payment status (unpaid / installments n of m / paid), reminder date, civil-defense filing refs, periodic-visits on/off, fixed visit day | `components/tracking-ui.tsx`, `components/installments-fields.tsx`, `app/api/tracking/[rootId]/route.ts` (also saved with the draft) | `contract_tracking` (`lib/tracking.ts`, `lib/tracking-labels.ts`) | `payments.manage` / `contracts.edit` / `contracts.cancel` | complete — but competes with D1, see §6 L1 |
| B5 | Quotes on the same document engine: per-line VAT, item sections, "insert installation" bundles, internal copy with cost/profit; status prepared → sent → approved → executed / rejected; link to a contract; hard delete | `app/quotes/page.tsx`, `components/quote-ui.tsx`, `app/api/quote-tracking/[rootId]/route.ts`, `app/api/quotes/[rootId]/route.ts`, documents routes above | `documents`, `document_items`, `quote_tracking` (`lib/quote-tracking.ts`, `lib/quote-sections.ts`, `lib/totals.ts`, `lib/attachments.ts`) | `quotes.*`; `quotes.track` for status; `costs.view` for internal copy (`app/api/documents/[id]/pdf/route.ts`) | complete |
| B6 | Priced item library used in quotes; per-supplier purchase prices | `app/catalog/page.tsx`, `components/catalog-ui.tsx`, `app/api/catalog/**` | `catalog_items`, `supplier_catalog_items` (`lib/catalog.ts`, `lib/external-contacts.ts`) | `catalog.view` < `catalog.add` < `catalog.manage` (`LIBRARY_VIEW/ADD`) | complete |
| B7 | Library of full installation bundles (stages → items, cost + selling price) insertable into quotes; seed of 8 supplier invoices | `app/catalog/installations/**`, `components/installation-builder.tsx`, `components/installation-library.tsx`, `app/api/installations/**`, `app/api/admin/seed-installations/route.ts` | `installations`, `installation_stages`, `installation_items` (`lib/installations.ts`, `lib/installation-seed*.ts`) | `installationAccess()` in `lib/installations.ts`: view = library access; costs = `catalog.manage` or `costs.view`; add/manage need costs too | complete; seed endpoint is **one-off with no UI** |
| B8 | Sales agents, commission per contract (percent or fixed), payments to agent, adjustments, agent profile | `app/agents/page.tsx`, `app/agents/[id]/page.tsx`, `components/commission-ui.tsx`, `app/api/agents/**`, `app/api/commissions/**` | `agents`, `commissions`, `commission_payments`, `commission_adjustments` (`lib/agents.ts`) | `agents.view` / `agents.manage` | complete |
| B9 | Inspections: schedule (client, phone, map link, time, agent, commission %), execute field checklist with photos, mark converted, PDF report, editable checklist template, calendar | `app/inspections/**`, `components/inspection-*.tsx`, `app/api/inspections/**`, `app/api/inspection-photos/[photoId]/route.ts` | `inspections`, `inspection_photos` (→ `lib/storage.ts`), `inspection_counters`, `app_settings` (template) (`lib/inspections.ts`, `lib/inspection-types.ts`) | `inspections.view/edit/export`; template `catalog.manage` | complete |
| B10 | Letters stating the client refused maintenance on specific elevators; frozen snapshot; PDF | `components/disclaimer-dialog.tsx`, `app/api/contracts/[rootId]/disclaimers/route.ts`, `app/api/disclaimers/[id]/pdf/route.ts`, `app/print/disclaimer/[id]/page.tsx` | `contract_disclaimers`, reads `contract_elevators_link` (`lib/disclaimer.ts`) | `contracts.edit` or `visits.manage`; PDF `contracts.view` | complete |

### C. Operations

| # | What it does | Entry points | Reads / writes | Who | Status |
|---|---|---|---|---|---|
| C1 | Monthly preventive visits generated in SQL from active confirmed contracts; calendar; per-elevator checklist; reschedule; incomplete reason; GPS location capture; search; full change history; one-off redistribution of imported contracts' visit days | `app/visits/page.tsx`, `components/visits-calendar.tsx`, `components/contract-visits.tsx`, `app/api/visits/**`, `app/api/admin/redistribute-visits/route.ts`, `components/redistribute-visits-button.tsx` | `monthly_visits`, `visit_history` (trigger-written, `db/schema.sql:621-637`), `visit_checklist_templates`, `contract_locations`, `contract_tracking.next_visit_date/visit_day` (`lib/visits.ts`, `lib/visit-types.ts`, `lib/visit-redistribution.ts`, `generate_monthly_visits()` `db/schema.sql:1234`) | `visits.view` / `visits.manage`; redistribution `users.manage` | complete |
| C2 | For approved/executed quotes: execution items with status/progress/notes, installation visits on the calendar | `app/executions/page.tsx`, `app/executions/[quoteId]/page.tsx`, `components/execution-tracker.tsx`, `app/api/executions/**` | `executions`, `execution_tasks`, `execution_visits` (`lib/executions.ts`, `lib/execution-types.ts`) | Page: `quotes.view`; changes: `execution.manage` | complete (tested: `tests/executions.test.ts`) |
| C3 | Breakdown tickets: kanban by stage, priority, receiver, assign to work team or external contact, create a quote from a ticket | `app/tickets/page.tsx`, `components/tickets-board.tsx`, `components/new-report-dialog.tsx`, `app/api/tickets/**` | `tickets` (`lib/tickets-db.ts`, `lib/tickets.ts`, `lib/tickets-data.ts`) | `tickets.view` covers view **and** create/edit; assign needs `users.manage`; delete admin only (`app/api/tickets/[id]/route.ts:18,34`) | complete |
| C4 | Tasks with due date/time, multiple assignees, subtasks, optional link to client or contract; archive | `app/tasks/page.tsx`, `app/tasks/archive/page.tsx`, `components/tasks-board.tsx`, `components/task-sheet.tsx`, `app/api/tasks/**` | `tasks`, `task_assignees`, `task_subtasks`, `user_notifications` (`lib/tasks.ts`) | `tasks.view` (= create/edit); non-admins only see their own (`lib/tasks.ts:67-82`) | complete |
| C5 | 24-hour civil-defense support shifts with agent, center, status, proof upload; feeds payroll shift allowance | `app/civil-defense/page.tsx`, `components/civil-defense-board.tsx`, `app/api/civil-defense/**` | `civil_defense_supports`, `civil_defense_proofs` (→ `lib/storage.ts`) (`lib/civil-defense.ts`, `lib/support-shift.ts`) | View `contracts.view`; edit `contracts.edit`; delete admin password | complete |
| C6 | Staff directory (online now, phone, specialty, completed work); work teams with supervisor + members | `app/team/page.tsx`, `components/team-directory.tsx`, `app/api/work-teams/**` | `users`, `sessions`, `roles`, `work_teams`, `work_team_members` (`lib/team.ts`, `lib/work-teams.ts`) | `team.view`; teams `users.manage` | complete |
| C7 | Directory of external suppliers/subcontractors (rating, availability, dues, visit cost, linked library items); external transactions = cost lines per contract | `app/external/page.tsx`, `components/external-directory.tsx`, `components/external-costs.tsx`, `app/api/external-contacts/**`, `app/api/external-transactions/**` | `external_contacts`, `supplier_catalog_items`, `external_transactions` (`lib/external-contacts.ts`, `lib/external-transactions.ts`) | Page `team.view` (money hidden unless `users.manage`); edit `users.manage`; transactions `costs.view` | complete |
| C8 | A5 sticker per linked elevator with QR → `/e/<elevator>` redirects to its current contract; download PDF or send straight to the office sticker printer via CUPS `lp` | `components/sticker-print-dialog.tsx`, `app/api/contracts/[rootId]/stickers/{pdf,print}/route.ts`, `app/print/stickers/[rootId]/page.tsx`, `app/e/[id]/page.tsx` | `contract_elevators_link`, `elevators`, `buildings` (`lib/stickers.ts`, `lib/printer.ts`, `lib/run-lp.ts`) | `contracts.view` (both download **and** physical print) | complete |
| C9 | Wall-screen board (tickets, supports, today's visits, inspections, installs) opened with an 8-char code; admin rotates code and pushes "refresh now" via SSE | `app/tv/board/page.tsx`, `components/tv-board.tsx`, `app/api/tv/{board,events}/route.ts`, `components/tv-link-card.tsx`, `app/api/admin/{tv-link,tv-refresh}/route.ts` | Reads `tickets`, `civil_defense_supports`, `monthly_visits`, `inspections`, `execution_*`; code in `app_settings` (`lib/tv-board.ts`, `lib/tv-events.ts`) | Anyone with the code (no session); link management `users.manage` | complete |

### D. Finance

| # | What it does | Entry points | Reads / writes | Who | Status |
|---|---|---|---|---|---|
| D1 | Client claims (invoices `INV-YYYY-n`) against a contract or quote, receipts against claims; paid/remaining derived from receipts; finance overview KPIs and latest transactions; claim letter PDF | `app/finance/page.tsx`, `components/financial-ledger-panel.tsx`, `components/financial-claim-dialog.tsx`, `components/finance-transactions-table.tsx`, `app/api/invoices/**`, `app/api/payments/**`, `app/api/claims/options/route.ts`, `app/print/claim/[id]/page.tsx` | `invoices`, `payments`, reads `documents`, `contract_tracking`, `quote_tracking`, `party_entries` (`lib/ledger.ts`, `lib/finance.ts`, `lib/claim.ts`) | `payments.manage` (view+create), `payments.edit`, `payments.delete` | complete |
| D2 | Purchase/expense tax invoices; supplier identified by VAT number; VAT 15% computed server-side; Excel template/import/export, PDF list | `app/finance/tax-invoices/page.tsx`, `components/tax-invoices.tsx`, `app/api/tax-invoices/**`, `app/print/tax-invoices/page.tsx` | `purchase_invoices`, `suppliers` (`lib/purchase-invoices.ts`, `lib/vat.ts`, `lib/xlsx.ts`) | `purchases.view/create/edit/delete/export` | complete; `/api/suppliers` is **dead** |
| D3 | Employees (salary components), entries (salary accrual, overtime from base ÷ 30 ÷ 8, shift allowance, bonus, deduction, payout), approval of supervisor overtime, month lock, settings, statements PDF/Excel | `app/finance/payroll/page.tsx`, `app/finance/payroll/[id]/page.tsx`, `components/payroll.tsx`, `components/payroll-employee.tsx`, `app/api/payroll/**`, `app/print/payroll/[id]/page.tsx` | `payroll_employees`, `payroll_entries`, `payroll_months`, `app_settings`, reads `civil_defense_supports`, `work_teams` (`lib/payroll.ts`, `lib/payroll-types.ts`, `lib/payroll-export.ts`) | `payroll.view/create/edit/delete/export/approve` | complete |
| D4 | "My salary" (own balance, statement, own custodies) and supervisor "team overtime" (hours only, no money) | `app/my/salary/page.tsx`, `app/my/overtime/page.tsx`, `components/team-overtime.tsx`, `components/my-custodies.tsx`, `app/api/payroll/me/statement/route.ts`, `app/api/payroll/team-overtime/**` | `payroll_*` via `payroll_employees.user_id`; `custodies` via `parties.employee_id` | `payroll.self`, `payroll.overtime` | complete |
| D5 | Running balances with people (owner, broker, employee, partner); custody cash issued and settled with purchase invoices / cash return / salary deduction; transfer a client claim to a person; collections export | `app/finance/accounts/page.tsx`, `app/finance/accounts/[id]/page.tsx`, `components/accounts.tsx`, `components/account-party.tsx`, `components/account-dialogs.tsx`, `app/api/accounts/**`, `app/api/clients/[id]/party/route.ts`, `app/print/accounts/[id]/page.tsx` | `parties`, `party_entries`, `custodies`, writes into `purchase_invoices`, `payroll_entries`, `user_notifications`, `clients.party_id` (`lib/accounts.ts`, `lib/accounts-types.ts`, `lib/accounts-export.ts`) | `accounts.view/create/edit/delete/export` | complete (newest feature, migration `056`) |

### E. Reporting

| # | What it does | Entry points | Reads | Who | Status |
|---|---|---|---|---|---|
| E1 | Home dashboard: greeting + open tasks, visits/inspections/tickets/support cards, financial cards, charts, expiring contracts; detail drill-downs; facility status PDF | `app/dashboard/page.tsx`, `components/dashboard-*.tsx`, `app/api/dashboard/route.ts` | `documents`, `contract_tracking`, `quote_tracking`, `commissions`, `monthly_visits`, `inspections`, `tickets`, `tasks`, `civil_defense_supports` (`lib/dashboard.ts`, `lib/dashboard-details.ts`) | `dashboard.view` + `dashboard.financial/charts/expiring` per section | complete |
| E2 | Filterable PDF reports | `components/report-dialog.tsx`, `app/api/reports/[kind]/route.ts`, `app/print/report/[kind]/page.tsx` | (`lib/reports.ts`, `lib/report-options.ts`) | `reports.view` + the section's own view permission | complete |

### F. Infrastructure features

| # | What | Evidence | Status |
|---|---|---|---|
| F1 | Server launches Chromium, opens `/print/...?t=<HMAC>` with header `x-internal-key`, returns PDF. 9 print pages | `lib/pdf.ts:32-76`, `middleware.ts` (`isInternal`), `app/print/**` | complete |
| F2 | `/api/health` queries DB; used by Docker healthcheck | `app/api/health/route.ts`, `deploy/local/docker-compose.yml:60-65` | complete |
| F3 | install / update (+migrations) / backup / restore / weekly restore-test / status / cleanup / cron | `deploy/local/*.sh` | complete |

---

## 4. Connections

### 4.1 Dependency graph

```mermaid
flowchart LR
  subgraph Sales
    CL[Clients]
    AS[Buildings & Elevators]
    IN[Inspections]
    QT[Quotes]
    CT[Contracts]
    TR[Contract tracking]
    AG[Agents & Commissions]
    CAT[Item library]
    INS[Installation library]
    DIS[Disclaimers]
  end
  subgraph Operations
    VI[Monthly visits]
    EX[Executions]
    TK[Tickets]
    TS[Tasks]
    CD[Civil-defense supports]
    EXT[External contacts]
    ST[Stickers / QR]
    TV[TV board]
    TEAM[Users / Work teams]
  end
  subgraph Finance
    LED[Claims ledger]
    PUR[Tax invoices / Suppliers]
    PAY[Payroll]
    ACC[Accounts & Custodies]
  end
  DASH[Dashboard & Reports]
  NOTI[Notifications]

  IN -- "converted to (contract_root_id / quote_root_id)" --> CT
  IN -- converted to --> QT
  IN -- "agent + commission %" --> AG
  CL -- client_id --> QT & CT & TK & IN & TS & LED
  CL -- party_id --> ACC
  AS -- contract_elevators_link --> CT
  AS --> ST & DIS
  CT -- 1:1 by root_id --> TR
  CT -- commissions.root_id --> AG
  TR -- "active + periodic → generate_monthly_visits()" --> VI
  CT -- "meta.elevatorsCount, location" --> VI
  VI -- "fromVisit: quote from visit" --> QT
  TK -- "fromTicket: quote from ticket" --> QT
  TK -- assigned team / contact --> TEAM & EXT
  CAT -- items --> QT
  INS -- "insert installation" --> QT
  EXT -- supplier prices --> CAT
  QT -- "quote_tracking.contract_root_id" --> CT
  QT -- "approved / executed" --> EX
  EXT -- external_transactions (costs) --> CT
  CT & QT -- "invoices.contract_root_id / quote_root_id" --> LED
  LED -- "transfer claim to person" --> ACC
  ACC -- "custody settled by" --> PUR
  ACC -- "deduct from salary" --> PAY
  CD -- shift allowance --> PAY
  TEAM -- "payroll_employees.user_id" --> PAY
  PAY -- "parties.employee_id" --> ACC
  TEAM -- supervisor overtime --> PAY
  VI & TK & CD & IN & EX --> TV
  TR & QT & AG & VI & IN & TK & TS & CD --> DASH
  TR & QT --> NOTI
  TS & ACC -- user_notifications --> NOTI
```

### 4.2 Data flows (producer → consumer)

| Producer | Data | Consumer | Where |
|---|---|---|---|
| Inspections | `contract_root_id`, `quote_root_id` once converted; agent + commission % | Dashboard "converted", inspection list view | `lib/inspections.ts:105-129`, `db/migrations/009_inspections.sql` |
| Contracts (confirm) | confirmed revision + `contract_tracking` | `generate_monthly_visits()` creates `monthly_visits` rows | `lib/documents.ts:273`, `db/schema.sql:1234-1283` |
| Monthly visit | visit id | New quote draft linked back (`monthly_visits.quote_root_id`) | `lib/documents.ts:113-120,234-236` |
| Ticket | ticket id, client | New quote draft linked back (`tickets.quote_root_id`) | `lib/documents.ts:123-128,226` |
| Quote status `approved`/`executed` | quote root | Executions module | `lib/executions.ts` header |
| Quote | `quote_tracking.contract_root_id` | Contract page lists linked quotes | `lib/quote-tracking.ts` |
| Contract / quote | root id | Claims (`invoices`) and receipts (`payments`) | `lib/ledger.ts` |
| Claim | invoice | Transferred to a person's account (`party_entries`) | `app/api/accounts/transfer/route.ts`, `lib/accounts.ts` |
| Custody | settlement | Creates `purchase_invoices` / `payroll_entries` (deleted with it) | `lib/accounts.ts:345-361` |
| Civil-defense support | shift id | Payroll shift-allowance entry | `lib/payroll.ts:267,407` |
| Asset hierarchy | linked elevators | Stickers, disclaimers, visit checklist serials, ticket elevator picker | `lib/stickers.ts`, `lib/disclaimer.ts`, `lib/visit-types.ts`, `lib/tickets-data.ts` |
| Tasks / accounts | events | `user_notifications` | `lib/tasks.ts`, `lib/accounts.ts:463` |

### 4.3 Shared state and competing sources of truth

| Fact | Version A | Version B | Effect |
|---|---|---|---|
| **How much of a contract is paid** | `contract_tracking.payment_status` + `installments_paid/total`, set by hand (`lib/tracking.ts`), used by the dashboard "outstanding" (`lib/dashboard.ts:62-97`), notifications (`lib/notifications.ts`), archive filters (`lib/archive.ts`) | Sum of receipts in `payments` against `invoices` (`lib/ledger.ts`, `lib/finance.ts:28-47`) | Two different "outstanding" totals. The dashboard uses `subtotal` (before VAT) and assumes equal instalments; `/finance` uses `total` and real receipts. Recording a receipt does not touch `payment_status` (`lib/ledger.ts` never writes `contract_tracking`). |
| **Number of elevators on a contract** | `documents.meta.elevatorsCount` (free number on the form) — drives `monthly_visits.elevators_count` (`db/schema.sql:1274`) | Rows in `contract_elevators_link` (`lib/assets.ts`) — drives stickers, disclaimers, checklist serials | They can differ; `lib/visit-types.ts` already notes serials can be "missing if fewer than the visit count". Ticket form and client profile use registered elevators first, else fall back to document location/count (`lib/tickets-data.ts`, `lib/clients.ts`). |
| **Where a contract is** | `documents.project_location` + `contract_locations` | `buildings` (name + label + map) via links | Same transitional split as above (`lib/visits.ts`, `lib/assets.ts`). |
| **Who a person is** | `users` (login) | `payroll_employees` (optional `user_id`), `parties` (optional `employee_id`), `agents` (no user link), `external_contacts`, `civil_defense_supports.agent` (free text), `tickets.receiver` (now `tickets.receiver_user_id` → `users`, with `receiver` kept as a name snapshot; the hard-coded four names were removed in Issue 6, migration 060) | Name/phone kept in up to 4 places; renaming or offboarding a person is manual in each. |
| **Company identity on PDFs** | `company_settings` row (letterhead, signature, stamp, legal name) | `public/brand/*` files and a hard-coded sticker phone default (`lib/stickers.ts`) — **done (7a/7b)**: all from settings and uploads | No UI writes `company_settings` (only seed `db/schema.sql:192`). |
| **Current revision of a document** | Re-derived in SQL in ≥8 places (6 files), with slightly different ordering (`status='confirmed' desc, revision desc` vs `revision desc`) | e.g. `lib/tickets-data.ts`, `lib/tickets-db.ts`, `lib/inspections.ts:105-106`, `lib/finance.ts` (PIPELINE) | Risk of one screen showing the draft and another the confirmed revision. |

---

## 5. External integrations

| Integration | How | Where | Notes |
|---|---|---|---|
| WhatsApp | `wa.me` deep links only (no API, no webhook). Share-document link pre-filled into a WhatsApp message | `app/api/documents/[id]/share/route.ts`, `components/clients-list.tsx`, `components/team-directory.tsx`, `components/visit-contact-card.tsx`, `components/inspection-execution.tsx`, `components/external-profile-card.tsx`, `lib/phone.ts` | Saudi number normalisation in `lib/phone.ts` |
| Maps | Google Maps search/pin URLs; browser Geolocation to capture visit coordinates (HTTPS only) | `app/documents/[id]/page.tsx`, `lib/geo.ts`, `app/api/visits/[id]/location/route.ts` | Stored as URLs, no Maps API key |
| Phone | `tel:` links | `lib/phone.ts` | — |
| Printing | CUPS `lp` to the office sticker printer through a mounted socket | `lib/printer.ts`, `lib/run-lp.ts`, `CUPS_SERVER`, `STICKER_PRINTER` | Server-side; fails with 503/504 messages if CUPS is missing |
| PDF | Puppeteer/Chromium inside the app container | `lib/pdf.ts`, `Dockerfile` | — |
| Cloudflare Tunnel (optional) | `cloudflared` service under compose profile `tunnel` | `deploy/local/docker-compose.yml:75-77` | `lib/http.ts:5` mentions Cloudflare Access "when enabled" — unclear if enabled |
| Off-site backup (optional) | rclone to `RCLONE_REMOTE` | `deploy/local/backup.sh`, `deploy/local/env.example` | rclone binaries are committed in repo root |
| Supabase | One-time data migration source | `deploy/local/migrate-from-supabase.sh` | — |
| Payments gateway, email, SMS, webhooks | **None found** | — | — |
| File storage | **`lib/storage.ts`** (Issue 8): `STORAGE_DRIVER=postgres` (default, `stored_files`, inside `pg_dump`) or `s3` (R2/S3/MinIO, in-house SigV4). Photos, blacklist evidence, civil-defense proofs and brand assets reference immutable keys; `storage_gc` cleans up deletes, replacements and aborted uploads | `lib/storage.ts`, `lib/storage-s3.ts`, `lib/storage-gc.ts`, `db/migrations/064_storage_unified.sql`, `scripts/storage-copy.ts` | With S3, backups need bucket versioning (backup.sh dumps Postgres only) |

---

## 6. Findings and risks

### 6.1 Security-sensitive spots

| # | Finding | Evidence | Severity |
|---|---|---|---|
| S1 | **Login lockout can be bypassed by spoofing the client IP.** Lockout is keyed on `ip|username`; the IP comes from `cf-connecting-ip` / `x-forwarded-for` request headers. The server is published directly on port 3000 to the office network (`APP_BIND=0.0.0.0`), where any client can set those headers. The TV code module explicitly avoids per-IP limits for exactly this reason. The lock map is also in memory and resets on restart. Same `clientIp()` feeds the `/s/` rate limit. | `lib/auth.ts` (`clientIp`, `loginKey`, `fails` Map ~l.108-130), `app/api/auth/login/route.ts:15`, `deploy/local/env.example` (`APP_BIND`), `lib/tv-board.ts` comment above `tvCodeValid` | Medium |
| S2 | **One secret signs everything.** `PRINT_SECRET` signs session cookies, the Puppeteer internal key, share links and print tokens. A leak lets someone bypass the middleware with `x-internal-key` and read any `/print/*` page (payroll, accounts statements); rotating it logs everyone out and kills all share links at once. Three separate copies of the `secret()` helper behave differently in dev (session falls back to `"dev-only-secret"`, the others throw). | `lib/session-cookie.ts`, `lib/share.ts`, `lib/print-token.ts`, `middleware.ts` | Medium |
| S3 | **Share links are bearer tokens in the URL**, valid 7 days, stateless so they cannot be revoked individually, and sent over WhatsApp. They render any non-draft revision, including superseded ones. | `lib/share.ts`, `app/s/[token]/route.ts` (only `status === "draft"` is refused) | Low–Medium (by design; worth a revoke option) |
| S4 | **Print tokens never expire** and are not bound to a user; print pages check only the token, not the viewer's permissions. Mitigated because tokens are generated server-side for Puppeteer and the middleware still requires a session or internal key — but any logged-in user holding a print URL (e.g. payroll statement) can open it regardless of `payroll.view`. Unclear whether a print URL can ever reach a browser. | `lib/print-token.ts`, `lib/pdf.ts:32-76`, `app/print/payroll/[id]/page.tsx:17` | Low |
| S5 | **TV board code in the query string** (`?k=XXXXXXXX`) exposes client sites/areas and statuses to anyone with the link (browser history, screenshots). Rotation exists. | `lib/tv-board.ts`, `app/api/tv/board/route.ts`, `app/api/tv/events/route.ts` | Low |
| S6 | **"View" permissions grant writes.** `tickets.view` allows creating/editing tickets, `tasks.view` allows creating/editing tasks, `clients.manage` is a single key for view + edit + merge + delete, `payments.manage` covers both seeing and recording claims, and `contracts.view` is enough to send jobs to the physical sticker printer. Intentional per the matrix, but surprising for role design. | `lib/permissions.ts` `MATRIX`, `app/api/tickets/route.ts`, `app/api/tasks/route.ts`, `app/api/contracts/[rootId]/stickers/print/route.ts` | Low (design) |
| S7 | **125 MB of rclone binaries committed** to the repo root (macOS arm64 build + zip). Supply-chain and repo-size concern; not used by the Linux Docker deploy path. | `rclone-current-osx-arm64.zip`, `rclone-v1.75.1-osx-arm64/` | Low |
| S8 | **Fresh install is broken on this branch**: `db/schema.sql` is missing `create table if not exists parties (` before line 1530, so the Docker init (`schema.sql` only) fails. Existing servers are unaffected (they get migration `056`). | `db/schema.sql:1528-1539`, `deploy/local/docker-compose.yml:17` | High for new installs |
| S9 | Cookie/CSRF posture is sound: `httpOnly`, `sameSite=lax`, `secure` behind HTTPS, plus an Origin-host check on mutating API calls. Noted for completeness. | `app/api/auth/login/route.ts:29-30`, `middleware.ts` | — |

### 6.2 Logic inconsistencies between connected features

- **L1 — Paid/outstanding computed two ways** (see §4.3 row 1). The dashboard and notifications will keep saying "unpaid" after receipts are recorded in the ledger, and the two "outstanding" totals use different bases (pre-VAT vs total). `lib/dashboard.ts:62-97` vs `lib/finance.ts:28-47`.
- **L2 — Elevator count/location split** between document fields and the asset hierarchy (see §4.3 rows 2-3). Visits use the document number; stickers/disclaimers use links. `db/schema.sql:1274`, `lib/assets.ts`, `lib/visit-types.ts`.
- **L3 — Commission from inspection to contract.** Inspections store `agent_id` + `commission_percent` (`lib/inspections.ts:44`), contracts keep their own `commissions` row (`lib/documents.ts:52-66`). Unclear whether converting an inspection copies the agent/percent onto the contract.
- **L4 — `schema.sql` drift.** It is the migrations appended over time: `guard_documents` is defined 3 times (`db/schema.sql:142,437,1083`), `guard_children` 3 times, `generate_monthly_visits` twice (`:644,:1234`). Only the last definition wins; one missing line (S8) already broke it.
- **L5 — Session lifetime mismatch**: DB session 7 days sliding (`lib/auth.ts` `SESSION_DAYS`) vs cookie `maxAge` 30 days. Harmless (DB wins) but confusing.
- **L6 — Middleware naming.** `middleware.ts` comment says it is kept for Next 15 compatibility, but `package.json` pins Next 16.3.8, which logs a deprecation warning asking for `proxy.ts`.

### 6.3 Duplicated logic that should be one module

| Duplicate | Places | Suggested single home |
|---|---|---|
| HMAC signing + secret lookup | `lib/session-cookie.ts`, `lib/share.ts`, `lib/print-token.ts` | one `lib/signing.ts` with per-purpose keys derived from the secret |
| "Current revision of a root" SQL | 8 occurrences across `lib/tickets-data.ts`, `lib/tickets-db.ts`, `lib/inspections.ts`, `lib/finance.ts`, `app/s/[token]/route.ts`, others | a SQL view (e.g. `current_documents`) |
| In-memory rate limiters | `lib/auth.ts` (login), `app/s/[token]/route.ts` (share), `lib/tv-board.ts` (fixed delay) | one limiter keyed on a trustworthy identity |
| Statement export (PDF + Excel by date range) | `lib/accounts-export.ts`, `lib/payroll-export.ts`, `app/api/tax-invoices/export/route.ts` | shared export helper |
| Person records | `users`, `payroll_employees`, `parties`, `agents`, `external_contacts`, free-text `receiver`/`agent` | a single people table with roles, or at least FK links |
| Session-user row mapping | `currentUser()` and the local `devUser()` in `lib/auth.ts` | one mapper (only relevant if A6 is committed) |

### 6.4 Dead code, unused endpoints, orphaned pages

| Item | Evidence | Verdict |
|---|---|---|
| `components/logout-button.tsx` | No importer; logout is done by `components/account-actions.tsx` | dead, **removed in Issue 6** |
| `components/ui/calendar.tsx` | **Correction:** imported by `components/date-picker.tsx`, which 9 components use (tax invoices, payroll, accounts, overtime, execution tracker, …) | **live, keep** (the original "no importer" note was wrong) |
| `GET /api/suppliers` | No caller; suppliers are passed as server props to `components/tax-invoices.tsx` | dead, **removed in Issue 6** (`listSuppliers` kept: the tax-invoices page uses it) |
| `POST /api/auth/confirm` | No caller; `components/identity-confirm-dialog.tsx` uses `/api/auth/verify-password` | dead, **removed in Issue 6** (`confirmAdminPassword` kept: 3 other routes use it) |
| `POST /api/admin/seed-installations` | No UI or script calls it | one-off, manual only |
| `app/documents/page.tsx` | Only redirects to `/contracts` or `/quotes` | legacy URL shim |
| `POST /api/admin/redistribute-visits` + button | Meant to run once after import | one-off |
| `POST /api/contracts/import` + modal | Legacy CSV import | one-off |
| Table `data_migrations` | Used only inside SQL to guard one-time data fixes (`db/schema.sql:1111-1125`) | internal, not dead |
| Tables with no app writer | `company_settings` (seed only), `visit_history` (trigger only) | expected |
| Orphaned pages | None. Every page is reachable from the nav (`components/app-shell.tsx:25-59`) or a parent page (`/admin/logs`, `/inspections/calendar`, `/inspections/template`, `/tasks/archive`, `/e/[id]` via QR, `/tv/board` via admin link) | — |
| UI without backend / backend without UI | None found besides the dead endpoints above | — |

### 6.5 Most valuable vs. least used

Usage data is not available in the code (no analytics), so these are inferred from how much other code depends on each feature (§4) and how much logic it holds.

**Five highest-value features**
1. **Contract document engine (B3 + B4)** — every other domain keys off `documents.root_id` and `contract_tracking`.
2. **Monthly preventive visits (C1)** — the recurring maintenance service; feeds dashboard, TV board, quotes.
3. **Quotes → executions (B5 + C2)** — sales pipeline into installation work, with cost/profit.
4. **Claims ledger & finance overview (D1)** — the only real record of money received.
5. **Payroll + accounts/custody (D3 + D5)** — large, recent investment (migrations 050-056), tightly linked to staff.

**Five that look least used (code evidence only)**
1. `/api/suppliers` — no caller (removed in Issue 6).
2. `/api/auth/confirm` — no caller (removed in Issue 6).
3. Installation seed endpoint — no UI.
4. Visit redistribution tool — one-time fix for imported contracts.
5. Legacy CSV contract import — one-time migration path.

### 6.6 Multi-tenant readiness: hard-coded single-company data

| Item | Where | Status |
|---|---|---|
| Ticket receivers (four hard-coded names) | was `lib/tickets.ts:52` | **done in Issue 6**: receivers are active users with `tickets.view` (or admin); fresh installs seed no names |
| Company identity seeded into every install | was `db/schema.sql:191-199` (name, VAT, CR, address, phone, email, signer), plus migration seeds (002 tech signature, 016 civil-defense shifts, 048 Makkah neighbourhoods), `CLAIM_BANK` IBAN, and hard-coded name/phone in ~20 UI, print and WhatsApp strings | **done in Issue 7a**: blank fresh-install row, «بيانات المنشأة» in /admin, 409 guardrails, repo-scan test |
| Brand images (logo, letterhead, signatures, stamp, favicon) | uploads only, served from `/api/brand/<slot>` | **done**: 7b storage + upload slots + neutral icon; 7b-2 deleted `public/brand/*` and the import script, migration 063 clears non-uploaded URLs, repo scan forbids static `/brand/` paths. Images remain in git history (rewrite is a separate decision) |
| Signer named in comments and README | `components/attachment-items.tsx`, `README.md` | **done**: wording is generic; the repo scan forbids the former names, VAT, CR, IBAN, phone and domains |

---

## 7. Open questions for the owner

1. **Which "paid" is true?** Should the manual payment status on a contract be retired in favour of the claims ledger, or kept as a separate commercial label? (§6.2 L1)
2. **Is the building/elevator registry now mandatory?** If yes, `elevatorsCount` on the contract form could be derived from linked elevators. (§6.2 L2)
3. Is the office server reachable directly on port 3000 from outside the LAN, or only through Cloudflare? Is **Cloudflare Access** actually enabled? (`lib/http.ts:5`; affects S1)
4. Who edits **company settings** (letterhead, signature, stamp, legal name)? Today it is SQL only.
5. Should ticket receivers come from the users list instead of the hard-coded four names in `lib/tickets.ts:52`?
6. When an inspection converts to a contract, should its agent and commission % carry over automatically? (§6.2 L3)
7. Should `tickets.view` / `tasks.view` really allow creating and editing, or should there be separate edit keys?
8. Is there a need to revoke a share link before its 7 days are up?
9. Can the rclone binaries be removed from git (and installed on the server instead)?
10. Are the two `node --test` suites run anywhere automatically? There is no CI config in the repo.

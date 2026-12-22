# Tally ledger sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A super-admin-only screen that links TFF clients to Tally debtor ledgers by PAN, flags every difference, and lets a reviewer bring TFF names and groups in line with Tally.

**Architecture:** A read-only snapshot of Tally groups and ledgers is stored in new staging tables. A pure matching module derives every review bucket from those tables plus the clients table, on read. Server actions (super admin only) call a service that writes through a repository and audits each change. The connector gains two read-only ledger fields.

**Tech Stack:** Next.js 14 App Router, TypeScript, Supabase (RLS), Zod, shadcn/ui, Node test runner with tsx. Connector: plain Node 22 ES modules.

**Spec:** `docs/superpowers/specs/2026-11-28-tally-ledger-sync-design.md`

## Global Constraints

- Three layers: actions (`lib/actions/*.ts`) validate and gate, services (`lib/services/*.ts`) hold logic and throw `ServiceError(message, code)`, repositories (`lib/repositories/*.ts`) only touch the database. Actions return `ok(data)` / `fail(message, code)`.
- Super admin means `requireRole(['admin'])` plus `me.is_prime_admin === true`. Never read the role from `user_metadata`.
- New tables get RLS before data; the migration is a dated file in `db/migrations/`, applied by hand with `npm run db:apply-migration <file>`, wrapped in `begin; ... commit;`, safe to run twice. Apply first, then deploy.
- Lists over 1,000 rows use `fetchAll()`; `.in()` lists stay under about 200 ids (`chunkArray`). Every write adds `.select('id')` and checks a row changed.
- Every rename, link, unlink, regroup, archive and ignore calls `writeAudit()` with the old value in `details`.
- Nothing in this plan writes to Tally. Tally is the master for client names and groups.
- UI copy: sentence case, no emojis, no exclamation marks, active voice. Cards `border border-zinc-200 rounded-xl`.
- Do not remove client columns, and do not touch `team_client_assignment` or `primary_owner_id`.
- Commit only when the user asks. Where a task ends with "Checkpoint", run the stated tests and stop; do not commit unless asked.
- Tests: `npm run test:one __tests__/<file>.test.ts`; whole suite `npm run test`. `__tests__/db-smoke.test.ts` fails until the migration is applied; that is expected before Task 9.

## Review Focus

- A snapshot for a different Tally company must be rejected, and must never mark ledgers missing.
- An empty or partial snapshot (zero ledgers, or `complete: false`) must never mark every ledger missing.
- PANs with lower case, spaces or a trailing character must still match (`" abcde1234f "` equals `"ABCDE1234F"`); a malformed PAN counts as no PAN.
- A resolve click on a stale screen (the ledger was renamed again after the page loaded) must be refused, not applied.
- A ledger linked to an archived (soft-deleted) client must show as a problem and must not count the client as synced.

---

### Task 1: Connector 2.1.0, ledger PAN and aliases

Work in `D:\Tools\Tally Bridge\Connector\TallyConnector` (outside the TFF repo; leave `settings.json` alone).

**Files:**
- Modify: `server/tally/requests.js` (`MASTER_FIELDS.ledger`)
- Modify: `server/translator.js` (`translateMaster`, ledger branch)
- Modify: `mock-tally.js` (give mock ledgers an income-tax number and a `LANGUAGENAME.LIST` with two `NAME` values)
- Test: `tests/unit.test.js`, `tests/integration.test.js`
- Modify: `package.json` (2.1.0), `CHANGELOG.md`, `README.md`

**Interfaces:**
- Produces: each ledger record gains `incomeTaxNumber: string | null` (from `INCOMETAXNUMBER`) and `aliases: string[]` (the `NAME` values of the first `NAME.LIST` inside `LANGUAGENAME.LIST`, excluding the first, which is the ledger name). Tally's native method names: `IncomeTaxNumber`, `LanguageName.*`.

- [ ] **Step 1: Write failing tests** in `tests/unit.test.js`: translating a ledger node with `INCOMETAXNUMBER` `AAXFA3229L` and names `["Sample Polymers","AAXFA3229L"]` returns `incomeTaxNumber === 'AAXFA3229L'` and `aliases` deep-equals `['AAXFA3229L']`; a ledger with neither returns `incomeTaxNumber === null` and `aliases` deep-equals `[]`.
- [ ] **Step 2:** Run `npm test` in the connector folder. Expected: the two new tests FAIL.
- [ ] **Step 3:** Add `'IncomeTaxNumber'` and `'LanguageName.*'` to `MASTER_FIELDS.ledger`; implement the two fields in the ledger branch of `translateMaster` using the existing node helpers (`node.child`, `node.val`); extend the mock so the integration test can assert both fields for at least one ledger.
- [ ] **Step 4:** Run `npm test`. Expected: all tests PASS, including the original 16.
- [ ] **Step 5:** Bump version to 2.1.0 and add a changelog entry ("Ledgers now include income-tax number and aliases; read-only").
- [ ] **Step 6 (live check):** Start the connector against the real Tally (`OPEN_BROWSER=0 node server/index.js`), `POST /api/v1/fetch` for `ledgers`, confirm the ledger "Sample Polymers" returns `incomeTaxNumber: "AAXFA3229L"`, then stop the connector. Expected: 973 ledgers returned, about 874 with a non-null `incomeTaxNumber`.

---

### Task 2: Matching module (pure)

**Files:**
- Create: `lib/services/tally-match.ts`
- Test: `__tests__/tally-match.test.ts`

**Interfaces:**
- Produces (all exported from `lib/services/tally-match.ts`):
  - `normalizePan(raw: string | null | undefined): string | null` returns upper-case PAN if it matches `/^[A-Z]{5}[0-9]{4}[A-Z]$/` after trimming and removing spaces, else `null`.
  - `extractPan(incomeTaxNumber: string | null | undefined, aliases: string[]): string | null` prefers `incomeTaxNumber`, else the first alias that normalizes to a PAN.
  - `namesMatch(a: string, b: string): boolean` compares after trimming and collapsing whitespace, case-sensitive otherwise (names must match Tally exactly).
  - Types `LedgerRow { guid: string; name: string; groupName: string | null; pan: string | null; clientId: string | null; isPresent: boolean; ignored: boolean }`, `ClientRow { id: string; name: string; pan: string | null; groupId: string | null; groupName: string | null; notBilledReason: string | null; taskCount: number; isDeleted: boolean }`, `GroupRow { guid: string; name: string; parentName: string | null; isPresent: boolean }`, `ClientGroupRow { id: string; name: string; tallyGroupGuid: string | null }`.
  - `type ReviewTab = 'name_differs' | 'group_differs' | 'ready_to_link' | 'needs_decision' | 'tally_only' | 'no_pan' | 'not_in_tally' | 'ledger_missing' | 'in_sync'`.
  - `interface ReviewRow { tab: ReviewTab; key: string; ledgers: LedgerRow[]; clients: ClientRow[]; detail?: 'no_tasks' | 'has_tasks' | 'ledger_no_pan' | 'client_no_pan' }`.
  - `buildReview(input: { ledgers: LedgerRow[]; clients: ClientRow[]; clientGroups: ClientGroupRow[] }): { rows: ReviewRow[]; counts: Record<ReviewTab, number> }`.
  - `syncedClientIds(input: same as buildReview input): Set<string>` returns clients that have at least one present, non-ignored linked ledger and whose name matches the primary (first linked, by `guid` order) ledger name.

Bucket rules (from the spec): ignored ledgers appear nowhere. A linked ledger whose client is deleted, or whose `isPresent` is false, is `ledger_missing`. A linked pair with differing names is `name_differs`; differing group (ledger `groupName` vs the client's group name) adds a separate `group_differs` row; a pair with neither is one `in_sync` row. Unlinked present ledgers: with no PAN, `no_pan` (detail `ledger_no_pan`); with a PAN shared by two or more unlinked ledgers or matching two or more clients, `needs_decision`; with exactly one matching client by PAN, `ready_to_link`; otherwise `tally_only`. Clients with no linked ledger and not deleted: no valid PAN goes to `no_pan` (detail `client_no_pan`); otherwise `not_in_tally` with detail `no_tasks` when `taskCount === 0` and `notBilledReason === null`, else `has_tasks`. A linked client sharing a PAN with other unlinked ledgers also yields a `needs_decision` row for those ledgers.

- [ ] **Step 1: Write failing tests** in `__tests__/tally-match.test.ts` (`node:test`, `assert/strict`), one test per rule:
  - `normalizePan(' abcde1234f ') === 'ABCDE1234F'`, `normalizePan('ABCDE1234') === null`, `normalizePan(null) === null`.
  - `extractPan` prefers the income-tax number over an alias, falls back to an alias, returns `null` when neither is a PAN.
  - Review focus: a linked pair whose client `isDeleted` is true is `ledger_missing` and `syncedClientIds` excludes that client.
  - Unlinked ledger and client with one shared PAN: one `ready_to_link` row.
  - Two unlinked ledgers with one PAN and one client with that PAN: one `needs_decision` row containing both ledgers and the client.
  - Linked, names equal, groups equal: `in_sync`; names differ: `name_differs`; groups differ: `group_differs`; both differ: one row of each.
  - Client with `taskCount: 0` and no linked ledger: `not_in_tally` / `no_tasks`; with `taskCount: 3`: `has_tasks`; with `notBilledReason: 'new_client'` and no tasks: `has_tasks`.
  - Ledger with no PAN: `no_pan` / `ledger_no_pan`; ledger with PAN matching no client: `tally_only`.
  - `ignored: true` ledger produces no row. `counts` equals the number of rows per tab.
- [ ] **Step 2:** Run `npm run test:one __tests__/tally-match.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement the module with the signatures above. Index ledgers and clients by PAN into maps once; do not scan lists per row.
- [ ] **Step 4:** Run the test file. Expected: all PASS.
- [ ] **Step 5 Checkpoint:** `npm run test` passes except `db-smoke`.

---

### Task 3: Snapshot validation (pure)

**Files:**
- Create: `lib/services/tally-snapshot.ts`
- Test: `__tests__/tally-snapshot.test.ts`

**Interfaces:**
- Consumes: `extractPan` from Task 2.
- Produces:
  - `tallySnapshotSchema` (Zod): `{ company: string (1..200), complete: boolean, groups: { guid: string; name: string; parent: string | null }[] (max 5000), ledgers: { guid: string; name: string; parent: string | null; incomeTaxNumber: string | null; aliases: string[] }[] (max 20000) }`.
  - `type TallySnapshot = z.infer<typeof tallySnapshotSchema>`.
  - `debtorLedgers(snapshot: TallySnapshot): TallySnapshot['ledgers']` keeps only ledgers whose parent chain, walked through `groups`, reaches `Sundry Debtors` (max 12 hops, cycle-safe).
  - `canMarkMissing(snapshot: TallySnapshot, expectedCompany: string | null): { ok: boolean; reason?: string }` is `ok` only when `complete` is true, `company === expectedCompany`, and there is at least one debtor ledger.

- [ ] **Step 1: Write failing tests:** `debtorLedgers` includes a ledger under `Tax Audit Group` whose parent is `Office Clients` whose parent is `Sundry Debtors`, and excludes one under `Sales Accounts`; a group cycle (A under B under A) terminates and excludes. `canMarkMissing` returns not-ok with a reason for each of: wrong company, `complete: false`, zero debtor ledgers, `expectedCompany` null. The schema rejects a ledger with an empty guid.
- [ ] **Step 2:** Run `npm run test:one __tests__/tally-snapshot.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Use a parent map and a visited set.
- [ ] **Step 4:** Run the test file. Expected: PASS.

---

### Task 4: Migration and repository

**Files:**
- Create: `db/migrations/2026-11-28-tally-sync.sql`
- Create: `lib/repositories/tally-sync.ts`
- Modify: `lib/supabase/database.types.ts` (add the new tables and columns by hand, in the file's existing style)
- Modify: `__tests__/db-smoke.test.ts` (add the new tables to its list)

**Interfaces:**
- Produces, in SQL: function `public.current_user_is_prime_admin() returns boolean` (security definer, stable, reads `users_profile.is_prime_admin` for `auth.uid()`); tables `tally_ledgers (guid text primary key, name text not null, group_name text, pan text, aliases text[] not null default '{}', client_id uuid references clients(id), is_present boolean not null default true, ignored boolean not null default false, ignored_reason text, first_seen_at timestamptz not null default now(), last_seen_at timestamptz not null default now())`, `tally_groups (guid text primary key, name text not null, parent_name text, is_present boolean not null default true, last_seen_at timestamptz not null default now())`, `tally_sync_runs (id uuid pk default gen_random_uuid(), performed_by uuid not null, performed_at timestamptz not null default now(), source text not null check (source in ('upload','live')), company text not null, ledger_count int not null, group_count int not null, complete boolean not null)`, `tally_settings (id boolean primary key default true check (id), expected_company text)`; columns `client_groups.tally_group_guid text unique`, `clients.tally_not_billed_reason text check (tally_not_billed_reason in ('new_client','not_billed_yet','dormant','other'))`. RLS on all four new tables: select, insert, update, delete only `to authenticated using (public.current_user_is_prime_admin())`; `revoke all ... from anon, public`; `grant all ... to service_role`. Indexes on `tally_ledgers(pan)` and `tally_ledgers(client_id)`.
- Produces, in TypeScript (`lib/repositories/tally-sync.ts`, `import 'server-only'`, uses the server client): `listLedgers(): Promise<LedgerDbRow[]>` and `listGroups()` (both via `fetchAll`), `upsertLedgers(rows)` and `upsertGroups(rows)` (chunks of 500), `markMissing(seenGuids: string[])` (sets `is_present = false` for every ledger not in the list), `recordRun(run)`, `getExpectedCompany(): Promise<string | null>`, `setExpectedCompany(name: string)`, `listClientsForReview(): Promise<ClientRow[]>` (clients with group name and non-deleted task counts, via `fetchAll`; task counts with `.in()` chunks under 200), `listClientGroups(): Promise<ClientGroupRow[]>`, `setLedgerClient(guid: string, clientId: string | null)`, `setLedgerIgnored(guid: string, ignored: boolean, reason: string | null)`, `renameClient(id: string, name: string)`, `setClientGroup(id: string, groupId: string | null)`, `createClientFromLedger(input: { name: string; pan: string | null; groupId: string | null }): Promise<string>`, `archiveClients(ids: string[], by: string)` (sets `is_deleted`, `deleted_at`, `deleted_by`), `setNotBilledReason(id: string, reason: string | null)`, `upsertClientGroup(input: { id?: string; name: string; tallyGroupGuid: string }): Promise<string>`. Every write uses `.select('id')` and throws if no row came back.

- [ ] **Step 1:** Write the migration (header comment, `begin; ... commit;`, `create table if not exists`, `drop policy if exists` before `create policy`, `alter table ... add column if not exists`).
- [ ] **Step 2:** Add the four tables to the table list in `__tests__/db-smoke.test.ts` and run it. Expected: FAIL for the new tables (migration not applied).
- [ ] **Step 3:** Implement the repository and update `database.types.ts`.
- [ ] **Step 4:** Run `npx tsc --noEmit`. Expected: no new type errors.
- [ ] **Step 5 Checkpoint:** Do not apply the migration. Task 9 applies it after the user approves.

---

### Task 5: Service

**Files:**
- Create: `lib/services/tally-sync-service.ts`
- Test: `__tests__/tally-sync-service.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 3, 4. Tests mock the repository module and `writeAudit` (follow how existing service tests mock repositories).
- Produces (all take `actor: { id: string; is_prime_admin?: boolean }` first, and call `assertSuperAdmin(actor)` which throws `ServiceError('Only a super admin can do this', 'FORBIDDEN')`):
  - `ingestSnapshot(actor, snapshot: TallySnapshot, source: 'upload' | 'live'): Promise<{ ledgers: number; groups: number; markedMissing: number; missingSkippedReason?: string }>`: validates, keeps `debtorLedgers`, stores PAN via `extractPan`, upserts groups and ledgers, marks missing only when `canMarkMissing` is ok, records a run. When no expected company is set, the first complete snapshot's company is saved as expected.
  - `loadReview(actor): Promise<{ rows: ReviewRow[]; counts: Record<ReviewTab, number>; lastRun: { performedAt: string; company: string } | null }>`.
  - `acceptName(actor, input: { clientId: string; ledgerGuid: string; expectedTallyName: string })`: loads the ledger; throws `ServiceError('Tally name changed since this page loaded', 'STALE')` when its name differs from `expectedTallyName`; renames the client to the ledger name; audits `tally.rename_client` with old and new name.
  - `acceptGroup(actor, input: { clientId: string; ledgerGuid: string; expectedGroupName: string })`: same stale rule; finds the `client_groups` row with the ledger's group guid or creates/renames one (`upsertClientGroup`), sets the client's group; audits `tally.regroup_client`.
  - `linkLedger(actor, { clientId, ledgerGuid })` and `unlinkLedger(actor, { ledgerGuid })`: audit `tally.link` / `tally.unlink`; linking to a deleted client throws `ServiceError('Client is archived', 'ARCHIVED')`.
  - `createClientFromLedger(actor, { ledgerGuid })`: creates a client named exactly as the ledger with its PAN and group, links it, audits `tally.create_client`.
  - `archiveClients(actor, { clientIds: string[] })`: only clients whose current review row is `not_in_tally` / `no_tasks`; others throw `ServiceError('Client has tasks or a reason', 'NOT_ARCHIVABLE')`; audits `tally.archive_client` per client.
  - `setNotBilledReason(actor, { clientId, reason })`, `ignoreLedger(actor, { ledgerGuid, reason })`, `previewAcceptAllNames(actor): Promise<{ clientId: string; ledgerGuid: string; oldName: string; newName: string }[]>`, and `acceptAllNames(actor, items: { clientId; ledgerGuid; expectedTallyName }[])` (runs `acceptName` per item and returns `{ done: number; failed: { clientId: string; message: string }[] }`).

- [ ] **Step 1: Write failing tests** for: `ingestSnapshot` with a wrong company does not call `markMissing` and returns `missingSkippedReason`; with `complete: false` the same; with a complete matching snapshot, calls `markMissing` with the seen guids; an actor without `is_prime_admin` gets `FORBIDDEN` from every exported function; `acceptName` throws `STALE` when the stored ledger name differs from `expectedTallyName` and does not call `renameClient`; `acceptName` success calls `renameClient` once and `writeAudit` once with `details.old` and `details.new`; `linkLedger` to an archived client throws `ARCHIVED`; `archiveClients` rejects a client that has tasks and archives none of the batch (check all, then write).
- [ ] **Step 2:** Run `npm run test:one __tests__/tally-sync-service.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Keep each function short; share one `getLedgerOrThrow(guid)` helper.
- [ ] **Step 4:** Run the test file. Expected: PASS.

---

### Task 6: Server actions

**Files:**
- Create: `lib/actions/tally-sync.ts`
- Test: `__tests__/tally-sync-action-guards.test.ts`

**Interfaces:**
- Consumes: Task 5 service, `tallySnapshotSchema`.
- Produces `'use server'` actions, each starting with `const me = await requireRole(['admin'])`, validating input with Zod, calling the service, then `revalidatePath('/admin/tally-sync')` and, for client-changing actions, `revalidatePath('/admin/clients')`; all return `ActionResult`. Names: `uploadTallySnapshotAction(input: unknown)`, `syncTallySnapshotAction(input: unknown)` (same service call, source `'live'`), `acceptNameAction`, `acceptGroupAction`, `linkLedgerAction`, `unlinkLedgerAction`, `createClientFromLedgerAction`, `archiveClientsAction`, `setNotBilledReasonAction`, `ignoreLedgerAction`, `previewAcceptAllNamesAction`, `acceptAllNamesAction`.

- [ ] **Step 1: Write failing tests** in the style of `__tests__/task-action-guards.test.ts` (source-level guards): every exported function in `lib/actions/tally-sync.ts` calls `requireRole(['admin'])` before any other await, never imports `service-role`, and wraps service errors into `fail(...)`.
- [ ] **Step 2:** Run `npm run test:one __tests__/tally-sync-action-guards.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the actions. Convert `ServiceError` to `fail(e.message, e.code)`; unknown errors become `fail('Something went wrong', 'UNKNOWN')`.
- [ ] **Step 4:** Run the test file. Expected: PASS.

---

### Task 7: The review screen

**Files:**
- Create: `app/admin/tally-sync/page.tsx` (server component: `requireRole(['admin'])`, then `notFound()` unless `is_prime_admin`; loads `loadReview`)
- Create: `components/tally/TallySyncScreen.tsx` (client: tabs, header, actions)
- Create: `components/tally/ReviewTable.tsx`, `components/tally/BulkPreviewDialog.tsx`, `components/tally/SnapshotUpload.tsx`
- Modify: `app/admin/layout.tsx` (nav item "Tally sync", icon `refresh-cw` if supported by the layout's icon list, section `Admin`, shown only when `is_prime_admin`; badge shows the sum of counts excluding `in_sync`)
- Test: `__tests__/tally-sync-ui-guards.test.ts`

**Interfaces:**
- Consumes: `loadReview` result and the Task 6 actions.
- Produces: tabs in this order, each with its count: Name differs, Group differs, Ready to link, Needs a decision, Tally only, No PAN, Not in Tally, Ledger missing, In sync. Each row shows TFF name, Tally name, PAN, TFF group, Tally group, with row actions per tab:
  - Name differs: Accept Tally name. Group differs: Accept Tally group.
  - Ready to link: Link. Needs a decision: Link all to this client, Create client for this ledger, Ignore ledger (reviewer chooses per ledger).
  - Tally only: Create client, Link to a client (client search combobox, reuse `components/clients/client-search-combobox.tsx`), Ignore.
  - No PAN: Link to a client, Ignore ledger; client rows link to the client's edit page.
  - Not in Tally: set reason (select from the four reasons), Archive (no-tasks rows, multi-select with confirmation dialog listing names).
  - Ledger missing: Link to a client, Unlink.
  - Bulk "Accept all names" opens `BulkPreviewDialog` listing old and new names before confirming. The header has "Upload snapshot" (file input that reads connector JSON, builds a `TallySnapshot`, calls `uploadTallySnapshotAction`) and the last sync time.
  - Every action passes the values the user saw (`expectedTallyName`, `expectedGroupName`); a `STALE` result shows a toast "Tally changed since this page loaded. Refresh and review again." and reloads.

- [ ] **Step 1: Write failing tests** `__tests__/tally-sync-ui-guards.test.ts` (source-level, like `ui-guards.test.ts`): `app/admin/tally-sync/page.tsx` references `is_prime_admin` and `notFound`; the components contain no emoji and no `!` inside user-facing string literals; the bulk accept path opens the preview dialog (the string `BulkPreviewDialog` appears in `TallySyncScreen.tsx`).
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement the page and components with existing shadcn `Tabs`, `Table`, `Button`, `Dialog`, `Badge`, `Select`. The snapshot builder reads the connector's two responses: `{ data: groups }` and `{ data: ledgers }` saved as one JSON file with keys `company`, `groups`, `ledgers` (document this file shape in the upload dialog text, and make the connector's `/fetch` output usable by a tiny helper in `SnapshotUpload.tsx` that sets `complete: true` only when the file says so).
- [ ] **Step 4:** Run the UI guard test and `npm run lint`. Expected: PASS, no new lint errors.
- [ ] **Step 5:** Start `npm run dev`, sign in as a super admin and as a normal admin, confirm the screen shows only for the first (the second gets a 404), with empty tables the page renders all tabs at zero and no console errors.

---

### Task 8: "Synced with Tally" on the clients page

**Files:**
- Modify: `lib/repositories/clients.ts` (a function `listSyncedClientIds(): Promise<Set<string>>` that reuses `syncedClientIds` from Task 2)
- Modify: `app/admin/clients/page.tsx`, `components/clients/clients-table-client.tsx`
- Test: `__tests__/tally-clients-marker.test.ts`

**Interfaces:**
- Consumes: `syncedClientIds`.
- Produces: a "Tally" column on the admin clients table showing "Synced" or nothing, a filter "Synced with Tally / Not synced", and a one-line summary above the table ("1,0xx of 1,1xx clients synced with Tally") shown only when a snapshot exists. The data is read through the repository so team users, who cannot read the staging tables under RLS, see no marker: the function returns an empty set for a non-super-admin without throwing.

- [ ] **Step 1: Write failing tests:** `syncedClientIds` is covered in Task 2; here test the pure summary helper `formatSyncSummary(synced: number, total: number): string` returns `'1 of 3 clients synced with Tally'` and `'All 3 clients synced with Tally'` when equal.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement the helper, the repository function and the UI changes.
- [ ] **Step 4:** Run the test; open `/admin/clients` as admin and super admin and confirm the column and summary appear only for the super admin.

---

### Task 9: First real run (needs the user's go-ahead for each part)

**Files:** none (operations).

- [ ] **Step 1:** Ask the user to approve applying `db/migrations/2026-11-28-tally-sync.sql`. After a yes: `npm run db:apply-migration db/migrations/2026-11-28-tally-sync.sql`. Expected: success, and `npm run test:one __tests__/db-smoke.test.ts` passes.
- [ ] **Step 2:** With the connector running against Tally, save a snapshot file (`company`, `complete: true`, `groups`, `ledgers`) to the scratchpad. Do not print client data into chat.
- [ ] **Step 3:** In a throwaway read-only script, run the snapshot through `tallySnapshotSchema`, `debtorLedgers` and `buildReview` against the current clients (no writes) and report the bucket counts. Expected to be close to the earlier probe: about 802 linkable by PAN, about 70 Tally only, about 360 not in Tally.
- [ ] **Step 4:** Ask the user to review the dry-run counts. Only then upload the snapshot through the screen as the super admin. The user does the reviewing and resolving.
- [ ] **Step 5:** Delete the scratchpad snapshot and probe files.

---

### Task 10: "Sync now" from the browser (separate go/no-go)

**Files:**
- Modify: `next.config.js` (add `http://127.0.0.1:4318` to `connect-src`)
- Modify: connector `settings.json` / `settings.example.json` (`https://portal.fiscalfulcrum.in` in `allowedOrigins`)
- Modify: connector `server/app.js` only if Chrome requires Private Network Access preflight headers
- Create: `components/tally/SyncNowButton.tsx`
- Test: extend `__tests__/tally-sync-ui-guards.test.ts`

**Interfaces:**
- Produces: `SyncNowButton` that calls the connector's `GET /api/v1/companies`, `POST /api/v1/fetch` for `groups` and `ledgers`, assembles a `TallySnapshot` (`complete: true` only when the connector's report shows `countMatch !== false` and no error line), and calls `syncTallySnapshotAction`.

- [ ] **Step 1:** Ask the user whether to proceed. If the browser call is blocked by Chrome after the three changes, stop and report; the upload route stays the supported path.
- [ ] **Step 2:** Write a guard test that `next.config.js` `connect-src` contains `http://127.0.0.1:4318` and that `SyncNowButton.tsx` never sends client data anywhere except the server action.
- [ ] **Step 3:** Implement, then verify in the browser pane from a local dev build (`http://localhost:3000` is already in the connector's allowed origins) before touching production origins.
- [ ] **Step 4:** After deploying, verify once from `portal.fiscalfulcrum.in` on the Tally PC.

# Tally ledger sync and review screen: design

Status: draft for approval. Nothing is built yet.
Scope: phase 1 of connecting TFF to Tally (clients, groups and names only).

## Intent and why

The firm bills in Tally, not in TFF's billing module, because there are too many tasks and invoices. To follow up on payments and, later, create bills from tasks, TFF must know which Tally ledger is which TFF client. Today the two lists are unaligned: 1,187 TFF clients and 896 Tally debtor ledgers, with different naming ("Kumar. K" in TFF, "Kumar K_Velan Store" in Tally).

Tally is the master for client names and groups. TFF follows it. When a name or group differs, TFF flags it, a super admin resolves it, and the resolution always changes TFF, never Tally.

## What the data showed (read-only probe, 28 Nov 2026)

- 875 of 896 Tally debtor ledgers carry a valid PAN, in the income-tax-number field and as the second alias. They agree on 859 of 860 where both exist.
- 802 PANs exist in both systems. 70 Tally PANs are not in TFF. 360 TFF PANs are not in Tally, and 327 of those clients have no tasks.
- Names agree on only 131 of the 802 matched pairs. PAN is the reliable key, not name.
- 6 Tally ledgers share 3 PANs. TFF has no duplicate PANs.
- Tally debtor groups are nested (for example "Tax Audit Group" under "Office Clients"). Ledgers sit under groups such as "Office Clients" and "Consultant - Murugesan".
- Every TFF client is `lifecycle_stage = lead`, so that field says nothing about activity.

## Goals

1. A dedicated screen for a super admin to review every difference between Tally and TFF, for the one-time clean-up and for every later change.
2. Link each TFF client to its Tally ledger(s) by PAN, with a manual override.
3. Bring TFF client names and groups in line with Tally, one reviewed action at a time or in a previewed bulk action.
4. Show "Synced with Tally" on the clients page, so staff can see which clients are linked and have matching names.
5. Keep the link working over time: every later sync re-checks and flags new, renamed, moved or missing ledgers.

## Non-goals

- No writing to Tally in this phase (no renames, no vouchers).
- No balances, invoices or follow-ups yet. The staging tables are designed so they can be added later.
- No removal of unused client columns in this change. That is a separate, later migration.
- No hard-deleting of clients. Archiving uses the existing soft delete.

## Anti-goals

- TFF never renames, archives or regroups a client without a recorded human decision.
- The screen is never visible to, or usable by, anyone except a super admin.
- A partial or wrong-company snapshot must never mark ledgers as missing.

## Constraints

- Follow AGENTS.md: actions call services, services call repositories, Zod at the action boundary, `ActionResult` returns, RLS on every new table, a dated migration in `db/migrations/` applied by hand (apply before deploy), `fetchAll`/`chunkArray` for lists over 1,000 rows, and `select('id')` on writes to check rows changed.
- Super admin means `is_prime_admin`. Use the same gate as `lib/auth/capability-grant.ts`.
- The connector is read-only and runs only on the Tally PC. TFF's server cannot reach it.
- Every rename, link, unlink, archive and regroup is written to `global_audit_log` with the old value, so it can be undone by hand.

## Approaches considered

- **A. Staging tables inside TFF (chosen).** A sync stores Tally groups and ledgers in tables. TFF compares them against clients. It supports Tally-only ledgers, a client with several ledgers, and later balances and invoices.
- B. Link columns on `clients` only. Simpler, but it cannot show Tally-only ledgers or multi-ledger clients.
- C. One-off script with no screen. Fastest, but nothing flags later changes, which is a core requirement.

## Design

### Data

New tables (RLS: super admin only for read and write; services use the user's session, not the service role):

- `tally_ledgers`: `guid` (unique, Tally's stable id), `name`, `group_name`, `pan` (normalized upper case, null if none), `aliases` (text array), `client_id` (nullable, FK), `is_present` (false when absent from a complete snapshot), `first_seen_at`, `last_seen_at`, `ignored` and `ignored_reason`.
- `tally_groups`: `guid`, `name`, `parent_name`, `is_present`, `last_seen_at`.
- `tally_sync_runs`: who, when, source (file or live), Tally company name, counts, complete flag.
- `tally_settings` (single row): the expected Tally company name. A snapshot for a different company is rejected.

Changes to existing tables:

- `client_groups`: add `tally_group_guid`.
- `clients`: add `tally_not_billed_reason` (null, or one of `new_client`, `not_billed_yet`, `dormant`, `other`), for clients that are legitimately not in Tally.

"Synced with Tally" is derived, not stored: a client is synced when it has at least one present linked ledger and its name matches the primary linked ledger.

### Matching rules (pure service, unit tested)

Scope: ledgers in the Sundry Debtors tree, including consultant groups. PAN source: the income-tax-number field first, then any alias that looks like a PAN.

Each ledger or client lands in exactly one bucket:

1. **In sync:** linked, name and group match.
2. **Name differs / group differs:** linked, but TFF should follow Tally.
3. **Ready to link:** exactly one ledger and one client share a PAN, not yet linked (suggested; the reviewer confirms, with bulk confirm).
4. **Needs a decision:** several ledgers share one PAN, or the PAN matches several clients. The reviewer chooses per case: link all ledgers to the one client, create a client for the extra ledger, or ignore a ledger.
5. **Tally only:** a ledger with a PAN that matches no client. Actions: create client from ledger (name, PAN, state, group prefilled), link manually, or ignore.
6. **No PAN:** a ledger, or a client, without a valid PAN. Actions: link manually, edit the PAN in TFF, or ignore.
7. **Not in Tally:** a client with no ledger. Split into "no tasks" (archive candidates, bulk archive after confirmation) and "has tasks" (reviewer sets a reason such as new client or not billed yet, or links manually).
8. **Ledger missing:** a linked ledger no longer in a complete snapshot (renamed outside the group tree, deleted or moved). The reviewer relinks or unlinks.

Flags are computed when the screen loads from the tables, so they are never stale.

### The screen

`/admin/tally-sync`, visible only to a super admin, with a count badge in the admin navigation when anything needs review. A header shows the last sync time and the buttons "Sync now" and "Upload snapshot". Tabs show a count each: Name differs, Group differs, Ready to link, Needs a decision, Tally only, No PAN, Not in Tally, Ledger missing, In sync. Each row shows the TFF name, the Tally name, PAN, and group on both sides. Bulk actions always open a preview ("142 clients will be renamed, with old and new names") before applying. Accepting a name takes Tally's name into TFF. There is no action that changes Tally.

Groups: each Tally group maps to a TFF `client_groups` row via `tally_group_guid`. Resolving a group difference renames or creates the TFF group (immediate parent group only; TFF groups stay flat). Moving a client follows the linked ledger's group.

### Getting the data in

One server action, `ingestTallySnapshot`, validates a trimmed payload (groups and ledgers: guid, name, group, PAN, aliases, company name) and upserts by GUID. It marks ledgers missing only when the snapshot is complete and for the expected company. Two feeds use it:

1. **Upload snapshot** (works first, no browser changes): a file from the connector.
2. **Sync now:** the page calls the connector on the Tally PC from the browser. This needs the portal origin added to the connector's `allowedOrigins`, `http://127.0.0.1:4318` added to `connect-src` in `next.config.js`, and a live check that Chrome allows an HTTPS site to call loopback (the connector sends no Private Network Access headers today). If this fails, upload stays the route and a small push agent is the fallback.

### Connector change (version 2.1.0)

Add the income-tax-number field and the `LanguageName` aliases to the ledger fetch and translation, with unit and mock-server tests. The change is read-only.

### What is left to the builder

- Exact table and column names, migration file name, RLS policy text.
- Name normalization used for the "name matches" test (trim, collapse spaces).
- Pagination and bulk-action chunk sizes.
- Component structure, using existing shadcn patterns and the repository's sentence-case, no-emoji copy rules.

## Calls I made (for review)

- PAN comes from the income-tax-number field first, then aliases.
- Groups map to one TFF level (immediate parent), not a tree.
- Clients that are legitimately absent from Tally use a small fixed list of reasons.
- Flags are derived on read, not stored.
- A wrong-company or partial snapshot is rejected for missing-ledger logic.
- Removing unused client columns happens later, separately. `team_client_assignment` (which scopes team access) and `primary_owner_id` (used by DSC alerts) are not touched.

## Testing

Unit tests for the matching service (every bucket, shared PANs, no PAN, nested groups), the snapshot validator and the missing-ledger guard. A dry-run on a staging copy of the data before the first real run. Manual check of the super-admin-only gate.

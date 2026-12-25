# Billing sheet (stages 0 and 1): build plan

> Built natively in one session (superpowers:executing-plans). Steps are ticked as they are finished and checked.

**Goal:** an Excel-like sheet for outstanding bills, with the firm's own columns and views, that cannot affect the Tally sync.

**Architecture:** a generic grid (`components/sheet`) over pure rules (`lib/services/sheet`). A billing layer builds rows from the existing loader plus a separate loader for custom values, and saves one bill at a time through one database function.

**Tech stack:** Next.js 16, React 19, Supabase, Zod 4, `@tanstack/react-virtual`, `node:test`. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-25-flexible-portal-design.md`

## Global constraints

- Files the sync imports are not edited. Nothing but the sync writes `tally_*` tables.
- Migration `db/migrations/2026-12-30-billing-sheet.sql` is proved with a rolled-back run. It is applied to the live database only with the owner's OK, outside 10:30, 13:30 and 16:30.
- Until it is applied, every current page works as before and the sheet says what is missing.
- Save: at most 50 bills a call. Paste: at most 500 rows. Values at most 500 characters.
- Sentence case, no emoji, no exclamation marks. Actions, then services, then repositories.

## Review focus

1. Pasting Excel text such as `₹1,25,000.00`, `05-01-2027` or a quoted cell with a line break: read correctly, day first.
2. Two people editing the same bill: the second is told, nothing is overwritten.
3. Sorted, filtered or grouped rows while pasting: values land on the rows on screen, never on hidden ones or headings.
4. A letter typed in a cell must not set off a page-wide shortcut.
5. A bill cleared by a sync while the sheet is open: the edit is refused in plain words and other bills still save.

## Tasks

- [x] **0. Tally safety.** `__tests__/tally-safety.test.ts`, `__tests__/tally-replay.test.ts`: only the two sync files write; the import tree equals an approved list; core files match pinned fingerprints; no migration after 2026-12-29 alters a `tally_*` table; snapshots give fixed results.
- [x] **1. Database.** The migration: `bill` scope and formula on `tracker_columns`, `bill_values`, `bill_value_history` (written by a trigger), `save_bill_row(...)`, billing scope and starting view on `saved_views`. Checks added to `scripts/verify-collections-access.ts`, tables to `PENDING_MIGRATIONS`.
- [x] **2. Sheet rules.** `lib/services/sheet/{cells,clipboard,formula,arrange}.ts` with tests.
- [x] **3. Billing rules and saving.** `lib/services/billing-sheet.ts` (columns, rows, `planRowEdit`), `billing-sheet-service.ts` (save, undo), repository, actions, with tests.
- [x] **4. Screen.** `components/sheet/sheet-grid.tsx`, `components/billing/sheet/*`, `/admin|team/billing/sheet`, navigation, history on the bill panel.
- [x] **5. Checks.** Tests, types, lint, build, rolled-back database run, browser check on made-up bills, notes in `AGENTS.md`.
- [ ] **6. After the migration is applied.** Open the real `/admin|team/billing/sheet` signed in: real rows, saving, undo, Excel import and export, saved views, own columns, and the bill panel.

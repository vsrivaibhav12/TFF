<!-- AGENTS.md — The Fiscal Fulcrum Portal -->
# AGENTS.md — The Fiscal Fulcrum Portal

> This file is written for AI coding agents. It assumes you know nothing about the project. Read this first before modifying any code.

---

## Project Overview

**The Fiscal Fulcrum (TFF)** is a single-tenant operations portal for an Indian CA/CS practice based in Coimbatore. It is **not** a multi-tenant SaaS — it serves one firm and that firm's clients.

The portal is used by firm staff only:
- **admin** — firm owners; full access and every capability implicitly.
- **team** — staff members; access scoped by client assignment + capability grants.

The `client` role was removed (database constraint is admin/team only; the client portal, BizLens, vCFO, notices, hearings, queries, payroll, GST/TDS/IT filings, tax projections, insights and saved views were removed in Nov 2026 because they were never used; restore from git history if needed).

Key functional modules: client management, task engine (with checklists), compliance calendar, document vault, credentials vault, DSC tracker, attendance/leave/approvals, work-done tracking, billing entities, reports, unified inbox, Tally sync (super admin) and Billing (outstanding bills by client, group and bill, bill tracking, part payments, follow-ups, analytics, unbilled work).

Production target: `https://www.fiscalfulcrum.in` (the address without `www` redirects to it, so programs must use the `www` one; the portal is served from the main domain at `/login`, `/admin` and `/team`; a `portal.` subdomain is not set up and does not resolve) deployed on Vercel (function region `icn1`, next to the Supabase database in ap-northeast-2).

---

## Technology Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack), React 19, TypeScript |
| Styling | Tailwind CSS 3 |
| UI Components | shadcn/ui (Radix UI primitives) |
| Icons | Lucide React |
| Font | Inter (via `next/font/google`) |
| Backend / Auth / DB | Supabase (Postgres + Auth + Storage + RLS) |
| Validation | Zod 4 |
| Forms | React Hook Form + `@hookform/resolvers` |
| Email | Resend |
| Charts | Plain SVG (`components/collections/TrendChart.tsx`), no chart library |
| Tables | Plain tables; `@tanstack/react-virtual` for the sheet |
| Drag-and-drop | `@dnd-kit/*` |
| Toast | Sonner |
| Test Runner | Node.js native test runner (`node:test`) with `tsx` |

ESLint 9 is configured via `eslint.config.mjs` extending `eslint-config-next/core-web-vitals`. `next build` no longer lints, so run `npm run lint` yourself. No Prettier configuration is present.

---

## Project Structure

```
/app                 # Next.js App Router
  /(marketing)       # Public marketing pages: /, /about, /cbam, /compliance, /contact,
                     # /insights, /pricing, /process-controls, /virtual-cfo
  /account           # Self-service pages (notifications preferences, etc.)
  /admin             # Admin panel (role-gated, full nav)
  /api               # API routes (cron, cmdk search, notifications, services, etc.)
    /cron            # Vercel Cron endpoints
  /legal             # Static legal pages (privacy, terms, SLA, engagement)
  /login             # Sign-in page (+ forgot password)
  /team              # Team workspace (role-gated, desktop-first)
  globals.css        # Tailwind directives + CSS variables
  layout.tsx         # Root layout (Inter font, Sonner Toaster, SWR + Dock providers)
  page.tsx           # Role-based redirect hub or marketing home

/components          # React components by domain
  /billing           # Billing and invoice components
  /clients           # Client forms, tables, hover cards
  /credentials       # Credentials vault UI
  /dashboard         # Admin/team dashboard widgets
  /dsc               # DSC tracker
  /list              # The shared list: every table that is only read or acted on row by row
  /inbox             # Unified inbox components
  /motion            # Framer Motion wrappers
  /operations        # Work done lists and filters
  /registers         # Lists the firm makes itself
  /reports           # Report pages
  /rules             # Rules: when, if, then
  /services          # Service catalogue
  /sheet             # The shared spreadsheet screen
  /settings          # Settings forms
  /shell             # AppShell, command palette, notifications bell, dock, mobile nav
  /site              # Marketing site components
  /sophistication    # Bulk actions, filter bar, empty states, back button
  /tasks             # Task dialogs, steps panel, work-done panel
  /team              # Team-specific components
  /ui                # shadcn/ui primitives (Button, Card, Dialog, etc.)

/lib                 # All server-side logic lives here
  /actions           # Server Actions — thin wrappers over services
  /auth              # Auth helpers (requireRole, requireCapability, nav gating)
  /crypto            # AES-256-GCM encrypt/decrypt for credentials vault
  /email             # Resend client and send helpers
  /hooks             # Shared React hooks (auto-save, cmdk, keyboard shortcuts, etc.)
  /repositories      # DB access only — no business logic
  /services          # Business logic — testable, no HTTP
  /state             # Global React context state (dock, recent items)
  /supabase          # Supabase clients (server, service-role, middleware)
  /validation        # Zod schemas
  /utils.ts          # cn() helper, INR currency formatter, IST date helpers

/db                  # See db/README.md
  /baseline            # Full schema, generated from the live database
  /migrations          # Dated changes since the baseline
  /archive             # Older schema, RLS and migration files, history only

/scripts             # TypeScript one-off scripts (seed, schema apply, migrations, RLS tests)


/memory              # Design docs and architecture decisions
  DESIGN_SYSTEM.md
  DPDP_AND_SECURITY.md
  NEXTJS_BACKEND_ARCHITECTURE.md
  GO_FORWARD_PLAN.md
  PRD.md
  archive/                     # Superseded audits, plans and notes (history only)

/__tests__           # Unit tests (Node native test runner)
```

---

## Build & Development Commands

All commands run from the project root.

```bash
# Install dependencies
npm install

# Dev server (Next.js on port 3000, listens 0.0.0.0)
npm run dev

# Production build
npm run build

# Start production server
npm run start

# Lint
npm run lint


# Database scripts (all use tsx + dotenv)
npm run db:seed                      # Seed demo data
npm run db:seed-rollback             # Remove seeded demo data
npm run db:rls-test                  # Run RLS tests
npm run db:create-buckets            # Create Supabase Storage buckets
npm run db:seed-super-admins         # Seed super admin users
npm run db:apply-baseline            # Build a new database from the baseline schema
npm run db:apply-migration           # Apply a specific migration file

# Code checks
npm run verify:links                 # Every internal link points at a page that exists
npm run security:verify-route-gating # Admin pages are for admins only
```

### Test commands

```bash
# Run all tests
npm run test

# Watch mode
npm run test:watch

# Run a single test file
npm run test:one __tests__/periods.test.ts
```


---

## Code Style & Conventions

### Three-Layer Architecture (non-negotiable)

1. **Actions** (`lib/actions/*.ts`) — Server Actions. Gate on `requireRole` + `requireCapability`, validate with Zod, call services, return `ActionResult`.
2. **Services** (`lib/services/*.ts`) — Business logic. Take typed inputs, return typed outputs. No HTTP, no `revalidatePath`.
3. **Repositories** (`lib/repositories/*.ts`) — DB access only. Just CRUD against Supabase. No logic.

**Rules:**
- Actions never touch the database directly.
- Services never touch HTTP.
- Repositories never contain logic.

### Server Action Pattern

```ts
'use server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import * as someService from '@/lib/services/some-service';
import { ok, fail, type ActionResult } from '@/lib/actions/result';

export async function doSomething(input: SomeInput): Promise<ActionResult<SomeOutput>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'some.capability');
  // validate, call service, revalidatePath, return ok/fail
}
```

### Standard Return Shape

Every Server Action returns one of:
```ts
{ success: true; data: T }
{ success: false; error: string; code?: string }
```

Use `ok(data)` and `fail(message, code)` from `lib/actions/result.ts`.

### Error Handling

- Services throw `ServiceError(message, code)`.
- Actions catch and convert to the standard result shape.
- Never leak raw exceptions to the frontend.

### File Naming

- Server Actions: `kebab-case.ts` (e.g., `compliance-calendar.ts`)
- Services: `kebab-case-service.ts`
- Repositories: `kebab-case.ts`
- Components: `PascalCase.tsx`
- Pages: `page.tsx` or `[param]/page.tsx`
- API routes: `route.ts`

### Imports & Aliases

- Path alias `@/*` maps to `./*` (project root).
- Use `@/lib/...`, `@/components/...`, etc.

### React Patterns

- **Server Components** are the default. Use them for read-only page data.
- **Client Components** (`'use client'`) only when interactivity (state, effects, hooks) is needed.
- **Server Actions** (`'use server'`) for all writes triggered by UI.
- **Request data is async** (Next.js 16): `params`, `searchParams`, `cookies()` and `headers()` are promises. Type page props as `Promise<...>` and await them. `createClient()` in `lib/supabase/server.ts` stays synchronous.
- **Zod 4**: read problems from `error.issues` (there is no `.errors`), use `z.guid()` for ids and `z.record(z.string(), value)`.
- **Spreadsheets**: `xlsx` is installed from the vendor (cdn.sheetjs.com), because the npm copy is unmaintained. Do not go back to the npm one.

### UI Conventions

- **Sentence case** everywhere: "Save changes", not "Save Changes".
- **No emojis** in UI strings.
- **No exclamation marks** in app copy (toasts are the exception, sparingly).
- **Active voice**: "Update task", not "Task will be updated".
- **shadcn/ui components** are the default for all primitives.
- **Cards**: `border border-zinc-200 rounded-xl`, no shadow by default.
- **Hover lift**: `hover:border-zinc-300 transition-colors`.
- **Drop shadows** allowed only on floating UI: modals, dropdowns, tooltips, command palette.

### Design System Quick Reference

```
Background:    white (#FFFFFF)
Surface:       zinc-50 (#FAFAFA)
Headings:      zinc-900 (#18181B)
Body text:     zinc-500 (#71717A)
Borders:       zinc-200 (#E4E4E7)
Accent:        teal-600 (#0D9488)
Accent hover:  teal-700 (#0F766E)
Success:       green-600 (#16A34A)
Warning:       yellow-600 (#CA8A04)
Error:         red-600 (#DC2626)
```

- Font: Inter only.
- Team / admin: **desktop-first** (side nav on desktop, hamburger on mobile).

---

## Authentication & Authorization

### Role Model

Two roles: `admin` and `team` (the `client` role was removed).

- `admin` implicitly holds every capability.
- `team` holds **no capabilities by default**; admin grants explicitly via role templates or per-user deviations.
- `client` has no workspace (sign-in disabled).

### Proxy (`proxy.ts`, called middleware before Next.js 16)

- Redirects logged-out users from `/team`, `/admin` to `/login`.
- Redirects logged-in users hitting `/login` to `/` (role-routed).
- Redirects users hitting a role-prefix that doesn't match their role to their home page.
- Neutral prefixes (`/account`, `/legal`, `/api/cmdk`, `/api/notifications`, `/api/sub-services`) bypass role checks.

### Auth Helpers

- `requireRole(allowedRoles)` — throws/redirects if user lacks role.
- `requireCapability(user, capability)` — throws `ServiceError('NO_CAPABILITY')` if user lacks capability.
- `getCurrentUser()` — returns `{ id, email, role, full_name, is_active, is_prime_admin }` or `null`.


---

## Database & Supabase

### Clients

- **Server client** (`lib/supabase/server.ts`) — cookie-aware, respects RLS. Use in Server Components, Server Actions, Route Handlers.
- **Service-role client** (`lib/supabase/service-role.ts`) — **bypasses RLS**. Use ONLY in cron endpoints, webhooks, and one-off scripts. Never in browser. Never in user-initiated request paths.
- **Middleware client** (`lib/supabase/middleware.ts`) — session refresh, called from `proxy.ts`.

### Row Level Security (RLS)

RLS is the **primary access-control boundary**. Every new table gets RLS policies before it gets data. The application layer adds capability gates as defense-in-depth, but RLS is the real lock.

### Schema

- The full schema is `db/baseline/2026-11-11-baseline.sql` (generated from the live database). Older schema, RLS and migration files are in `db/archive` for history only.
- New changes: add a dated file to `db/migrations/` and apply it with `npm run db:apply-migration <file>`. See `db/README.md`.
- Access rules can be checked at any time with `npm run db:rls-test` (read-only, always rolls back). The Tally, collections and super-admin rules have their own check: `npm run db:collections-test` (add `-- --with-migrations` to prove the migrations before applying them).
- Rate limits are stored in the database (`rate_limit_counters` + `check_rate_limit()`), so they hold across Vercel instances. Use `rateLimitByUser()` from `lib/rate-limit.ts` (it is async).

### Key Patterns

- **Soft delete**: `is_deleted`, `deleted_at`, `deleted_by` on client-data tables.
- **Versioning**: `is_current` + `superseded_by` for GST/TDS/IT filings and financial data.
- **Audit log**: `global_audit_log` captures actor, timestamp, action, entity for sensitive writes.
- **Partial unique index** on tasks prevents duplicate generation at DB level.

---

## Periods, deadlines and migrations

- **Periods** are defined once in `lib/periods.ts`: none, monthly, quarterly, half-yearly, yearly (and `gst_frequency`, which resolves per client). Quarters are fiscal (Q1 = Apr-Jun). Every period has a canonical key (`2026-10`, `FY2026-27-Q2`, `FY2026-27-H1`, `FY2026-27`). Use `formatPeriodColumns()` to show one and `PeriodPicker` to choose one. Never add free month/quarter/year inputs. A sub-service declares its `period_type`; `createTaskAction` and `updateTaskAction` reject a period that does not fit it.
- **Deadlines**: a deadline is a sub-service plus a period plus a due date. The date comes from `compliance_deadlines` (a changed date), else the compliance rule linked to the sub-service, else the sub-service's own due day (`lib/services/deadline-due-date.ts`). Tasks for a deadline are created through the `create_deadline_tasks` database function so a delegate needs no wider access.
- **Last period's person**: the task forms suggest whoever did the same service for the client in the latest earlier period (`previous_task_assignees()`, `lib/services/previous-assignee.ts`); if they have left, the default person is used. It is a suggestion and can be changed before saving. Old tasks without a period key are not matched.
- **Several people on a task**: `tasks.assigned_to` is the main person and `task_assignees` holds everyone when there is more than one. A list of one person's tasks must go through `forPerson` (with `MINE` in the select, `lib/repositories/task-people.ts`), never `.eq('assigned_to', ...)` alone, or the others do not see the task. Putting several people on a new task needs `tasks.assign`. New task, Bulk create, deadline tasks and import (names with commas between) take several; recurring tasks start with one person, and Workload counts each task once, for its main person.
- **Pop-up packages**: upgrade all `@radix-ui/*` packages together. Two versions of the shared parts make every search box and dropdown inside a dialog unusable (`__tests__/popup-packages.test.ts`). Page-wide keyboard shortcuts must check `popupOpen()` (`lib/popup-open.ts`), and an Escape handler must ignore an event whose `defaultPrevented` is set, or using a dropdown triggers the page behind it.
- **Report year**: a report by financial year takes its year from `reportYear()` (`lib/services/report-year.ts`), never from the calendar year, which is wrong from January to March.
- **Today**: use `todayIST()`, or `dayIST(date)` for another moment. Never `new Date().toISOString().slice(0, 10)`: until 05:30 in India that is yesterday.
- **My day** (`lib/services/my-day.ts`, both home pages): the person's own tasks due within 7 days, the bill follow-ups assigned to them, and approvals waiting. Clients whose follow-ups nobody holds are listed apart, marked as nobody's.
- **Work done** opens on today (the page redirects to `?from=&to=`); a new entry starts when the person's last entry today ended, else at check-in (`nextStart` in `lib/services/work-done-days.ts`).
- **Delegation**: the `compliance.generate_tasks` capability (create tasks from deadlines). Only a super admin (`is_prime_admin`) can grant or revoke it (`lib/auth/capability-grant.ts`).
- **Completed tasks** can be corrected by admins only, for a fixed list of fields (`lib/services/task-modify-guard.ts`); every such edit is audited. Any new action that changes a task must call `canEditTaskFields`.
- **Verification**: a sub-service marked `requires_verification` makes its finished tasks wait (`verification_status = 'pending'`) under the To check tab and in My day. An admin, or a team member with `verify_tasks` who did not do the task, signs it off or sends it back with a reason (`canCheckTask`, `verifyTask`, `sendBackTask`). The trigger `guard_task_verification` enforces it. The task still counts as completed while it waits.
- **Compliance tracking** reads tasks, not calendar events. A sub-service marked `is_compliance` (Services screen) is a compliance item; the home panel and the Compliance page group its tasks by due date, however the tasks were created (`lib/repositories/compliance-tasks.ts`, `lib/services/compliance-progress.ts`). The old `compliance_calendar_events` table and its nightly refresh were retired and the table is empty. A few older helpers still read it (the compliance column on the clients list); do not build new features on it.
- **Period grid** (`/admin/compliance/grid`, `lib/services/period-grid.ts`): clients by period for one filing. Older tasks with no period, or the wrong kind, are placed in the last period that ended before their due month (`taskPeriodKey`); the deadline screen and recurring tasks use the same rule, so they do not offer a second task (`lib/services/older-tasks.ts`).
- **Recurring tasks** (`/admin/compliance/recurring`, admins only): `sub_services.auto_create` switches a service on. The cron route plans (`lib/services/recurring-tasks.ts`: last period's person, else the default person, else reported to admins) and `auto_create_deadline_tasks` (service role only) creates. A cancelled or deleted task for the period counts as existing, and nothing is created after the due date.
- **Installed app and desktop notifications**: the portal installs from Chrome or Edge (`public/portal.webmanifest`, linked only from the login, admin, team and account layouts so the public site does not offer it). `public/sw.js` only shows notifications; it must never cache pages or data. Every new notification goes through `insertNotifications()` or `notify()` (`lib/services/notification-service.ts`), which also sends it to the person's desktops; never insert into `notifications` directly, and never read back a row written for somebody else (row level security then refuses the insert). A cron job must pass its service client to `notify()`. Clicks and taskbar shortcuts open `/account/open`, which picks the page for the person's role. Task assignments notify through `lib/services/task-notices.ts`, one notification per person however many tasks. Needs `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`; without them, or without the migration, only the desktop part is off.
- **Notification buttons**: `notificationButtons()` in `lib/services/push-message.ts` decides them from the notification's `related_entity_type` (at most two, the Windows limit). Buttons that act without opening the portal post to `/api/notifications/act`, which runs the normal server actions as the signed-in person and only what `canAct` allows for that kind. Never add one that cannot be undone, such as approving leave: those open the approvals page. Requests use `leave_approval` / `permission_approval`; outcomes use `leave_request`. Morning bill follow-ups name each bill up to three, else one summary (`followUpNotices`).
- **Work timer**: one timer per person and computer, in localStorage (`lib/timer/timer-store.ts`; the arithmetic is in `timer-state.ts` and works from the clock, never by counting ticks). The top bar and the floating window (Document Picture-in-Picture, Chrome and Edge on computers) both read it, so never give a timer display its own state. Time is emptied only once saved or discarded by the person.
- **App window**: the title bar takes `themeColor` from the login, admin, team and account layouts and must match `theme_color` in the manifest. People can hide it (Window Controls Overlay); the styles are in one block in `globals.css`. Anything fixed to the top right of the window needs the `tff-side-panel` class, or the window buttons cover it.
- **Opening files**: Windows opens spreadsheets at `/account/open-file` (`file_handlers` in the manifest), and `FileDrop` takes ones dropped on the portal. Both hand the file to an import screen in memory (`lib/pwa/opened-file.ts`, `useOpenedFile`); that screen previews it with its usual checks. An area that takes its own dropped files must call `preventDefault()`.
- **Service trackers** (`/admin|team/trackers`, builder at `/admin/trackers/[subServiceId]/edit`, admins only): one table for each service, made of stages and columns an admin chooses. The design is one ordered list in `service_trackers.items`; columns come from a shared library (`tracker_columns`) and hold a value for the job, the client, or the client for a financial year. A column with `task_field` shows a field of the task itself (ARN, bill number, bill amount). Stages are ordinary checklist steps (`task_steps.tracker_stage_id`), added by the `seed_tracker_stages` trigger to every task that is created, reopened, sent back or moved to the service, and to open tasks by `publish_tracker()`. All behaviour is in `lib/services/tracker-rules.ts` (who, in what order, only if, what must be filled in, what happens next); the trigger `guard_tracker_stage` repeats the sign-off rules, and "someone other than who did" binds admins too. Sign and undo only through `lib/services/tracker-service.ts`, which the checklist on the task page also uses, and `trackerHoldsBack` is the completion gate. Never delete a published stage or column: hide it. A service with a tracker refuses edits to its old checklist template. Clients marked "not needed" (`tracker_not_needed`) are left out of deadline tasks and recurring tasks.
- **Several GST registrations** (`lib/services/gst-registrations.ts`): `clients.gstin` is the main one and `client_gst_registrations` holds only the further ones, so a null `gst_registration_id` always means the main one and older rows need no change. A service with `per_gst_registration` (Services screen; GSTR services by default) has one task, tracker row, grid row and reminder for each open registration. Key such rows by `rowKey(client_id, registration_id)`, never by client id alone, and compare tasks through `taskKeyer`. "Not needed" is also per registration, which is how one that files quarterly is left out of the monthly service. Client values in trackers, such as turnover, stay per client. Registrations are managed on the client page (`clients.edit`); close them, never delete.
- **Clients sharing a PAN**: allowed only when a person has confirmed they are different businesses (`checkSharedPan`, code `PAN_SHARED`, `clients.shares_pan`); the same PAN with the same name is always refused. A PAN therefore does not identify one client: match with `clientFinder`, which never guesses. Client import follows `planClientImport`.
- **Vault imports** (`/admin|team/credentials/import` and `/dsc/import`, `lib/services/vault-import.ts`): clients are matched by PAN, else by an exact name that fits one client. The preview never carries a password, PIN or security answer; the browser sends the file again to save it and the server reads it again. Never put a secret in a problem text, an audit entry or a log.
- **The shared list** (`components/list/DataList.tsx`, rules in `lib/services/list-layout.ts` and `lib/services/sheet/arrange.ts`): every ordinary table. It gives sorting (Shift for a second one), filters with ticks and ranges, grouping, moving, resizing and hiding columns, totals, Excel and phone cards, and remembers the layout on that computer. Do not write a new plain table for a list: pass `columns` and `rows`. A server page may pass only plain data and ready-drawn `cells` and `actions`; `cell`, `card` and `onRow` need a client component. Give each row its real `values` (a number for money, an ISO date for a date), and `sorts` where a column shows something that does not sort as it reads. Column ids are kept in people's saved layouts and views, so do not rename them. `tall` lets rows grow with their contents; `keepTicks` keeps ticks that a filter hides, and is only for forms that show the count before saving (everywhere else a hidden row must not stay ticked); a column can carry a `note` under its heading and a `mark` tint, as the period grid does. Confirmation pop-ups, printed documents and forms with unsaved typing stay plain tables.
- **Home** (`components/dashboard/home-board.tsx`, `lib/services/home-board.ts`): panels people can move and hide. A new panel is one entry with an id and a place; people who arranged theirs still get it. My day puts a person's tasks and bill follow-ups together by client id, and lists clients whose follow-ups nobody holds apart, marked as such.
- **The beam** (`components/ui/beam.tsx`): late work left of today, work to come on the right, each part as wide as its share and opening it. Home shows open tasks by due date (`dueSpread`), Billing shows open bills by age. Use it for anything that has late and still to come, not a row of number cards.
- **Menu and task pane**: their widths are the style variables `--menu-w` and `--pane-w` (`components/shell/resize-edge.tsx`); never write those widths out. People can drag menu items within a section (`lib/services/menu-order.ts`).
- **Side panel**: a list registers its ids with `useRegisterDockList`; the panel then steps through that list. Rows open it with `useTaskPanel`.
- **Client page**: one component, `components/clients/client-page.tsx`, for the full page and the panel. Its timeline is built in `lib/services/client-timeline.ts`.
- **Migrations** are applied by hand with `npm run db:apply-migration`, in date order. Code that reads a new column fails until its migration is applied, so apply first, then deploy. None pending. `2026-12-31-one-sheet-everywhere.sql`, `2027-01-01-firm-settings.sql`, `2027-01-02-registers.sql` and `2027-01-03-rules.sql` were applied on 2026-12-25. Apply new ones away from the Tally sync times. `2026-12-30-billing-sheet.sql` (the billing sheet) was applied on 2026-12-25. `2026-12-29-shared-pan-and-gst-registrations.sql` was applied on 2026-12-23. `2026-12-28-service-trackers.sql` (trackers) was applied on 2026-12-23. `2026-12-27-desktop-notifications.sql` (desktop notification addresses) was applied on 2026-12-23. `2026-12-26-faster-access-rules.sql` (same access, far quicker) was applied on 2026-12-23. `2026-12-25-task-verification.sql` was applied on 2026-12-23 (it also closed off tasks finished before this feature). `2026-12-23-recurring-tasks.sql` and `2026-12-24-tally-auto-sync.sql` were applied on 2026-12-22. `2026-12-22-previous-task-assignees.sql` (one read-only function; without it the task forms use the default person) was applied on 2026-12-22. The day basis and half-day attendance migration was applied on 2026-12-03. The payroll, adjustments, calendar and leave plans, and half-day leave migrations were applied on 2026-12-01). The payroll and payroll adjustments migrations were applied on 2026-12-01. The Billing, cash flow and capability hardening migrations were applied on 2026-12-02. Prove any new ones first with `npm run db:collections-test -- --with-migrations` (rolled back, nothing saved), and list new tables in `PENDING_MIGRATIONS` in `__tests__/db-smoke.test.ts` until they are applied. The task list's tab counts come from one database function, `task_tab_counts` (`2026-11-15-task-tab-counts.sql`); the code falls back to separate counts if it is missing.

## Data access rules (read before writing queries)

- **The API returns at most 1,000 rows per request and does not warn you.** Any list that can grow past 1,000 rows (clients, tasks, task steps, work-done, audit log, client_sub_services...) MUST be paged. Use `fetchAll()` from `lib/supabase/fetch-all.ts` (it adds a stable `ORDER BY id`), or `.range()` with an explicit order. A query with no `.limit()/.range()/fetchAll` is a bug on these tables.
- **Never wait for one read before starting another it does not need.** The database is a network trip away, so ten reads in a row take ten times as long. Use `Promise.all`, embed related rows in one select, and use `readInChunks()` for long id lists. Never query inside a loop over rows.
- **Access rules run for every row.** In a policy write `(select f())`, not `f()`, and match rows with `col in (select ids_f())`, not `f(col)`; otherwise a list of 900 rows runs the function 900 times.
- **Keep `.in('col', [...])` lists under about 200 ids** (use `chunkArray`). Long lists make the request URL too long.
- **Never trust a write that returns no error.** Row level security makes an `update` that matches no permitted row succeed with zero rows changed. Add `.select('id')` and check the result (see `toggleTaskStepAction`).
- **Roles come from the database profile** (`getCurrentUser()`), never from `user_metadata`, which users can edit.
- **Passwords**: one rule in `lib/auth/password-policy.ts` (10+ characters, letters and numbers).
- **Search terms**: use `wrapLike()` for `.ilike()` values; never interpolate user text into `.or()`.

---

## Testing

### Unit Tests

The project uses the **Node.js native test runner** (`node:test`) with `tsx` and a setup file that mocks `server-only` / `client-only` for non-Next.js contexts.

```bash
npm run test
npm run test:watch
npm run test:one __tests__/some-file.test.ts
```

Test setup: `__tests__/setup.js` (CommonJS entry) and `__tests__/setup.ts` (TypeScript source).

Current test coverage includes:
- `__tests__/periods.test.ts`, `task-period.test.ts`, `period-review.test.ts` — the period model: financial years, keys, formatting, validation, review.
- `__tests__/task-edit-guard.test.ts`, `task-action-guards.test.ts`, `field-diff.test.ts`, `task-edit-values.test.ts` — who may edit which task fields, and that every task-changing action applies the rule.
- `__tests__/deadline-due-date.test.ts`, `deadline-plan.test.ts`, `deadline-create.test.ts`, `deadline-helpers.test.ts` — compliance deadlines: due dates, which clients are ready, creation rules, nudge timing, workload split, super-admin-only capability.
- `__tests__/task-tiles.test.ts`, `task-filter-params.test.ts`, `home-metrics.test.ts` — tasks page tiles, URL filters and dashboard arithmetic.
- `__tests__/task-transitions.test.ts`, `task-control-guardrails.test.ts` — task status transitions and completion guardrails.
- `__tests__/compliance-calendar-engine.test.ts` — the compliance calendar rules engine.
- `__tests__/encryption.test.ts` — AES-256-GCM credentials vault encryption.
- `__tests__/validation-schemas.test.ts`, `utils.test.ts`, `result-helpers.test.ts`, `csv-utils.test.ts`, `safe-search.test.ts`, `security-helpers.test.ts`, `reports.test.ts`, `links.test.ts`, `ui-guards.test.ts`, `runtime-safety.test.ts`, `group-f-polish.test.ts` — helpers and source-level guards.
- `__tests__/db-smoke.test.ts` — **connects to the database in `.env.local`** and checks that every table the code reads exists. It fails until pending migrations are applied.

### RLS / Security Tests

Run `npm run db:rls-test` for automated RLS verification. There are also ten manual access-control tests defined in `memory/DPDP_AND_SECURITY.md` (Day-3 and Day-31 audit checklist).

### Adding Tests

Do not test the text of a file in `db/migrations`: once applied it never changes, so the test cannot fail. Check the live rule in `scripts/verify-collections-access.ts` or `scripts/run-rls-tests.ts` instead. Wording rules (no emoji, no exclamation marks, no browser pop-ups) are checked for every portal screen by `portal-copy.test.ts`.

When you add pure business logic in `lib/services/`, add corresponding tests in `__tests__/`. Mock repositories; test service behavior in isolation.

---

## Cron Jobs

Defined in `vercel.json`. All schedules are UTC.

| Path | Schedule (UTC) | Purpose |
|---|---|---|
| `/api/cron/deadline-nudges` | `0 3 * * *` | Remind admins and deadline-task delegates when a period has ended and a week before the due date, if clients still lack tasks (~08:30 IST). Creates nothing. |
| `/api/cron/recurring-tasks` | `15 1 * * *` | Create the tasks of services switched on under Compliance, Recurring tasks, once their period has ended (~06:45 IST). Safe to run again. |
| `/api/cron/rules` | `20 2 * * *` | Run the firm's own rules (~07:50 IST). Once a day on purpose: the Vercel free plan refuses anything more frequent. |
| `/api/cron/due-alerts` | `30 3 * * *` | Daily task due-date email alerts (~09:00 IST) |
| `/api/cron/checkout-reminders` | `30 12 * * 1-6` | End-of-day reminder (~18:00 IST) to anyone who checked in and has not checked out; skipped on holidays |
| `/api/cron/dsc-alerts` | `30 2 * * *` | Daily DSC expiry alerts (~08:00 IST) |
| `/api/cron/notification-digest` | `0 4 * * *` | Daily/weekly digest emails (~09:30 IST) |

Cron handlers:
- Must call `isAuthorizedCron(request)` from `lib/auth/cron-auth.ts` (checks `Authorization: Bearer $CRON_SECRET`; the `x-vercel-cron` header is spoofable and is NOT trusted; the secret is never accepted in the URL).
- Must use `createServiceClient()` (no user session).
- Must set `maxDuration = 60` (Vercel Pro limit).

---

## Environment Variables

Required in `.env.local` (and Vercel production):

```bash
# Supabase
NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...       # ⚠️ server only, never NEXT_PUBLIC_
SUPABASE_ACCESS_TOKEN=sbp_...
SUPABASE_PROJECT_REF=...

# Email
RESEND_API_KEY=re_...
RESEND_FROM_EMAIL=noreply@thefiscalfulcrum.com

# Crypto
CREDENTIALS_KEY=<base64 of exactly 32 random bytes>  # AES-256-GCM key. Generate: openssl rand -base64 32

# Cron
CRON_SECRET=<random string>               # Vercel Cron auth

# Desktop notifications. Generate the pair once: npx web-push generate-vapid-keys
# Changing it later switches everyone's desktop notifications off until they turn them on again.
NEXT_PUBLIC_VAPID_PUBLIC_KEY=<public key>   # meant to be public; set before building
VAPID_PRIVATE_KEY=<private key>             # server only

# Seed
ADMIN_SEED_EMAIL=admin@example.com
```

**Critical rule**: Never prefix a secret with `NEXT_PUBLIC_`. That sends it to the browser.

---

## Security Considerations

0. **Check before you commit**: never put real client names, PANs, figures or credentials in code, tests, docs or commit messages. Use made-up ones.
1. **RLS first**: Every table has RLS policies. Do not disable RLS for testing.
2. **Capability gates**: Every Server Action gates on `requireRole` then `requireCapability`.
3. **Service-role key**: Only in cron/webhooks/scripts. Never in Client Components.
4. **Credentials vault**: AES-256-GCM encryption in application layer (not `pgcrypto`). Decrypt only in `credentials.manage`-gated actions.
5. **Audit log**: Every capability grant/revoke, credential decrypt, soft-delete, and bulk action writes to `global_audit_log`.
6. **2FA**: Mandatory for `admin` and `team` in production Supabase.
7. **DPDP compliance**: See `memory/DPDP_AND_SECURITY.md` for the full ten-test audit checklist and breach-response guidance.
8. **Security headers**: `next.config.js` sets `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control`, and a strict `Content-Security-Policy`.

---

## Deployment

- **Production**: Vercel (linked to GitHub repo).
- **Domain**: `https://www.fiscalfulcrum.in` (portal and marketing site together; `https://fiscalfulcrum.in` redirects there). The Tally connector must list the `www` address in its `allowedOrigins`, or Sync now is refused.
- **Marketing site**: `https://fiscalfulcrum.in` served from the `app/(marketing)` route group on the same deployment.
- **Sign-out redirect**: Returns to `https://fiscalfulcrum.in/`.

---

## Where to Read More

- **Architecture deep-dive**: `memory/NEXTJS_BACKEND_ARCHITECTURE.md`
- **Design system + sophistication bar**: `memory/DESIGN_SYSTEM.md`
- **Security & DPDP**: `memory/DPDP_AND_SECURITY.md`
- **Active backlog**: `memory/GO_FORWARD_PLAN.md`
- **Workflows / UX rules**: `WORKFLOWS.md`
- **Schema**: `db/baseline/` + `db/migrations/`
- **Historical reasoning**: `memory/PRD.md`; older audits, plans and notes are in `memory/archive/`


---

## Tally and collections

- **Tally sync** (`/admin/tally-sync`, super admin only, `is_prime_admin`): the Tally connector (`D:ToolsTally BridgeConnector`, read-only, runs on the Tally PC) feeds groups, ledgers, balances, pending bills and sales invoices into staging tables. Tally is the master for client names and groups; TFF follows it and nothing writes to Tally. Clients are linked to ledgers by PAN; a second ledger with the same PAN becomes its own client only once confirmed as a separate business.
- **Billing** (`/admin|team/billing`; the old `/collections` routes redirect here): one list of outstanding bills by client, by group or by bill, with a history window per client or bill. Bills are durable (`tally_bills` keeps cleared bills; `original_amount` never shrinks). People log bill sent, follow-ups, promises and payments received, including part payments (`bill_claims`, several per bill); the append-only `bill_events` is the history. At each sync `planClaimUpdates` checks claims against what Tally shows (confirmed, not in Tally after 3 days, or mismatch) and Tally payments with no claim show a "Payment received" tag until acknowledged. Access is per person: all receivables, chosen groups or chosen clients (`collections_access`, set on the person's capabilities page, super admin only) plus `collections.view` / `collections.manage`; row level security enforces it. Next follow-up dates come from `lib/services/billing-followup.ts`; `/api/cron/billing-followups` notifies assignees each morning. Analytics and the unbilled report (`/admin/billing/analytics`, `/admin/billing/unbilled`) are super admin only. Every open bill has one-click quick actions (`QuickBillActions`: Bill sent, Followed up, Payment received); the first two log the event, plan the next follow-up a week on (Monday if that is a Sunday, a promised date stays) and can be undone by the same person for 10 minutes (`quickUpdate`, `undoQuick`). The same two updates work on many ticked bills at once (`BulkBills`, `quickUpdateMany`, `undoQuickMany`; at most 50 per call). A bill is "New" when it first arrived in the latest sync or the 24 hours before it (`isNew` in `lib/services/billing-view.ts`), so several syncs a day do not clear it. `new=1` in the address lists only those. Every Billing page carries `BillingNav` (section switcher; sub-pages also get a back link). The outstanding list filters and sorts through the URL (`lib/services/billing-list.ts`: ageing band, stage, assignee, minimum amount, needs attention; client rows carry ageing buckets and a risk class). Firm-wide totals and the ageing strip show to the `admin` role only; team members see just their clients, groups and bills. Cash flow (`/admin/billing/cashflow`, super admin only): a 13-week forecast from bank and cash ledger balances (read from the snapshot), open bills placed at each client's usual payment date, and the average monthly payment vouchers as money out (`lib/services/cash-flow.ts`).
- **Billing sheet** (`/admin|team/billing/sheet`): every open bill as a spreadsheet. The grid (`components/sheet/sheet-grid.tsx`) and its rules (`lib/services/sheet/`: reading cells, paste, formulas, filters) know nothing about bills, so other lists can use them. `lib/services/billing-sheet.ts` holds what an edit may do (`planRowEdit`, the same rules as the Billing buttons); one bill is saved at a time through the database function `save_bill_row`, which refuses to write over a newer change. The firm's own columns are `tracker_columns` with scope `bill`, made by admins; their values are in `bill_values` and every change is logged by a trigger in `bill_value_history`. Never delete a column: hide it. Calculated columns are worked out when shown and never stored. A payment is never recorded by typing or pasting. Undo restores what the history entry says, only for the person who made the change.
- **One sheet everywhere**: tasks, clients, trackers and registers have the same sheet (`/admin|team/tasks/sheet`, `/clients/sheet`, `/registers/[id]`, and the tracker table itself). The shared rules are in `lib/services/sheet/`, the shared screen in `components/sheet/`; neither knows what a row is. These sheets save cell by cell through `saveEach` (a clash check against what the person saw, an answer for every cell, undo by putting the old values back), and each cell goes through the same service as the ordinary screen, so its checks still apply. Client name, group, PAN and GSTIN are only shown there. Tracker stages are never signed by paste or import.
- **Lists and numbers** (`/admin/settings/lists`, admins only, `lib/services/firm-settings.ts`, table `firm_settings`): follow-up outcomes, channels, payment modes, age bands and day counts. A firm's own entry has a code of its own (`own_...`) and a built-in one it means; the database stores the built-in one, and the firm's code goes beside it in the event's `data`. So code keeps testing for the built-in values, and the label comes from `labelOf`. Read them with `getFirmSettings()`, or `loadFirmSettings(sb)` in a cron job. Entries are hidden, never deleted.
- **Registers** (`/admin|team/registers`, `lib/services/registers.ts`): lists an admin makes, with their own columns (`tracker_columns` with scope `register` and a `register_id`). A row can be about a client or a task, and is then seen only by people who can see that client or task; row level security enforces it. Rows go to a bin and are never deleted, and every change is in `register_history`. Not a place for passwords.
- **Rules** (`/admin/rules`, admins only): when a date arrives, a value changes or a record is added, tell someone, assign it or fill in a column. `lib/services/rules.ts` says what a rule may say, `rule-runner.ts` how a run goes, `rule-sources.ts` which columns a rule may read or fill in (own columns, a task's due date, a bill's next call; nothing else), `lib/repositories/rules.ts` holds the only writes a rule can make. They run each morning in `/api/cron/rules` (service client), and when an admin presses Run now (`runRuleAction`, with that admin's own client, never the service one), never as part of a Tally sync. A rule can also be of the kind that acts only by Run now. Someone with more than three records from one rule gets one summary (`rule-notices.ts`). A run asks the database who may see a record (`people_who_see`, which answers as each person) before telling them. Each write says what the rule saw and does nothing if a person changed it since. A happening is acted on once (`rule_hits`), what a rule changes never counts as a change for another rule (a date it fills in still arrives like any other date, and rules on that date then act), a rule that reaches 200 actions in one run turns itself off, and a column that is part of the service's tracker is never filled in. Never add an action that finishes a task, signs a stage, records a payment, messages a client, changes access or deletes.
- **Tally safety**: the sync shares `loadBillingData()` and other billing code, so nothing about own columns may go into it. `__tests__/tally-safety.test.ts` fails if anything but the sync writes `tally_*`, if the files the sync imports change, if it reaches sheet code, or if a new migration touches a `tally_*` table; `tally-replay.test.ts` compares fixed snapshots with fixed results. If a change there is truly meant, get the owner's approval first and then update `tally-safety.json`.
- **Automatic Tally sync**: `tools/tally-auto-sync` is a small helper for the Tally PC (built with `npm run build:tally-auto-sync`; rebuild it when `tally-connector-client.ts` or `tally-snapshot.ts` changes). Windows runs it Monday to Saturday at 10:30, 13:30 and 16:30; it reads the connector and posts to `/api/webhooks/tally-sync` with a key made on the Tally sync page. Only the key's SHA-256 is stored (`tally_sync_keys`) and it stands for the super admin who made it, who is re-checked on every call. The route has no session, so it alone may open `runWithServiceClient` (`lib/supabase/service-scope.ts`), which makes `createClient()` return the service client. The connector is not changed. The Tally sync page warns about scheduled runs that went by without a sync (`lib/services/sync-schedule.ts`; Sundays and the firm's holidays do not count). Its run times must match `tools/tally-auto-sync/setup.bat`.
- **Profit by client** (`/admin/billing/profit`, super admin only, `lib/services/client-profit.ts`): income booked in Tally invoices (`tally_invoices.fee`: no GST, no recovered expenses) less logged hours at each person's pay per hour, over the same dates. Unknown is shown as unknown: an invoice with no fee gives no profit, and hours by someone with no pay set are flagged. Never use `tally_invoices.amount` as a fee; it includes GST.
- **Payroll** (`/admin/payroll`, super admin only, no capability: tables `payroll_settings`, `payroll_profiles`, `payroll_runs`, all locked by `current_user_is_prime_admin()`). Per person: monthly pay, day basis, hours per day, optional monthly hours target, leave allowance, a switch for "deduct salary for leave and shortfall", and either the firm default rules or their own. Rules are data (`lib/services/payroll-rules.ts`): a day of pay is always monthly pay over working days plus paid holidays (`payableDays`, the per-person `day_basis` is no longer read); ordered list of `when` conditions on metrics (hours short, leave beyond allowance, absent days, overtime and so on) and one effect (deduct or add rupees, % of pay, days or hours of pay, optionally per unit of a metric above a threshold; or count days as leave, which then count against the allowance for later rules); `stop` gives if / else if. Metrics come from attendance logs and approved leave requests (`lib/services/payroll-inputs.ts`; a check-in with no check-out counts as a full day and is flagged). A month can be finalised only after it ends; `payroll_runs` stores the payslip, and the action recomputes it from the database, never from the browser. No rules ship built in: the firm writes its own, and a rule can scale by hours or days, after a threshold, in whole blocks (for example every 4 hours short counts as half a day of leave). Sundays are always paid holidays; other holidays are named public or office holidays (`holiday_list`), all paid. Leave plans (`payroll_leave_plans`, `lib/services/leave-plan.ts`) set the monthly allowance and optional carry forward (counted from the finalised payslip of the month before, reset at the plan's leave year start). A super admin corrects attendance from a payslip (`/admin/payroll/[userId]/attendance`, `fixAttendanceAction`, a reason is required and audited). A leave request for a single date can be a half day (`leave_requests.half_day`), counted as 0.5 day by payroll. The month sheet exports a CSV and warns about missing check-outs; payslips print (`@media print` hides the app chrome); `/admin/payroll/[userId]/year` totals a financial year of finalised months; `/api/cron/checkout-reminders` reminds people who checked in and not out. Every payroll page passes `back` to `PayrollNav`, which renders the shared `BackButton`. One-off adjustments (`payroll_adjustments`, super admin only; a bonus, reimbursement or advance recovery for a person and month, `lib/services/payroll-adjustments.ts`) sit outside the rules, always apply, and are frozen into the payslip at finalise; they cannot change while the month is final. Each person reads only their own finalised payslips at `/account/payslips` (the one select policy `payroll_runs_own_read`; pay setup, rules, drafts and adjustments stay super admin only).
- Only a super admin can promote or demote admins, create admins or change who is a super admin (enforced in the action and by a database trigger). Admins pass every capability check, so never gate admin-only actions with a capability.
- Every capability must be checked inside a real gate call (`requireCapability`, `hasCapability` and the like); `__tests__/capability-gating.test.ts` fails on one that is only named in a list, and on an admin-only action that also checks a capability (admins pass everything, so it protects nothing). Staff and grants are managed by admins only: there are no `staff.manage` or `staff.grant_capabilities` capabilities. The database is the real lock, so check a new capability against its row level security policy as well as the page.

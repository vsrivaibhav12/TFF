# A portal the firm can reshape itself: design

Status: approved on 2026-12-25; the owner then asked for all stages. Stages 0 and 1 are built and their migration is applied. Stages 2 to 5 are built and wait for their migrations (2026-12-31, 2027-01-01, 2027-01-02, 2027-01-03).
Direction agreed in chat on 2026-12-25: do all five stages; the Tally link must not be affected.

## Intent and why

The portal fits today's needs, and those needs keep changing. The firm should be able to change its sheets, columns, lists, registers and rules from the screen, without waiting for a code change. Working in the portal should be as quick as working in Excel, so that people have no reason to keep a separate file.

## Goals

1. A sheet that works like Excel (type in a cell, arrow keys, paste, fill down, undo, totals, export), used across the portal.
2. Columns an admin adds, including calculated ones, and views each person saves or shares.
3. Lists and numbers an admin can change, where that is safe.
4. New registers (tables) for needs nobody foresaw.
5. Simple rules: when something happens, notify, assign or set a date.
6. The Tally sync behaves exactly as it does now, and each stage proves it before release.

## Non-goals

- No free-form cells, macros or multiple tabs. Every row is a real record.
- No screen builder, and no change to payroll, the credentials vault or the period model.
- Nothing writes to Tally, and nobody creates or edits a Tally bill in the portal.
- No live co-editing with cursors. A clash on the same cell is caught when it is saved.

## Anti-goals

- A sync that fails, slows down or gives a different result because of a custom column, list, register or rule.
- A sheet that shows someone a bill, client or total they cannot see today.
- A change to a bill that leaves no trace in its history.
- Two systems for custom columns.

---

## The Tally link: how it is protected

### How it works today

- The connector on the Tally PC is read-only. The sync posts a snapshot to the portal. Nothing goes back to Tally.
- Bills, ledgers, invoices, receipts and balances are written by one file, `lib/repositories/tally-sync.ts`. (`tally-sync-keys.ts` writes only the sync keys.)
- A bill is identified by its ledger and its reference. `bill_tracking`, `bill_claims` and `bill_events` hang off that key. A bill that is paid is marked cleared, not deleted.
- After a complete sync, `afterBillsSynced` (`lib/services/tally-sync-wired.ts`) checks payment claims. **It calls `loadBillingData()`, the same loader the Billing page uses.** Adding custom columns to that loader would let a fault in them break a sync.
- When a ledger is linked to a different client, a trigger moves the bill history to that client.
- Clients are linked by PAN. Tally is the master for client names and groups.

### Protections, in every stage

| # | Rule | How it is enforced |
|---|---|---|
| T1 | Only the sync writes Tally data | New test: fails if any file other than the two above inserts, updates, upserts or deletes in a `tally_*` table, or calls a `tally_*` database function that writes. Written first, before anything else |
| T2 | The connector, helper, webhook, snapshot format, sync service and **everything the sync imports, directly or indirectly**, are not edited. That includes shared billing code: `billing-data.ts`, `billing.ts`, `billing-reconcile.ts`, `billing-claims.ts`, `collections-view.ts`, `collections-math.ts` | A test works out the sync's import tree and compares it with an approved list, so new code cannot slip in. The diff is checked before release. If a later stage truly needs a change in one of these files, it is a separate release with its own approval. The helper on the Tally PC needs no rebuild |
| T3 | No column, trigger or constraint is added to a `tally_*` table | Custom values live in their own table that points at the bill. Migration review plus a test on the migration text |
| T4 | The sync never reads custom data | Custom values get their own loader. The import-tree test fails if anything the sync uses reaches it. New writes for the sheet go in a new repository file |
| T5 | Custom data follows a relinked ledger | `bill_values` and its history store no client id. Access is worked out through the ledger, so there is nothing to move |
| T6 | Tally columns are locked | The server refuses them, not only the screen. Pasting over one is reported as an error for that cell |
| T7 | Name, group and PAN are locked in the clients sheet for clients linked to Tally | Changed on the client page or the Tally sync page, as now |
| T8 | Numbers the sync uses stay in code | The 3-day grace period, the one-rupee tolerance and the limits on how much one sync may remove are not settings |
| T9 | Rules run apart from the sync | They run in their own scheduled job. A failing rule is logged and cannot stop a sync |

### Release check for every stage

1. The full test suite passes. The Tally, billing and tracker tests stood at 378 of 378 on 2026-12-25.
2. A new replay test feeds made-up snapshots through the sync service and compares the results with saved ones. Cases: new bills, a part payment, a cleared bill, a claim confirmed and one not in Tally, a relinked ledger, an incomplete snapshot, the wrong company.
3. `npm run db:collections-test -- --with-migrations` proves the migration inside a transaction that is rolled back. New checks there, with custom values present: the bill upsert the sync uses still works, a bill can be marked cleared, a relinked ledger carries its values, and only the right people can read or write them before and after. The new migration is added to that script's list, and new tables to `PENDING_MIGRATIONS` until applied.
4. The migration is applied outside the sync times (Monday to Saturday, 10:30, 13:30 and 16:30), after a database backup. Then the code is deployed.
5. The next scheduled sync is checked: it completed, and its ledger and bill counts are in line with the one before. The next stage does not start until it has.

Each stage only adds tables or columns, so the previous version of the code keeps working if a release has to be rolled back.

---

## Approaches

- **A. One shared sheet over the real records (chosen).** Keeps access rules, history and the Tally link. The Excel-like grid is new work.
- B. A free-form spreadsheet inside the portal. Closest to Excel, but its cells have no link to bills, access or history.
- C. Rebuild the portal as a general app builder. Most flexible, but redoes working billing, payroll and compliance, and puts the Tally link at the most risk.

**Order of work.** One stage at a time, each released and used before the next. Building all five together would make a fault hard to trace and would mean one large release touching billing.

---

## Stage 1: the billing sheet

### What people see

Billing gets a **Sheet** entry next to the current pages, for admins and team. The current screen stays. One row per open bill.

| Group | Columns | Editing |
|---|---|---|
| From Tally | Client, group, bill, bill date, due date, original, open amount | Locked, grey heading |
| Worked out | Days overdue, age band, stage, payment tag | Locked |
| Follow-up | Person, sent on, next call, promised on, promised amount | Typed in the cell |
| Your columns | Whatever an admin adds | Typed in the cell |

- **Moving and typing:** click or arrow to a cell, type to replace, Enter or F2 to edit, Tab and Enter to move, Escape to cancel, Delete to clear.
- **Selecting:** Shift with arrows or drag selects a block. Ctrl+C and Ctrl+V work both ways with Excel. Ctrl+D fills down. Ctrl+Z undoes this person's edits since the page was opened (see Undo and Delete).
- **Totals:** a fixed bottom row totals the amount columns for the filtered rows. Selecting cells shows count and sum.
- **Layout:** freeze, resize, reorder and hide columns; sort; filter by column; group by client, group, person or stage with subtotals.
- **Export:** the rows and columns on screen, to Excel. Text starting with `=`, `+`, `-` or `@` is written as text so it cannot run as a formula.
- **Payments:** a "Record payment" button opens the existing form. A payment is never created by typing or pasting.
- **Phones:** the sheet is for computers. A phone is sent to the current Billing list.
- **Keyboard and screen readers:** uses the ARIA grid pattern. Page-wide shortcuts stay off while a cell is being edited.

### Saving

- A cell saves when the person leaves it. It shows saving, saved, or the reason it was refused; a refused value stays visible until corrected or cancelled.
- **Follow-up columns go through the billing service**, with the checks and history the current buttons use:

| Column | Rules | History entry |
|---|---|---|
| Person | The checks of `assign` (only eligible people) | `assign` |
| Sent on | The checks of `logSent`, channel "Other"; plans the next call if none is set | `sent` |
| Next call | `planNextCall` (new): not in the past, or blank | `note`, with old and new date |
| Promised on, promised amount | `setPromise` (new): date not in the past, amount not above the open amount; blank date clears both | `promise` |

- **Edits are applied per bill, not per cell.** Everything changed on one bill in one go (a paste, a fill, or a single cell) is sent together, checked once against the row the person last saw, and applied in a fixed order: person, sent on, promise (date and amount as one edit), next call, your columns. So a pasted next call wins over the one `logSent` would plan, and does not look like a clash.
- **Your columns** save to `bill_values`. Each change is recorded in `bill_value_history`, which can only be added to. It is kept apart from `bill_events` for two reasons: a bill's history shows the latest 300 events and a client's the latest 500, so a few large pastes would push out real follow-ups; and the 10-minute undo of the quick buttons looks at the latest event. The bill's timeline shows both together, with column edits folded away by default.
- **Clashes:** if someone else has changed the same cells since the person last saw them, nothing on that bill is saved. The cells show the newer value and who saved it, with "Keep theirs" and "Use mine". A change to a different column on the same bill is not a clash.
- One new database function saves a bill's row edit: it locks the tracking row, checks for a clash, then saves the values and their history together, or not at all. It runs with the person's own access. The billing service does its usual checks first (eligible person, dates, amounts); who is eligible is looked up once per client, not once per row. The rules are shared with the existing buttons, so there is one set.

#### Undo and Delete

The normal checks would refuse some undos, such as putting back a past date or returning a bill to nobody. So undo is its own operation, like the undo of the quick buttons: it restores the earlier values exactly, adds a history entry, and runs only if nobody has changed those cells since. A person can undo only their own edits.

| Column | What Delete does |
|---|---|
| Person | Not allowed. Choose someone else |
| Sent on | Not allowed. Use undo, or type the right date |
| Next call | Clears the date |
| Promised on | Clears the date and the amount |
| Promised amount | Clears the amount only |
| Your columns | Clears the value |

### Pasting

- One cell saves straight away. A larger paste opens a preview showing cells that will change, cells refused with the reason, and rows left alone. Nothing is saved until the person confirms.
- Paste covers up to 500 rows, sent in batches of 50. One bad cell does not stop the others; the result lists what failed.
- **Bringing in an existing Excel file:** upload it, match its columns to the sheet's, and rows are matched by bill number and client name. A row matching no bill, or more than one, is reported and skipped. It never creates a bill.

### Columns

- One column library: the existing `tracker_columns`, with a new scope, `bill`. Kinds: text, amount, date, choice, yes or no, person, reference. No files in stage 1.
- Admins add, rename and hide columns. A column holding values is hidden, never deleted. Its kind cannot change once it holds values.
- Column names are unique across the whole library today, and "Bill number" and "Bill amount" are taken by trackers. Uniqueness becomes separate for bill columns.
- When Tally clears a bill, its row leaves the sheet. Its values and history are kept and show on the bill, and return to the sheet if Tally reopens it.
- Bill columns do not appear in the tracker builder, or tracker columns in the billing sheet. Existing client columns, such as turnover, can be shown in the billing sheet but not edited there.
- **Calculated columns:** a formula over amount and date columns, for example `[Open amount] * 0.1`. Allowed: `+ - * /`, brackets, `IF`, `MIN`, `MAX`, `ROUND`, `DAYS`, `TODAY`. A small parser reads them; code is never run. Results are worked out when shown and never stored. A formula error shows in the cell and affects nothing else. A formula cannot refer to itself, directly or through another column.

### Views

- Saved views gain a `billing` scope: columns, order, widths, frozen columns, filters, sort and grouping. Each person saves their own and can share one with everyone. An admin can choose a shared view as the starting one.
- Billing views get their own layout format. The one for tasks allows 30 columns and short names only, and would silently drop custom columns, widths, frozen columns and grouping. A view that names a hidden or missing column ignores it.
- Sharing a view shares its layout only. Each person still sees only their own bills.

### Data

```
tracker_columns      + scope 'bill', + formula (null unless calculated); names unique within bill columns, and within the rest
bill_values          ledger_guid, reference, column_id, value, updated_by, updated_at
                     key (ledger_guid, reference, column_id)
                     points at tally_bills (ledger_guid, reference), on delete restrict, as bill_tracking does
bill_value_history   ledger_guid, reference, column_id, old_value, new_value, changed_by, changed_at; add only
saved_views          + scope 'billing', + is_default (one per scope; a trigger lets only admins set it, on a shared view)
```

- Read `bill_values` and its history: whoever can see the bill, using the same set-based rule as `tally_bills_collections_read` (2026-12-26 migration), not a function per row.
- Write: `collections.manage` and `can_manage_collections` for the ledger's client. Column design: admins only.
- Firm-wide totals stay admin only on the current page. The sheet totals only the rows the person can see.

### Parts

- `components/sheet/`: the grid. It knows about cells, not about bills. Built in-house on `@tanstack/react-virtual`, already installed, so no licence or new dependency. If a one-day trial at the start shows a free library does range selection and paste properly with React 19, use that instead.
- `lib/services/sheet/`: pure rules for pasting, filling, filtering, grouping, totals and formulas.
- `lib/services/billing-sheet.ts` with its repository and actions: builds rows from `loadBillingData()` plus the separate `bill_values` loader, and sends each edit to the right place.

### Done when

- Someone can do a morning of follow-ups in the sheet using only the keyboard.
- A block pasted from Excel lands in the right bills, with refused cells explained.
- An admin adds a column and a team member fills it in, with no deployment.
- 1,000 rows scroll smoothly.
- The Tally release check passes.

---

## Stage 2: the same sheet elsewhere

- **Trackers:** the current table moves to the shared grid. Stages remain sign-off cells with all today's checks; signing is never done by paste or fill down.
- **Tasks:** due date, person, priority and custom columns edited in place through the existing task actions, so `canEditTaskFields`, verification and completion rules still apply. Status changes one row at a time.
- **Clients:** contact details and custom columns. Name, group and PAN are locked for linked clients (T7).
- **One column system:** the older task custom fields have no screen for creating them. Count what the live table holds; copy any values into tracker columns, then retire the old panel. The old tables stay until a later clean-up.

## Stage 3: lists and numbers

One "Lists and numbers" page in Settings, for admins, with every change audited.

| Setting | What can change | What stays fixed |
|---|---|---|
| Follow-up outcomes, channels, payment modes | Add, rename, reorder, hide | The sync's payment checks. Each new outcome is tied to a built-in meaning (promised, paid, disputed or other), because the code acts on those |
| Age bands | Boundaries shown on Billing pages, worked out in new code beside the shared arithmetic | `collections_history` and analytics keep today's bands, because every sync writes them |
| Follow-up gap | Days until the next call (7 now), whether Sunday moves to Monday | A live promise still comes first |
| Reminder timing, "coming up" window | Days | Statutory due dates keep their own screens |

- As built, simpler than first planned: the fixed lists in the database checks stay as they are. A firm's own entry is stored as the built-in one it means, with its own code beside it in the history entry, so nothing that reads the old codes changes.
- Current values are the defaults. If settings cannot be read, the defaults are used.

## Stage 4: registers

- An admin creates a register (for example notices received, or documents given out): name, icon, columns, and whether each row belongs to a client, a task or neither.
- It opens as a sheet, with views, export and Excel import.
- Tables: `registers`, `register_rows`, `register_values`, using the same column library.
- **Access:** each register is open to everyone, chosen people, or admins only, with separate "can view" and "can edit". A row that belongs to a client is also limited to people who can see that client. The database enforces it.
- Deleted rows go to a bin and can be restored. Every change is recorded.
- Passwords and PINs belong in the credentials vault. The create screen says so.

## Stage 5: rules

- A rule reads as a sentence: **when** (a date arrives, a value changes, a row is added), **if** (up to five conditions), **then** (notify, assign, set a date, or set one of your columns).
- It works on bills, tasks, clients and registers, using the condition style already in trackers.
- **It cannot:** write Tally data, record or confirm a payment, sign off a stage, complete a task, change access, message a client or delete anything.
- Rules run once a day in their own scheduled job, and when an admin presses Run now (the owner's choice, 2026-12-25), not during a save or a sync. A rule about new or cleared bills looks at what changed since it last ran.
- Turning one on first shows what it would have done over the past 30 days. Each run is logged. A rule stops after 200 actions in one run and tells the admins. A rule's own changes never count as a change for another rule. A date a rule fills in still arrives like any other date, so a rule on that date acts then.
- Notifications use the existing service, so they reach the desktop as usual.
- The scheduled job uses the service client, which bypasses row level security, so the rule service itself checks that each recipient can see the record.
- As built: a rule can fill in only the firm's own columns, a task's due date and a bill's next call. It leaves alone a column that is part of the service's tracker, since a signed stage may rest on it.

---

## Work order

| Stage | Depends on | Migration |
|---|---|---|
| 0. Tally safety tests (T1 to T4 and the replay test) | nothing | none |
| 1. Billing sheet | 0 | yes |
| 2. Trackers, tasks and clients | 1 | small |
| 3. Lists and numbers | 1 | yes |
| 4. Registers | 1, 2 | yes |
| 5. Rules | 3, 4 | yes |

Approval of this document covers the whole direction and the build of stages 0 and 1. Before each later stage, its section is brought up to date with what the firm learned from using the one before, and confirmed.

## Calls made here, open to change

- One row per open bill in the first sheet. What people keep in Excel for billing today was not confirmed.
- Admins design; staff fill in and save their own views.
- Calculated columns are never stored, so rules cannot use them until stage 5 decides otherwise.
- The sheet is for computers only.
- Files in bill columns wait until someone needs them.

## Left to the builder

Component structure inside `components/sheet/`, exact colours and spacing within the design system, batching details, and wording of messages within the UI conventions.

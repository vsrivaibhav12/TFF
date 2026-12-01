# Billing and collections, one area: design

Status: draft for approval. Nothing is built yet.
Builds on: Tally sync and collections (applied 2026-11-29). Replaces the old task-based Billing page and the client-level collections cases.

## Intent and why

Billing is done in Tally, and the money owed to the firm is tracked in Tally. Staff need one place to see every outstanding bill, record what they did about it (the bill was sent, a follow-up call, a promise to pay, a payment received), and be reminded when a follow-up is due. When Tally is synced again, TFF checks what staff said against what Tally shows, so claimed payments are confirmed and unposted ones are caught. Super admins get analytics and cash flow on top.

The firm's own numbers (from Tally, 28 Nov 2026) shape the defaults: 498 open bills, about 29.6 lakh, 254 clients; clients pay a median 21 days after the invoice (43% within 15 days, 60% within 30, 79% within 60, 90% within 90); invoicing peaks July to October and receipts lag by one to two months.

## Goals

1. One "Billing" area replaces the task-based Billing page, the pending-billing report and the Collections pages. Outstanding can be viewed by client, by group and by bill, with amounts, due dates and age.
2. Staff log, on each bill: when it was sent, every follow-up, every promise to pay, and a claimed payment. Clicking a client or a bill opens a window showing the full history.
3. Payment claims are checked against Tally on every sync: confirmed, mismatched, or flagged as not yet posted in Tally. A bill that Tally shows as paid with no claim gets a "Payment received" tag until the assigned person acknowledges it.
4. The system proposes the next follow-up date for each bill and alerts the assigned person when a payment is not received by then, on their dashboard, in the notification bell and in a morning email.
5. Access is granted per person at three levels: all receivables, chosen groups, or chosen clients. Actions (view, manage) are controlled by capabilities as today.
6. Super admins only: analytics, an unbilled work report, and cash flow monitoring with a 13-week forecast.

## Non-goals

- Nothing writes to Tally. Tally stays the master for bills, balances and receipts.
- TFF does not generate invoices or send reminders to clients by itself. Reminders are prepared (a WhatsApp or email message with the bill list) and sent by a person with one click, which is logged.
- No bank statement matching in this phase (listed as a later idea).
- Task billing fields (`is_billable`, `bill_amount`, `billed`) and the completion rule that uses them stay as they are for now; only their separate page goes.

## Anti-goals

- A staff claim never closes a bill. Only Tally closes a bill.
- Nobody sees receivables outside their grants, in the lists, the search, the dashboards, the emails or the exports.
- An event in the history is never edited or deleted.
- A bad sync (empty, partial or wrong company) must never wipe the bill history or fire false "paid" tags.

## Constraints

- AGENTS.md rules: actions then services then repositories, Zod at the action boundary, RLS is the real lock, dated migrations applied by hand and proven first with the rolled-back access script, `fetchAll` and chunked `.in()`, no emoji, sentence case, no exclamation marks.
- The connector stays read-only. New reads: receipt vouchers with their bill references, bank and cash balances, and monthly cash movements. Anything bigger than about 10 MB is split into chunks.
- Bill identity in Tally is the ledger plus the bill reference, and references repeat across ledgers, never within one.
- Every capability must be enforced in code (the capability guard test).
- Only a super admin may do the super-admin things already protected (admins pass every capability check).

## Approaches considered

- **A. Extend the existing tables and replace client cases with bill tracking (chosen).** `tally_bills` becomes the durable bill record (open or cleared, with a cleared date); new tables hold the tracking state, an append-only event log, receipts, and access grants.
- B. Keep client-level cases and add bill notes inside them. Smaller change, but a client with ten bills has one thread, so "when was this bill sent" and "which bill did they promise" cannot be answered.
- C. Build a separate billing module with its own invoices. Duplicates Tally, creates two sources of truth, and defeats the point of the sync.

## Design

### 1. Access model (three levels)

New table `collections_access`: `user_id`, `scope` (`all`, `group`, `client`), `group_id` (a TFF client group, which follows a Tally group) or `client_id`, `granted_by`, `granted_at`. A person may hold several grants. Capabilities still decide what the person can do:

| | Needs capability | Reach comes from |
|---|---|---|
| See receivables | `collections.view` | any grant that covers the client |
| Log and follow up | `collections.manage` | same grants |
| Analytics, unbilled work, cash flow | none | super admin only (`is_prime_admin`) |

A client is covered when the person has an `all` grant, or a `group` grant for the client's group, or a `client` grant for that client. Admins see everything. This replaces both the old rule (assigned clients, or `clients.read.all`) and the `collections.reports` capability, which is removed. Existing assignment no longer gives receivables access; since the module has only just been applied, no one relies on it.

Database functions `can_view_collections(client)` and `can_manage_collections(client)` are rewritten to use the grants, so every table's policy follows automatically. A new function lists who is eligible to be assigned a bill (holds `collections.manage` and covers the client), which also fixes the earlier finding that cases could be assigned to people who cannot see the client.

Managing grants: on each team member's page, a "Receivables access" section with three choices (all, chosen groups, chosen clients) and a bulk grant for several people at once. Every change is written to the audit log.

### 2. Durable bills

`tally_bills` gains `status` (`open` or `cleared`), `original_amount`, `cleared_on`, `first_seen_at`. A complete, sane sync no longer deletes bills that are gone from Tally: it marks them cleared and sets `cleared_on` from the matching receipt, or the sync date if none matches. The existing guards stay (a sync that would clear most open bills, or returns none while balances exist, clears nothing). A bill whose amount falls is partly paid; its history shows the change.

New table `tally_receipts` (`guid`, `ledger_guid`, `receipt_date`, `amount`, `bill_refs` jsonb of reference and amount). It comes from receipt vouchers for the financial year and gives exact payment dates for every bill and every client's payment behaviour.

### 3. Tracking and the history

`bill_tracking` (one row per bill): assignee, stage (`not_sent`, `sent`, `following_up`, `promised`, `claimed`, `confirmed`, `closed`), `sent_on`, `next_follow_up_date`, `promise_date`, `promise_amount`, claim fields (amount, date, mode, reference), `acknowledged_at`, `paid_tag` (`none`, `payment_received`, `claim_unposted`, `claim_mismatch`).

`bill_events` (append-only): bill key, client, event type (`sent`, `follow_up`, `promise`, `claim`, `acknowledge`, `assign`, `dispute`, `note`, `system`), time, person, channel, outcome, note, promise and claim details. A client's history is the union of its bills' events. Staff can add a client-level note without choosing a bill.

The old client-level cases and attempts are migrated into events (one `note` event per old attempt on the client) and then left read-only; they are dropped in a later change.

### 3a. Part payments

A bill can be paid in instalments, so claims and promises are per payment, not per bill.

- **Claims:** a bill can have any number of payment claims, each with an amount, date, mode (cash, bank, UPI, cheque, other) and reference. A new claim cannot exceed what is still unclaimed (the bill's open amount in Tally minus claims not yet confirmed). A claim can be voided by the person who made it until Tally has confirmed it.
- **Promises:** each promise is its own event with a date and amount (for example '50,000 by the 15th'). The bill shows the next promise that is still ahead or missed, and the total promised.
- **Stage and tags:** a bill with some money received but a balance left shows the stage `partly_paid` with the remaining amount, and ageing, priority and follow-up dates use the remaining amount only.
- **Matching to Tally:** the amount Tally shows as paid so far (original amount minus open amount, or everything once cleared) is applied to the claims oldest first. A claim fully covered is `confirmed`; a claim not covered after 3 days is `unposted`; money Tally shows as paid beyond all claims raises `payment_received` for the difference, to be acknowledged. If Tally shows less paid than the confirmed claims, the bill is flagged `claim_mismatch` for a super admin.

### 4. The sync check (reconciliation)

After a complete sync with bills and receipts, for each tracked bill:

- Cleared in Tally and claimed: stage `confirmed`; amounts compared and a mismatch flagged.
- Cleared in Tally, no claim: tag `payment_received`, shown to the assignee until acknowledged; acknowledging closes the follow-up.
- Still open and claimed: tag `claim_unposted` once the claim is older than 3 days (setting); the assignee, the claimant and the super admins are told. This catches money received but not entered in the books.
- Amount lower: stage stays open with the new balance and a `system` event.
- Cleared bills are never reopened by a later sync unless Tally shows them open again, which is recorded as an event.

### 5. Next follow-up date and alerts

A pure function proposes the date, in this order: an unmet promise date; otherwise the later of the due date and the sent date, plus the client's typical delay (median days between due date and payment for that client, if they have at least 3 paid bills; otherwise the firm's median); then escalating gaps of 3, 7 and 14 days while unpaid; Sundays skipped. Staff may override the date. The firm-wide values are settings, not code.

Alerts: a daily cron (about 08:45 IST) creates notifications for each assignee, a dashboard widget ("Follow-ups due", "Promises due", "Payment received", "Claimed, not in Tally") reads live data, and the existing morning digest email lists the same. Overdue means the date has passed with no payment confirmed in Tally.

### 6. The screens

One "Billing" item replaces Billing and Collections in both workspaces.

- **Outstanding:** views by client, by group and by bill; filters for group, age, assignee, stage; totals; search. Same ageing buckets as today.
- **Follow-ups:** mine and all (within access), sorted by urgency; the "Payment received" and "Claimed, not in Tally" tags are shown here and on the dashboard.
- **Detail window (client or bill):** opens from any row as a side panel over the page. For a client: its open bills, payment behaviour (median days to pay, promises kept), and the whole history, newest first. For a bill: the same history filtered to that bill, plus its Tally facts (amount, bill date, due date, age). Actions are in the panel: log sent, log follow-up, record a promise, record a payment, acknowledge, reassign, prepare a WhatsApp or email reminder (opens the message, logs the event when sent). The same panel is also available in the client dock for people with access.
- **Super admin only:** Analytics, Unbilled work and Cash flow (below), with their own entries.

### 7. Super admin analytics and cash flow

Reuses and extends today's history table. Analytics: collection efficiency, days to pay by group, client and month (from receipts), the ageing trend, invoiced versus received by month, top debtors and concentration, promise reliability, per-person recovery, write-off candidates (over 180 days).

Cash flow: bank and cash balances from Tally; monthly cash movements by category (from vouchers touching bank and cash ledgers, aggregated in the browser into a small table); a 13-week forecast with low, base and high cases. Expected receipts come from open bills using each client's payment delay (promises override); expected payments use the trailing three-month average by category. A super-admin-set minimum cash level raises an alert when the forecast dips under it. The forecast is plainly labelled as an estimate, and it improves as more months of receipts accumulate (there is no earlier-year data to learn seasonality from yet).

## Where the change reaches (and how each is covered)

| Area | Change |
|---|---|
| Database | New: `collections_access`, `tally_receipts`, `bill_tracking`, `bill_events`, cash tables; altered: `tally_bills`, `tally_ledgers` (cash ledgers), `tally_sync_runs`; rewritten functions and policies; removed policy and capability `collections.reports`; old case tables frozen. Each migration proven with the rolled-back script, which gains checks for all three scopes, group and client boundaries, append-only events, and super-admin-only tables. |
| Connector | New read-only resources: receipts with bill references, bank and cash balances, monthly cash movements. Tests against the mock; version bump; `make-snapshot` updated. |
| Sync | `snapshotFromConnectorFile`, `tally-connector-client`, `tally-sync-service` (durable bills, reconciliation, guards, history), snapshot size limits, upload route. |
| Access and capabilities | Capability list (remove `collections.reports`), nav map, role templates UI, team member page (Receivables access), `can_view/manage` functions, audit entries, `db:collections-test`. |
| Pages | Old Billing (`/billing`), pending-billing report, and Collections routes redirect to the new Billing area; both workspace layouts; breadcrumbs; command palette entries and natural-language search; reports index links. |
| Dashboards | New follow-up widget for admin and team homes; needs-attention hub gains the payment tags; the billing counters that read task billing are removed from the home metrics. |
| Notifications | New notification types, the daily cron (in `vercel.json`, with `isAuthorizedCron` and `maxDuration`), the digest email section, bell links to the new panel. |
| Clients | Client dock gets a Billing tab (for people with access); "Synced with Tally" stays. |
| Exports | Existing exports that mention billing are checked; new exports of outstanding and history respect access. |
| Tasks | Task billing fields and the completion rule are untouched; their separate Billing page goes. |
| Security and privacy | RLS on every new table before data; no service-role in user paths; reminders are manual and logged; notes may hold personal details, so access is the same as the bill; no data in URLs. |
| Docs and tests | AGENTS.md, the guide, `PENDING_MIGRATIONS` while unapplied, new pure-logic tests, UI guard tests, capability gating test, db smoke. |

## Phasing (each phase is shippable)

1. **Foundation:** access grants and their screen; durable bills and receipts; bill tracking and events; the merged Billing area with the detail window; migration of old cases.
2. **Claims and alerts:** payment claims, reconciliation tags, next-follow-up engine, cron, dashboard widget, digest.
3. **Super admin:** analytics, unbilled work and cash flow (connector additions, forecast).

## Decided by me, for you to check

- Receivables reach comes only from explicit grants (not assignment); analytics, unbilled work and cash flow are super admin only; `collections.reports` is removed.
- Capabilities decide view versus manage for everyone; grants decide which clients.
- Group grants use TFF client groups (which follow Tally's groups).
- Defaults: claim not in Tally after 3 days raises a flag; follow-up gaps 3, 7, 14 days; Sundays skipped; a client's own delay is used from 3 paid bills.
- Reminders are prepared and sent by a person; nothing is sent automatically.
- Old cases become events; task billing fields stay.

## Left to the builder

Table and column names beyond those above, exact stage and tag transitions in the reconciliation, the layout of the side panel and the three Outstanding views, notification wording, the forecast bands, and chunking of connector reads.

## Testing

Pure logic with tests first: next follow-up date, reconciliation outcomes (every case above), access scope resolution, forecast, behaviour statistics. The rolled-back access script covers every new table and function for all three scopes. A bad-sync matrix (empty, partial, wrong company, duplicate references) must leave bill history untouched. Dry run on the live data before each migration is applied.

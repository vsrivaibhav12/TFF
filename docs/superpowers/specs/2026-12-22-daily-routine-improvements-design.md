# Daily routine improvements: design and plan

Approved in chat on 2026-12-22. Aim: less clicking and remembering in the firm's daily routine.

## Decisions

1. **New tag.** A bill is new when the latest sync is the one that first brought it in: open, `first_seen_at >= last_seen_at`, and `last_seen_at` is the latest among the loaded bills. The next sync clears it. Sync runs are not used, because only super admins may read them. Shown on the bill, and as a count on the client row.
2. **Quick actions** on open bills, for people with `collections.manage`.
   - Bill sent: records today (the event keeps the time), WhatsApp, next follow-up in 7 days (Sunday becomes Monday).
   - Followed up: logs it, next follow-up in 7 days.
   - Payment received: opens the payment form; an amount is never guessed.
   - A live promise is kept: the follow-up already planned stays, or the promised date is used.
   - An unassigned bill goes to whoever clicked, if they are eligible for that client.
   - Each click can be undone from its message for 10 minutes. Events stay append-only: undo adds an event and restores the tracking row.
3. **Work done**: newest day first, then start time ascending, entries without a time last. Same order on screen, on a task and in exports.
4. **Last period's assignee**: same client, sub-service and period type, latest earlier period. Order of preference: a person already chosen on the form, last period's person, the default assignee. Inactive people are skipped. One database function (`previous_task_assignees`), because delegates may not be able to read other people's tasks. The code works without it, so the order of deploy and migration does not matter.
5. **Refinement** of the current look, starting with Billing, Work done and Tasks. No new look, no copied assets from open-ui (no licence stated).

## Approaches considered

- New tag from the sync log: rejected, hidden from team members by row level security.
- Quick actions through the existing forms with better defaults: rejected, still several clicks.
- Saving last period's person as the default assignee: rejected, it would overwrite a deliberate choice.

## Plan

- [x] Work done order in `lib/repositories/work-done.ts`
- [x] `isNew` and `newBills` in `lib/services/billing-view.ts`; `first_seen_at` written by the sync
- [x] `quickUpdate` and `undoQuick` in `lib/services/billing-service.ts`, actions, `QuickBillActions.tsx`
- [x] Migration `2026-12-22-previous-task-assignees.sql`, repository, action, three forms
- [x] Billing, Work done and Tasks layout fixes
- [x] Tests, lint, build, view-only check in the browser

The local app uses the live database: no writes during checks, and the migration is applied only with the owner's OK.

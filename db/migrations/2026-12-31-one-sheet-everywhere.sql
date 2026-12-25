-- The spreadsheet way of working for tasks, clients, trackers and, later, registers.
--
-- 1. saved_views: each of these sheets may keep views of its own. A tracker and a register each have their own columns, so
--    each has its own views, kept under its id.
-- 2. tracker_client_values: someone who may edit a client may also fill in the firm's own columns about that client.
--    Until now only people with a task permission and a task for the client could.
--
-- Only adds. No row is changed and nothing of Tally is touched. Safe to run again.
begin;

alter table public.saved_views drop constraint if exists saved_views_scope_check;
alter table public.saved_views add constraint saved_views_scope_check check (
  scope in ('tasks', 'billing', 'task_sheet', 'client_sheet')
  or scope ~ '^(tracker|register):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
);

drop policy if exists tracker_client_values_client_editor on public.tracker_client_values;
create policy tracker_client_values_client_editor on public.tracker_client_values for all to authenticated
  using ((select current_user_role()) = 'team' and (select user_has_capability('clients.edit')) and client_id in (select id from public.clients))
  with check ((select current_user_role()) = 'team' and (select user_has_capability('clients.edit')) and client_id in (select id from public.clients));

commit;

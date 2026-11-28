-- Collections, part 3: history for trends, and firm-wide read access for reports.
--
--   collections_history   one row per as-of date, written by each complete sync: totals, ageing buckets,
--                         clients owing, open cases and the split by Tally group. The staging tables are
--                         overwritten on every sync, so without this there are no trends.
--
-- Reading: admins, and staff with the collections.reports capability (the whole firm, not just their clients).
-- Writing: admins only (the sync runs as a super admin).
--
-- Depends on 2026-11-29-collections-followups.sql. Safe to run more than once. Apply before deploying the code.

begin;

create table if not exists public.collections_history (
  id              uuid primary key default gen_random_uuid(),
  as_of           date not null unique,
  recorded_at     timestamptz not null default now(),
  owed            numeric(14,2) not null,
  credit          numeric(14,2) not null,
  overdue         numeric(14,2) not null,
  not_due         numeric(14,2) not null,
  d1_30           numeric(14,2) not null,
  d31_60          numeric(14,2) not null,
  d61_90          numeric(14,2) not null,
  d90_plus        numeric(14,2) not null,
  clients_owing   integer not null,
  not_reconciling integer not null,
  open_cases      integer not null,
  by_group        jsonb not null default '[]'::jsonb
);

alter table public.collections_history enable row level security;
revoke all on table public.collections_history from anon, public;
grant select, insert, update on table public.collections_history to authenticated;
grant all on table public.collections_history to service_role;

drop policy if exists collections_history_read on public.collections_history;
create policy collections_history_read on public.collections_history for select to authenticated
  using (public.current_user_role() = 'admin' or public.user_has_capability('collections.reports'));

drop policy if exists collections_history_write on public.collections_history;
create policy collections_history_write on public.collections_history for insert to authenticated
  with check (public.current_user_role() = 'admin');

drop policy if exists collections_history_update on public.collections_history;
create policy collections_history_update on public.collections_history for update to authenticated
  using (public.current_user_role() = 'admin') with check (public.current_user_role() = 'admin');

-- Reports read every case and attempt in the firm, not only those on clients the person is assigned to.
drop policy if exists collection_cases_reports_read on public.collection_cases;
create policy collection_cases_reports_read on public.collection_cases for select to authenticated
  using (public.user_has_capability('collections.reports'));

drop policy if exists collection_attempts_reports_read on public.collection_attempts;
create policy collection_attempts_reports_read on public.collection_attempts for select to authenticated
  using (public.user_has_capability('collections.reports'));

commit;

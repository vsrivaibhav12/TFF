-- Collections, part 1: ledger balances and pending bills from Tally.
--
--   tally_ledgers.closing_balance   signed rupees as of balance_as_of; positive = the client owes the firm
--   tally_bills                     one row per open bill (invoice or advance) as of the last sync
--   tally_sync_runs.as_of, bill_count
--
-- Reading: the super admin sees everything (existing policies). Staff with the collections.view capability
-- can read the balances and bills of ledgers linked to clients they can already see (assigned clients, or
-- every client with clients.read.all). Writing stays super admin only; staff never write these tables.
--
-- Depends on 2026-11-28-tally-sync.sql. Safe to run more than once. Apply before deploying the code.

begin;

alter table public.tally_ledgers add column if not exists closing_balance numeric(14,2);
alter table public.tally_ledgers add column if not exists balance_as_of date;

alter table public.tally_sync_runs add column if not exists as_of date;
alter table public.tally_sync_runs add column if not exists bill_count integer;

create table if not exists public.tally_bills (
  id            uuid primary key default gen_random_uuid(),
  ledger_guid   text not null references public.tally_ledgers(guid) on delete cascade,
  reference     text not null,
  bill_date     date not null,
  due_date      date not null,
  is_advance    boolean not null default false,
  amount        numeric(14,2) not null,
  last_seen_at  timestamptz not null default now(),
  unique (ledger_guid, reference)
);
create index if not exists idx_tally_bills_ledger on public.tally_bills (ledger_guid);
create index if not exists idx_tally_bills_due on public.tally_bills (due_date);

alter table public.tally_bills enable row level security;
revoke all on table public.tally_bills from anon, public;
grant select, insert, update, delete on table public.tally_bills to authenticated;
grant all on table public.tally_bills to service_role;

drop policy if exists tally_bills_super_admin on public.tally_bills;
create policy tally_bills_super_admin on public.tally_bills for all to authenticated
  using (public.current_user_is_prime_admin()) with check (public.current_user_is_prime_admin());

-- Can the signed-in user see collections data for this client?
create or replace function public.can_view_collections(p_client_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select case
    when public.current_user_role() = 'admin' then true
    when public.current_user_role() = 'team' and public.user_has_capability('collections.view') then
      public.user_has_capability('clients.read.all')
      or exists (
        select 1 from public.team_client_assignment a
        where a.client_id = p_client_id and a.team_user_id = auth.uid()
      )
    else false
  end
$$;

revoke all on function public.can_view_collections(uuid) from public;
grant execute on function public.can_view_collections(uuid) to authenticated, service_role;

-- Staff read: only ledgers linked to a client they may see, and the bills of those ledgers.
drop policy if exists tally_ledgers_collections_read on public.tally_ledgers;
create policy tally_ledgers_collections_read on public.tally_ledgers for select to authenticated
  using (client_id is not null and public.can_view_collections(client_id));

drop policy if exists tally_bills_collections_read on public.tally_bills;
create policy tally_bills_collections_read on public.tally_bills for select to authenticated
  using (exists (
    select 1 from public.tally_ledgers l
    where l.guid = tally_bills.ledger_guid and l.client_id is not null and public.can_view_collections(l.client_id)
  ));

commit;

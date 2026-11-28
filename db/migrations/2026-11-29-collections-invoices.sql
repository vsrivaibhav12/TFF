-- Collections, part 4: live sales invoices from Tally, for the unbilled work report.
--
--   tally_invoices   one row per live (not cancelled, not optional) sales voucher for the financial year
--
-- Reading: admins, and staff with collections.reports (the whole firm). Writing: super admin only (the sync).
-- Reports also need to know which ledger belongs to which client, through a narrow view (guid, client, balance).
--
-- Depends on 2026-11-29-collections-analytics.sql. Safe to run more than once. Apply before deploying the code.

begin;

create table if not exists public.tally_invoices (
  guid          text primary key,
  ledger_guid   text not null references public.tally_ledgers(guid) on delete cascade,
  number        text not null default '',
  invoice_date  date not null,
  voucher_type  text not null,
  amount        numeric(14,2) not null,
  last_seen_at  timestamptz not null default now()
);
create index if not exists idx_tally_invoices_ledger_date on public.tally_invoices (ledger_guid, invoice_date);

alter table public.tally_invoices enable row level security;
revoke all on table public.tally_invoices from anon, public;
grant select, insert, update, delete on table public.tally_invoices to authenticated;
grant all on table public.tally_invoices to service_role;

drop policy if exists tally_invoices_super_admin on public.tally_invoices;
create policy tally_invoices_super_admin on public.tally_invoices for all to authenticated
  using (public.current_user_is_prime_admin()) with check (public.current_user_is_prime_admin());

drop policy if exists tally_invoices_reports_read on public.tally_invoices;
create policy tally_invoices_reports_read on public.tally_invoices for select to authenticated
  using (public.current_user_role() = 'admin' or public.user_has_capability('collections.reports'));

-- Reports need which ledger belongs to which client, and nothing else. A narrow view (owner privileges, with the
-- access check inside it) gives them that without opening the ledger table, which also holds PANs and aliases.
drop policy if exists tally_ledgers_reports_read on public.tally_ledgers;

create or replace view public.tally_ledger_links with (security_invoker = false) as
  select guid, client_id, closing_balance, balance_as_of
  from public.tally_ledgers
  where client_id is not null and is_present and not ignored
    and (public.current_user_role() = 'admin' or public.user_has_capability('collections.reports'));

revoke all on public.tally_ledger_links from anon, public;
grant select on public.tally_ledger_links to authenticated, service_role;

commit;

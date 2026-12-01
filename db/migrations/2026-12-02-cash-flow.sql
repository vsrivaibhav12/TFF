-- Cash flow forecast (super admin only).
--   tally_cash_accounts      bank and cash ledgers with their balance on the sync date (replaced at each complete sync)
--   tally_monthly_outflows   money paid out per month, summed from Tally payment vouchers
-- Both are read and written by a super admin only; nobody else, admins included, can see them.

create table if not exists public.tally_cash_accounts (
  guid         text primary key,
  name         text not null,
  kind         text not null check (kind in ('bank', 'cash')),
  balance      numeric(14,2) not null,
  as_of        date,
  last_seen_at timestamptz not null default now()
);

create table if not exists public.tally_monthly_outflows (
  month      text primary key check (month ~ '^\d{4}-\d{2}$'),
  amount     numeric(14,2) not null check (amount >= 0),
  updated_at timestamptz not null default now()
);

alter table public.tally_cash_accounts enable row level security;
alter table public.tally_monthly_outflows enable row level security;
revoke all on table public.tally_cash_accounts, public.tally_monthly_outflows from anon, public;
grant select, insert, update, delete on table public.tally_cash_accounts, public.tally_monthly_outflows to authenticated;
grant all on table public.tally_cash_accounts, public.tally_monthly_outflows to service_role;

drop policy if exists tally_cash_accounts_super_admin on public.tally_cash_accounts;
create policy tally_cash_accounts_super_admin on public.tally_cash_accounts for all to authenticated
  using (public.current_user_is_prime_admin()) with check (public.current_user_is_prime_admin());
drop policy if exists tally_monthly_outflows_super_admin on public.tally_monthly_outflows;
create policy tally_monthly_outflows_super_admin on public.tally_monthly_outflows for all to authenticated
  using (public.current_user_is_prime_admin()) with check (public.current_user_is_prime_admin());

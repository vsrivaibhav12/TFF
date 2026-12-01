-- Billing and collections, part 2: durable bills, receipts, and the tracking of each bill.
--
--   tally_bills      now keeps cleared bills (status, original amount, cleared date) instead of deleting them,
--                    so a bill's history, days to pay and part payments survive
--   tally_receipts   receipt vouchers with what each one paid against which bill
--   bill_tracking, bill_claims, bill_events   (added below)
--
-- Depends on 2026-12-01-billing-access.sql. Safe to run more than once. Apply before deploying the code.

begin;

-- ---------------------------------------------------------------------------------------------
-- Durable bills
-- ---------------------------------------------------------------------------------------------

alter table public.tally_bills add column if not exists status text not null default 'open';
alter table public.tally_bills drop constraint if exists tally_bills_status_check;
alter table public.tally_bills add constraint tally_bills_status_check check (status in ('open', 'cleared'));
alter table public.tally_bills add column if not exists original_amount numeric(14,2);
alter table public.tally_bills add column if not exists cleared_on date;
alter table public.tally_bills add column if not exists first_seen_at timestamptz not null default now();
update public.tally_bills set original_amount = amount where original_amount is null;

create or replace function public.tally_bills_guard()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if tg_op = 'INSERT' then
    new.original_amount := coalesce(new.original_amount, new.amount);
    new.first_seen_at := coalesce(new.first_seen_at, now());
  else
    -- The original amount is the largest the bill has been; it never shrinks when part of it is paid.
    new.original_amount := greatest(coalesce(old.original_amount, old.amount), new.amount);
    new.first_seen_at := old.first_seen_at;
  end if;
  if new.status = 'open' then
    new.cleared_on := null;
  elsif new.cleared_on is null then
    new.cleared_on := current_date;
  end if;
  return new;
end
$$;

drop trigger if exists trg_tally_bills_guard on public.tally_bills;
create trigger trg_tally_bills_guard before insert or update on public.tally_bills
  for each row execute function public.tally_bills_guard();

alter table public.tally_bills alter column original_amount set not null;
create index if not exists idx_tally_bills_status on public.tally_bills (status);

-- Mark many bills cleared in one call: [{ledger_guid, reference, cleared_on}]. Runs as the caller, so row level
-- security applies (only the super admin can change bills). Returns how many rows changed.
create or replace function public.tally_mark_bills_cleared(p_rows jsonb)
returns integer
language plpgsql
set search_path to 'public'
as $$
declare
  n integer;
begin
  update public.tally_bills b
     set status = 'cleared', cleared_on = r.cleared_on
    from jsonb_to_recordset(p_rows) as r(ledger_guid text, reference text, cleared_on date)
   where b.ledger_guid = r.ledger_guid and b.reference = r.reference and b.status = 'open';
  get diagnostics n = row_count;
  return n;
end
$$;

revoke all on function public.tally_mark_bills_cleared(jsonb) from public;
grant execute on function public.tally_mark_bills_cleared(jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Receipts
-- ---------------------------------------------------------------------------------------------

create table if not exists public.tally_receipts (
  guid          text primary key,
  ledger_guid   text not null references public.tally_ledgers(guid) on delete cascade,
  receipt_date  date not null,
  amount        numeric(14,2) not null,
  allocations   jsonb not null default '[]'::jsonb,
  last_seen_at  timestamptz not null default now()
);
create index if not exists idx_tally_receipts_ledger_date on public.tally_receipts (ledger_guid, receipt_date);

alter table public.tally_receipts enable row level security;
revoke all on table public.tally_receipts from anon, public;
grant select, insert, update, delete on table public.tally_receipts to authenticated;
grant all on table public.tally_receipts to service_role;

drop policy if exists tally_receipts_super_admin on public.tally_receipts;
create policy tally_receipts_super_admin on public.tally_receipts for all to authenticated
  using (public.current_user_is_prime_admin()) with check (public.current_user_is_prime_admin());

drop policy if exists tally_receipts_read on public.tally_receipts;
create policy tally_receipts_read on public.tally_receipts for select to authenticated
  using (exists (
    select 1 from public.tally_ledgers l
    where l.guid = tally_receipts.ledger_guid and l.client_id is not null and public.can_view_collections(l.client_id)
  ));

commit;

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

-- ---------------------------------------------------------------------------------------------
-- Tracking of each bill
-- ---------------------------------------------------------------------------------------------

-- One row per bill that someone has started to work on. The stage is derived from what is logged, not stored.
create table if not exists public.bill_tracking (
  id                  uuid primary key default gen_random_uuid(),
  ledger_guid         text not null,
  reference           text not null,
  client_id           uuid not null references public.clients(id),
  assigned_to         uuid references public.users_profile(id),
  sent_on             date,
  last_follow_up_on   date,
  next_follow_up_date date,
  promise_date        date,
  promise_amount      numeric(14,2),
  acknowledged_extra  numeric(14,2) not null default 0,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (ledger_guid, reference),
  foreign key (ledger_guid, reference) references public.tally_bills (ledger_guid, reference) on delete restrict
);
create index if not exists idx_bill_tracking_client on public.bill_tracking (client_id);
create index if not exists idx_bill_tracking_assignee on public.bill_tracking (assigned_to);
create index if not exists idx_bill_tracking_next on public.bill_tracking (next_follow_up_date);

-- A payment someone says was received. A bill can have several (part payments). Tally confirms them at sync.
create table if not exists public.bill_claims (
  id                 uuid primary key default gen_random_uuid(),
  ledger_guid        text not null,
  reference          text not null,
  client_id          uuid not null references public.clients(id),
  amount             numeric(14,2) not null check (amount > 0),
  paid_on            date not null,
  mode               text not null check (mode in ('cash', 'bank', 'upi', 'cheque', 'other')),
  reference_no       text check (reference_no is null or char_length(reference_no) <= 100),
  note               text check (note is null or char_length(note) <= 1000),
  claimed_by         uuid not null references public.users_profile(id),
  claimed_at         timestamptz not null default now(),
  status             text not null default 'claimed' check (status in ('claimed', 'confirmed', 'unposted', 'mismatch', 'void')),
  status_changed_at  timestamptz not null default now(),
  foreign key (ledger_guid, reference) references public.tally_bills (ledger_guid, reference) on delete restrict
);
create index if not exists idx_bill_claims_bill on public.bill_claims (ledger_guid, reference);
create index if not exists idx_bill_claims_client on public.bill_claims (client_id);
create index if not exists idx_bill_claims_open on public.bill_claims (status) where status in ('claimed', 'unposted', 'mismatch');

-- What happened, in order. Never edited, never deleted. A client-level note has no bill (both columns null).
create table if not exists public.bill_events (
  id              uuid primary key default gen_random_uuid(),
  ledger_guid     text,
  reference       text,
  client_id       uuid not null references public.clients(id),
  event_type      text not null check (event_type in ('sent', 'follow_up', 'promise', 'claim', 'claim_void', 'acknowledge', 'assign', 'dispute', 'note', 'system')),
  occurred_on     date not null default current_date,
  created_at      timestamptz not null default now(),
  performed_by    uuid not null references public.users_profile(id),
  channel         text check (channel is null or channel in ('call', 'whatsapp', 'email', 'visit', 'other')),
  outcome         text check (outcome is null or outcome in ('no_answer', 'promised', 'paid', 'disputed', 'will_pay_later', 'wrong_contact', 'other')),
  note            text check (note is null or char_length(note) <= 1000),
  promise_date    date,
  promise_amount  numeric(14,2),
  claim_id        uuid references public.bill_claims(id),
  data            jsonb not null default '{}'::jsonb,
  check ((ledger_guid is null) = (reference is null)),
  foreign key (ledger_guid, reference) references public.tally_bills (ledger_guid, reference) on delete restrict
);
create index if not exists idx_bill_events_bill on public.bill_events (ledger_guid, reference, created_at desc);
create index if not exists idx_bill_events_client on public.bill_events (client_id, created_at desc);

alter table public.bill_tracking enable row level security;
alter table public.bill_claims enable row level security;
alter table public.bill_events enable row level security;
revoke all on table public.bill_tracking, public.bill_claims, public.bill_events from anon, public;
grant select, insert, update on table public.bill_tracking to authenticated;
grant select, insert, update on table public.bill_claims to authenticated;
grant select, insert on table public.bill_events to authenticated;
grant all on table public.bill_tracking, public.bill_claims, public.bill_events to service_role;

-- Tracking: see what you may see; change what you may manage. Never deleted.
drop policy if exists bill_tracking_read on public.bill_tracking;
create policy bill_tracking_read on public.bill_tracking for select to authenticated
  using (public.can_view_collections(client_id));
drop policy if exists bill_tracking_insert on public.bill_tracking;
create policy bill_tracking_insert on public.bill_tracking for insert to authenticated
  with check (public.can_manage_collections(client_id));
drop policy if exists bill_tracking_update on public.bill_tracking;
create policy bill_tracking_update on public.bill_tracking for update to authenticated
  using (public.can_manage_collections(client_id)) with check (public.can_manage_collections(client_id));

create or replace function public.guard_bill_tracking_update()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if auth.uid() is null or coalesce(current_setting('billing.relink', true), '') = 'on' then
    return new;
  end if;
  if new.ledger_guid is distinct from old.ledger_guid or new.reference is distinct from old.reference
     or new.client_id is distinct from old.client_id or new.created_at is distinct from old.created_at then
    raise exception 'The bill and client of a tracking row cannot be changed' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end
$$;
drop trigger if exists trg_guard_bill_tracking_update on public.bill_tracking;
create trigger trg_guard_bill_tracking_update before update on public.bill_tracking
  for each row execute function public.guard_bill_tracking_update();

-- Claims: anyone who can manage records one in their own name. They can void their own until Tally confirms it.
-- Confirming, flagging as unposted or mismatched is for admins (the sync).
drop policy if exists bill_claims_read on public.bill_claims;
create policy bill_claims_read on public.bill_claims for select to authenticated
  using (public.can_view_collections(client_id));
drop policy if exists bill_claims_insert on public.bill_claims;
create policy bill_claims_insert on public.bill_claims for insert to authenticated
  with check (public.can_manage_collections(client_id) and claimed_by = (select auth.uid()) and status = 'claimed');
drop policy if exists bill_claims_update on public.bill_claims;
create policy bill_claims_update on public.bill_claims for update to authenticated
  using (public.can_manage_collections(client_id)) with check (public.can_manage_collections(client_id));

create or replace function public.guard_bill_claim_update()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if auth.uid() is null or coalesce(current_setting('billing.relink', true), '') = 'on' then
    return new;
  end if;
  if new.ledger_guid is distinct from old.ledger_guid or new.reference is distinct from old.reference
     or new.client_id is distinct from old.client_id or new.amount is distinct from old.amount
     or new.paid_on is distinct from old.paid_on or new.mode is distinct from old.mode
     or new.reference_no is distinct from old.reference_no or new.claimed_by is distinct from old.claimed_by
     or new.claimed_at is distinct from old.claimed_at then
    raise exception 'A payment claim cannot be edited; void it and record a new one' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if old.status = 'void' then
      raise exception 'A voided claim cannot change' using errcode = '42501';
    end if;
    if new.status = 'void' then
      if old.status not in ('claimed', 'unposted') or (old.claimed_by <> auth.uid() and public.current_user_role() <> 'admin') then
        raise exception 'Only the person who recorded a claim can void it, and only before Tally confirms it' using errcode = '42501';
      end if;
    elsif public.current_user_role() <> 'admin' then
      raise exception 'Only the sync can confirm or flag a claim' using errcode = '42501';
    end if;
    new.status_changed_at := now();
  end if;
  return new;
end
$$;
drop trigger if exists trg_guard_bill_claim_update on public.bill_claims;
create trigger trg_guard_bill_claim_update before update on public.bill_claims
  for each row execute function public.guard_bill_claim_update();

-- Events: read what you may see; add in your own name for bills you may manage. No update, no delete.
drop policy if exists bill_events_read on public.bill_events;
create policy bill_events_read on public.bill_events for select to authenticated
  using (public.can_view_collections(client_id));
drop policy if exists bill_events_insert on public.bill_events;
create policy bill_events_insert on public.bill_events for insert to authenticated
  with check (public.can_manage_collections(client_id) and performed_by = (select auth.uid()));

-- When a ledger is linked to a different client, the history of its bills moves with it.
create or replace function public.billing_follow_ledger_relink()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.client_id is not null and new.client_id is distinct from old.client_id then
    -- Tell the guard triggers this is the controlled move of a bill's history, not an edit.
    perform set_config('billing.relink', 'on', true);
    update public.bill_tracking set client_id = new.client_id where ledger_guid = new.guid;
    update public.bill_claims set client_id = new.client_id where ledger_guid = new.guid;
    update public.bill_events set client_id = new.client_id where ledger_guid = new.guid;
    perform set_config('billing.relink', 'off', true);
  end if;
  return new;
end
$$;
drop trigger if exists trg_billing_follow_ledger_relink on public.tally_ledgers;
create trigger trg_billing_follow_ledger_relink after update of client_id on public.tally_ledgers
  for each row execute function public.billing_follow_ledger_relink();

-- The earlier client-level follow-ups become events, so no history is lost. Run once; safe to run again.
insert into public.bill_events (client_id, event_type, occurred_on, created_at, performed_by, channel, outcome, note, promise_date, promise_amount, data)
select c.client_id, 'follow_up', a.performed_at::date, a.performed_at, a.performed_by, a.channel, a.outcome, a.note,
       a.promise_date, a.promise_amount, jsonb_build_object('legacy_attempt', a.id::text, 'legacy_case', c.id::text)
from public.collection_attempts a
join public.collection_cases c on c.id = a.case_id
where not exists (select 1 from public.bill_events e where e.data ->> 'legacy_attempt' = a.id::text);

commit;

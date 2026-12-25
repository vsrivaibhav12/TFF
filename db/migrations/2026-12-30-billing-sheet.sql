-- The billing sheet: the firm's own columns on bills, and saved layouts for the sheet.
--
-- 1. tracker_columns: a new kind of place a value is kept, 'bill', and an optional formula (worked out when shown, never stored).
-- 2. bill_values: what people fill in on a bill. bill_value_history: every change, written by the database itself.
-- 3. save_bill_row(): saves one bill's edits all together or not at all, and never over somebody else's newer change.
-- 4. saved_views: layouts for the billing sheet, one of which an admin can make the starting one.
--
-- Nothing in the Tally tables changes, and the Tally sync does not read anything added here.
-- Additive. Safe to run more than once. Apply before deploying the code, away from 10:30, 13:30 and 16:30.

begin;

-- 1. Columns --------------------------------------------------------------------------------------
alter table public.tracker_columns add column if not exists formula text;
alter table public.tracker_columns drop constraint if exists tracker_columns_scope_check;
alter table public.tracker_columns add constraint tracker_columns_scope_check check (scope in ('job', 'client', 'client_year', 'bill'));
alter table public.tracker_columns drop constraint if exists tracker_columns_formula_check;
alter table public.tracker_columns add constraint tracker_columns_formula_check
  check (formula is null or (scope = 'bill' and kind = 'amount' and char_length(formula) between 1 and 500));
-- Trackers already have "Bill number" and "Bill amount"; a bill column may use any name of its own.
drop index if exists public.uq_tracker_columns_name;
create unique index uq_tracker_columns_name on public.tracker_columns (lower(btrim(name)), (scope = 'bill')) where not is_archived;

-- 2. Values and their history ---------------------------------------------------------------------
create table if not exists public.bill_values (
  ledger_guid text not null,
  reference   text not null,
  column_id   uuid not null references public.tracker_columns(id) on delete restrict,
  value       text not null check (char_length(value) between 1 and 500),
  updated_by  uuid references public.users_profile(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (ledger_guid, reference, column_id),
  foreign key (ledger_guid, reference) references public.tally_bills (ledger_guid, reference) on delete restrict
);
create index if not exists idx_bill_values_column on public.bill_values (column_id);

-- No client here on purpose: who may see it follows the ledger, so nothing has to move when a ledger is linked again.
create table if not exists public.bill_value_history (
  id          uuid primary key default gen_random_uuid(),
  ledger_guid text not null,
  reference   text not null,
  column_id   uuid not null references public.tracker_columns(id) on delete restrict,
  old_value   text,
  new_value   text,
  changed_by  uuid references public.users_profile(id) on delete set null,
  changed_at  timestamptz not null default now()
);
create index if not exists idx_bill_value_history_bill on public.bill_value_history (ledger_guid, reference, changed_at desc);

alter table public.bill_values enable row level security;
alter table public.bill_value_history enable row level security;
revoke all on table public.bill_values, public.bill_value_history from anon, public, authenticated;
grant select, insert, update, delete on table public.bill_values to authenticated;
grant select on table public.bill_value_history to authenticated;
grant all on table public.bill_values, public.bill_value_history to service_role;

-- The same reach as the bills themselves, worked out once for the whole query.
do $$
declare
  t text;
begin
  foreach t in array array['bill_values', 'bill_value_history'] loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format($p$create policy %I on public.%I for select to authenticated using (
      (select public.collections_read_scope()) <> 'none'
      and ledger_guid in (select l.guid from public.tally_ledgers l where l.client_id is not null
        and ((select public.collections_read_scope()) = 'all'
          or ((select public.collections_read_scope()) = 'some' and l.client_id in (select public.collections_granted_clients())))))$p$, t || '_read', t);
  end loop;
end $$;

drop policy if exists bill_values_insert on public.bill_values;
create policy bill_values_insert on public.bill_values for insert to authenticated
  with check (exists (select 1 from public.tally_ledgers l where l.guid = ledger_guid and l.client_id is not null and public.can_manage_collections(l.client_id)));
drop policy if exists bill_values_update on public.bill_values;
create policy bill_values_update on public.bill_values for update to authenticated
  using (exists (select 1 from public.tally_ledgers l where l.guid = ledger_guid and l.client_id is not null and public.can_manage_collections(l.client_id)))
  with check (exists (select 1 from public.tally_ledgers l where l.guid = ledger_guid and l.client_id is not null and public.can_manage_collections(l.client_id)));
drop policy if exists bill_values_delete on public.bill_values;
create policy bill_values_delete on public.bill_values for delete to authenticated
  using (exists (select 1 from public.tally_ledgers l where l.guid = ledger_guid and l.client_id is not null and public.can_manage_collections(l.client_id)));

-- Who and when come from the database, and every change is written down, however it is made.
create or replace function public.stamp_bill_value()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and (new.ledger_guid, new.reference, new.column_id) is distinct from (old.ledger_guid, old.reference, old.column_id) then
    raise exception 'A value cannot be moved to another bill or column' using errcode = '42501';
  end if;
  if not exists (select 1 from public.tracker_columns c where c.id = new.column_id and c.scope = 'bill' and c.formula is null and not c.is_archived) then
    raise exception 'This column does not take values' using errcode = '23514';
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end
$$;
drop trigger if exists stamp_bill_value on public.bill_values;
create trigger stamp_bill_value before insert or update on public.bill_values for each row execute function public.stamp_bill_value();

create or replace function public.log_bill_value()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.value is not distinct from old.value then return null; end if;
  insert into public.bill_value_history (ledger_guid, reference, column_id, old_value, new_value, changed_by)
  values (coalesce(new.ledger_guid, old.ledger_guid), coalesce(new.reference, old.reference), coalesce(new.column_id, old.column_id),
          case when tg_op = 'INSERT' then null else old.value end, case when tg_op = 'DELETE' then null else new.value end, auth.uid());
  return null;
end
$$;
revoke all on function public.log_bill_value() from public, anon, authenticated;
drop trigger if exists log_bill_value on public.bill_values;
create trigger log_bill_value after insert or update or delete on public.bill_values for each row execute function public.log_bill_value();

-- 3. Saving one bill ------------------------------------------------------------------------------
--   p_expected  {"tracking": {"next_follow_up_date": "2026-12-30"}, "values": {"<column id>": "old text"}}: what the person last saw
--   p_tracking  the follow-up fields to change; p_values the firm's own columns (null clears); p_events the history to add
-- Returns {"status": "saved"}, or {"status": "clash", "tracking": {...}, "values": {...}, "by": "<person>"} and saves nothing.
-- A refusal written for people to read has the code TFB01; any other error is not shown as it is.
-- Runs as the caller, so row level security applies to every line.
create or replace function public.save_bill_row(p_ledger_guid text, p_reference text, p_expected jsonb, p_tracking jsonb, p_values jsonb, p_events jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  fields constant text[] := array['assigned_to', 'sent_on', 'next_follow_up_date', 'promise_date', 'promise_amount'];
  v_client uuid;
  v_status text;
  v_row public.bill_tracking%rowtype;
  v_now jsonb;
  v_have jsonb;
  v_by uuid;
  v_clash boolean := false;
  k text;
  want jsonb;
  e jsonb;
  n integer;
begin
  select l.client_id, b.status into v_client, v_status
  from public.tally_bills b join public.tally_ledgers l on l.guid = b.ledger_guid
  where b.ledger_guid = p_ledger_guid and b.reference = p_reference;
  if v_client is null or not public.can_manage_collections(v_client) then
    raise exception 'Bill not found, or you may not change it' using errcode = 'TFB01';
  end if;
  if v_status <> 'open' then
    raise exception 'This bill is already cleared in Tally' using errcode = 'TFB01';
  end if;

  -- One person at a time on one bill, also when it has no tracking row yet. The row lock also holds off the Billing buttons.
  perform pg_advisory_xact_lock(hashtextextended(p_ledger_guid || '|' || p_reference, 0));
  select * into v_row from public.bill_tracking where ledger_guid = p_ledger_guid and reference = p_reference for update;
  v_now := jsonb_build_object('assigned_to', v_row.assigned_to, 'sent_on', v_row.sent_on, 'next_follow_up_date', v_row.next_follow_up_date,
                              'promise_date', v_row.promise_date, 'promise_amount', v_row.promise_amount);
  select coalesce(jsonb_object_agg(column_id::text, value), '{}'::jsonb) into v_have from public.bill_values
  where ledger_guid = p_ledger_guid and reference = p_reference;

  for k in select jsonb_object_keys(p_tracking) loop
    if not k = any (fields) then raise exception 'Unknown field %', k using errcode = '22023'; end if;
    if not (p_expected->'tracking') ? k then raise exception 'What was last seen is missing' using errcode = '22023'; end if;
  end loop;
  for k, want in select * from jsonb_each(coalesce(p_expected->'tracking', '{}'::jsonb)) loop
    if want is distinct from (v_now->k) then v_clash := true; end if;
  end loop;
  for k in select jsonb_object_keys(p_values) loop
    if coalesce(p_expected->'values'->>k, '') is distinct from coalesce(v_have->>k, '') then
      v_clash := true;
      select updated_by into v_by from public.bill_values where ledger_guid = p_ledger_guid and reference = p_reference and column_id = k::uuid;
    end if;
  end loop;
  if v_clash then
    if v_by is null then
      select performed_by into v_by from public.bill_events where ledger_guid = p_ledger_guid and reference = p_reference order by created_at desc limit 1;
    end if;
    return jsonb_build_object('status', 'clash', 'tracking', v_now, 'values', v_have, 'by', v_by);
  end if;

  if p_tracking <> '{}'::jsonb then
    if v_row.id is null then
      insert into public.bill_tracking (ledger_guid, reference, client_id, assigned_to, sent_on, next_follow_up_date, promise_date, promise_amount)
      values (p_ledger_guid, p_reference, v_client, (p_tracking->>'assigned_to')::uuid, (p_tracking->>'sent_on')::date,
              (p_tracking->>'next_follow_up_date')::date, (p_tracking->>'promise_date')::date, (p_tracking->>'promise_amount')::numeric);
    else
      update public.bill_tracking set
        assigned_to = case when p_tracking ? 'assigned_to' then (p_tracking->>'assigned_to')::uuid else assigned_to end,
        sent_on = case when p_tracking ? 'sent_on' then (p_tracking->>'sent_on')::date else sent_on end,
        next_follow_up_date = case when p_tracking ? 'next_follow_up_date' then (p_tracking->>'next_follow_up_date')::date else next_follow_up_date end,
        promise_date = case when p_tracking ? 'promise_date' then (p_tracking->>'promise_date')::date else promise_date end,
        promise_amount = case when p_tracking ? 'promise_amount' then (p_tracking->>'promise_amount')::numeric else promise_amount end
      where id = v_row.id;
    end if;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'You may not change this bill' using errcode = '42501'; end if;
  end if;

  for k, want in select * from jsonb_each(p_values) loop
    if jsonb_typeof(want) = 'null' or btrim(p_values->>k) = '' then
      delete from public.bill_values where ledger_guid = p_ledger_guid and reference = p_reference and column_id = k::uuid;
    else
      insert into public.bill_values (ledger_guid, reference, column_id, value) values (p_ledger_guid, p_reference, k::uuid, p_values->>k)
      on conflict (ledger_guid, reference, column_id) do update set value = excluded.value;
    end if;
  end loop;

  for e in select * from jsonb_array_elements(p_events) loop
    if e->>'event_type' not in ('sent', 'assign', 'promise', 'note') then raise exception 'Unknown event' using errcode = '22023'; end if;
    insert into public.bill_events (ledger_guid, reference, client_id, event_type, occurred_on, performed_by, channel, promise_date, promise_amount, data)
    values (p_ledger_guid, p_reference, v_client, e->>'event_type', (e->>'occurred_on')::date, auth.uid(), e->>'channel',
            (e->>'promise_date')::date, (e->>'promise_amount')::numeric, coalesce(e->'data', '{}'::jsonb));
  end loop;
  return jsonb_build_object('status', 'saved');
end
$$;
revoke all on function public.save_bill_row(text, text, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_bill_row(text, text, jsonb, jsonb, jsonb, jsonb) to authenticated;

-- 4. Saved layouts --------------------------------------------------------------------------------
alter table public.saved_views drop constraint if exists saved_views_scope_check;
alter table public.saved_views add constraint saved_views_scope_check check (scope in ('tasks', 'billing'));
alter table public.saved_views add column if not exists is_default boolean not null default false;
create unique index if not exists uq_saved_views_default on public.saved_views (scope) where is_default;

create or replace function public.guard_default_view()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not new.is_shared then new.is_default := false; end if;
  if new.is_default and (tg_op = 'INSERT' or not old.is_default) and public.current_user_role() is distinct from 'admin' then
    raise exception 'Only an admin can choose the starting view' using errcode = '42501';
  end if;
  return new;
end
$$;
drop trigger if exists guard_default_view on public.saved_views;
create trigger guard_default_view before insert or update on public.saved_views for each row execute function public.guard_default_view();

-- An admin makes a shared view the starting one for everybody, or (null) goes back to none.
create or replace function public.set_default_view(p_scope text, p_view_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'Only an admin can choose the starting view' using errcode = '42501';
  end if;
  update public.saved_views set is_default = false where scope = p_scope and is_default;
  if p_view_id is null then return true; end if;
  update public.saved_views set is_default = true where id = p_view_id and scope = p_scope and is_shared;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Share the view first' using errcode = '23514'; end if;
  return true;
end
$$;
revoke all on function public.set_default_view(text, uuid) from public, anon;
grant execute on function public.set_default_view(text, uuid) to authenticated;

commit;

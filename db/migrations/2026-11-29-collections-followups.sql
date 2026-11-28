-- Collections, part 2: follow-up cases and the log of attempts.
--
--   collection_cases     one open case per client at a time (assignee, status, next follow-up, promise to pay)
--   collection_attempts  what was done each time: who, when, how, what came of it. Never edited or deleted.
--
-- Access (row level security):
--   read    anyone who can view collections for the client (collections.view, plus access to the client)
--   write   anyone who can manage collections for the client (collections.manage, plus access to the client)
--   admins  can do everything; attempts are append-only for everyone, including admins
--
-- Depends on 2026-11-29-collections-bills.sql (can_view_collections). Safe to run more than once.
-- Apply before deploying the code.

begin;

create or replace function public.can_manage_collections(p_client_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select case
    when public.current_user_role() = 'admin' then true
    when public.current_user_role() = 'team' and public.user_has_capability('collections.manage') then
      public.can_view_collections(p_client_id)
    else false
  end
$$;

revoke all on function public.can_manage_collections(uuid) from public;
grant execute on function public.can_manage_collections(uuid) to authenticated, service_role;

create table if not exists public.collection_cases (
  id                  uuid primary key default gen_random_uuid(),
  client_id           uuid not null references public.clients(id),
  assigned_to         uuid references public.users_profile(id),
  status              text not null default 'open' check (status in ('open', 'promised', 'escalated', 'closed')),
  amount_at_open      numeric(14,2) not null default 0,
  next_follow_up_date date,
  promise_date        date,
  promise_amount      numeric(14,2),
  closed_reason       text check (closed_reason in ('paid', 'written_off', 'disputed', 'other')),
  closed_at           timestamptz,
  created_by          uuid not null references public.users_profile(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check ((status = 'closed') = (closed_at is not null))
);
create unique index if not exists idx_collection_cases_one_open_per_client
  on public.collection_cases (client_id) where status <> 'closed';
create index if not exists idx_collection_cases_assignee on public.collection_cases (assigned_to) where status <> 'closed';
create index if not exists idx_collection_cases_next on public.collection_cases (next_follow_up_date) where status <> 'closed';

create table if not exists public.collection_attempts (
  id                  uuid primary key default gen_random_uuid(),
  case_id             uuid not null references public.collection_cases(id) on delete restrict,
  performed_by        uuid not null references public.users_profile(id),
  performed_at        timestamptz not null default now(),
  channel             text not null check (channel in ('call', 'whatsapp', 'email', 'visit', 'other')),
  outcome             text not null check (outcome in ('no_answer', 'promised', 'paid', 'disputed', 'will_pay_later', 'wrong_contact', 'other')),
  note                text check (note is null or char_length(note) <= 1000),
  promise_date        date,
  promise_amount      numeric(14,2),
  next_follow_up_date date
);
create index if not exists idx_collection_attempts_case on public.collection_attempts (case_id, performed_at desc);

alter table public.collection_cases enable row level security;
alter table public.collection_attempts enable row level security;
revoke all on table public.collection_cases from anon, public;
revoke all on table public.collection_attempts from anon, public;
grant select, insert, update, delete on table public.collection_cases to authenticated;
grant select, insert on table public.collection_attempts to authenticated;
grant all on table public.collection_cases to service_role;
grant all on table public.collection_attempts to service_role;

-- A case row may only move forward: status, assignee, follow-up and promise fields. Its client, opening
-- amount and creator never change, and a closed case never reopens or changes. Analytics read these
-- columns, so they must not be rewritable. Service-role scripts (no signed-in user) are not restricted.
create or replace function public.guard_collection_case_update()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if old.status = 'closed' then
    raise exception 'A closed case cannot be changed' using errcode = '42501';
  end if;
  if new.client_id IS DISTINCT FROM old.client_id
     or new.amount_at_open IS DISTINCT FROM old.amount_at_open
     or new.created_by IS DISTINCT FROM old.created_by
     or new.created_at IS DISTINCT FROM old.created_at then
    raise exception 'The client, opening amount and creator of a case cannot be changed' using errcode = '42501';
  end if;
  if new.status = 'closed' and new.closed_reason is null then
    raise exception 'Say why the case is closed' using errcode = '23514';
  end if;
  if new.status <> 'closed' and (new.closed_reason is not null or new.closed_at is not null) then
    raise exception 'Only a closed case has a closing reason' using errcode = '23514';
  end if;
  return new;
end
$$;

drop trigger if exists trg_guard_collection_case_update on public.collection_cases;
create trigger trg_guard_collection_case_update before update on public.collection_cases
  for each row execute function public.guard_collection_case_update();

drop policy if exists collection_cases_read on public.collection_cases;
create policy collection_cases_read on public.collection_cases for select to authenticated
  using (public.can_view_collections(client_id));

drop policy if exists collection_cases_insert on public.collection_cases;
create policy collection_cases_insert on public.collection_cases for insert to authenticated
  with check (public.can_manage_collections(client_id) and created_by = (select auth.uid()));

drop policy if exists collection_cases_update on public.collection_cases;
create policy collection_cases_update on public.collection_cases for update to authenticated
  using (public.can_manage_collections(client_id)) with check (public.can_manage_collections(client_id));

drop policy if exists collection_cases_delete on public.collection_cases;
create policy collection_cases_delete on public.collection_cases for delete to authenticated
  using (public.current_user_role() = 'admin');

drop policy if exists collection_attempts_read on public.collection_attempts;
create policy collection_attempts_read on public.collection_attempts for select to authenticated
  using (exists (select 1 from public.collection_cases c where c.id = collection_attempts.case_id and public.can_view_collections(c.client_id)));

drop policy if exists collection_attempts_insert on public.collection_attempts;
create policy collection_attempts_insert on public.collection_attempts for insert to authenticated
  with check (
    performed_by = (select auth.uid())
    and exists (select 1 from public.collection_cases c where c.id = collection_attempts.case_id and public.can_manage_collections(c.client_id))
  );

commit;

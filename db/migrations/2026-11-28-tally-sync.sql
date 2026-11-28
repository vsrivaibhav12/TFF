-- Tally sync: staging copies of Tally debtor ledgers and groups, plus the links to TFF clients.
-- Only the super admin (users_profile.is_prime_admin) can read or write these tables.
--
-- Also adds:
--   client_groups.tally_group_guid       the Tally group a TFF group follows
--   clients.tally_not_billed_reason      why a client is legitimately not in Tally yet
--
-- Additive and safe to run more than once. Apply before deploying the code that reads these tables.

begin;

create or replace function public.current_user_is_prime_admin()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce((select is_prime_admin from public.users_profile where id = auth.uid()), false)
$$;

revoke all on function public.current_user_is_prime_admin() from public;
grant execute on function public.current_user_is_prime_admin() to authenticated, service_role;

create table if not exists public.tally_ledgers (
  guid          text primary key,
  name          text not null,
  group_name    text,
  pan           text,
  aliases       text[] not null default '{}',
  client_id     uuid references public.clients(id),
  is_present    boolean not null default true,
  ignored       boolean not null default false,
  ignored_reason text,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);
create index if not exists idx_tally_ledgers_pan on public.tally_ledgers (pan);
create index if not exists idx_tally_ledgers_client on public.tally_ledgers (client_id);

create table if not exists public.tally_groups (
  guid         text primary key,
  name         text not null,
  parent_name  text,
  is_present   boolean not null default true,
  last_seen_at timestamptz not null default now()
);

create table if not exists public.tally_sync_runs (
  id           uuid primary key default gen_random_uuid(),
  performed_by uuid not null references public.users_profile(id),
  performed_at timestamptz not null default now(),
  source       text not null check (source in ('upload', 'live')),
  company      text not null,
  ledger_count integer not null,
  group_count  integer not null,
  complete     boolean not null
);

create table if not exists public.tally_settings (
  id               boolean primary key default true check (id),
  expected_company text
);
insert into public.tally_settings (id) values (true) on conflict (id) do nothing;

alter table public.client_groups add column if not exists tally_group_guid text;
create unique index if not exists idx_client_groups_tally_group_guid
  on public.client_groups (tally_group_guid) where tally_group_guid is not null;

alter table public.clients add column if not exists tally_not_billed_reason text;
alter table public.clients drop constraint if exists clients_tally_not_billed_reason_check;
alter table public.clients add constraint clients_tally_not_billed_reason_check
  check (tally_not_billed_reason is null or tally_not_billed_reason in ('new_client', 'not_billed_yet', 'dormant', 'other'));

-- Row level security: super admin only, on all four tables.
do $$
declare t text;
begin
  foreach t in array array['tally_ledgers', 'tally_groups', 'tally_sync_runs', 'tally_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, public', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
    execute format('drop policy if exists %I on public.%I', t || '_super_admin', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.current_user_is_prime_admin()) with check (public.current_user_is_prime_admin())',
      t || '_super_admin', t
    );
  end loop;
end $$;

-- Task count per client for the review screen, in one grouped query.
-- Counts every task that is not deleted, including rows where is_deleted is null.
create or replace function public.tally_client_task_counts()
returns table (client_id uuid, task_count bigint)
language sql
stable
set search_path to 'public'
as $$
  select t.client_id, count(*)::bigint from public.tasks t where t.is_deleted is not true group by t.client_id
$$;

revoke all on function public.tally_client_task_counts() from public;
grant execute on function public.tally_client_task_counts() to authenticated, service_role;

commit;
